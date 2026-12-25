import { createHash, createHmac, randomUUID } from 'node:crypto';
import {
  canonicalGrantPayload,
  canonicalJson,
  checkGrant,
  getCommandDefinition,
  listCommandDefinitions,
  validateEnvelope,
  type CommandEnvelope,
  type CommandOutcome,
  type EventPermission,
  type OfflineGrant as OfflineGrantToken,
  type RejectionCode,
  type CommandDefinition,
  INITIAL_EPOCH,
} from '@repo/event-core';
import env from '../../config/env.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import { loadEventAccess, requireEventPermission } from '../organizer/access.service.js';
import { writeAudit } from '../organizer/audit.js';
import { eventPunchTransaction } from '../punch/punch-write.js';
import { prepareCommand } from './command-handlers.js';

type Tx = Prisma.TransactionClient;

/** How long after a grant expires commands created under it are still reconciled. */
export const GRANT_RECONCILIATION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_COMMANDS_PER_BATCH = 100;
export const MAX_CHANGES_PER_PAGE = 500;

/** Permissions that offline commands can require; grants never carry more. */
const COMMAND_PERMISSIONS: ReadonlySet<EventPermission> = new Set(
  listCommandDefinitions()
    .filter((definition) => definition.offlineAllowed)
    .flatMap(({ permission, limitedPermission }) =>
      limitedPermission ? [permission, limitedPermission] : [permission],
    ),
);

const GRANT_SIGNING_PURPOSE = 'offline-grant';
const GRANT_SIGNING_VERSION = 1;

export interface IngestResult {
  outcomes: CommandOutcome[];
  /** Highest server sequence of this event visible after the batch. */
  serverSequence: number;
  /** Competitors whose projections changed; published after commit. */
  touchedCompetitorIds: number[];
  /** Current epochs; a device that holds older values must resynchronize (ADR 0034). */
  authorityEpoch: number;
  dataEpoch: number;
}

type StoredOutcome =
  | { aggregateVersion: number }
  | { reason: string; currentVersion: number | null }
  | { code: RejectionCode; reason: string };

function rejected(commandId: string, code: RejectionCode, reason: string): CommandOutcome {
  return { status: 'REJECTED', commandId, code, reason };
}

/** SHA-256 over the canonical JSON of the envelope (key order independent). */
export function envelopeHash(envelope: unknown): string {
  return createHash('sha256').update(canonicalJson(envelope), 'utf8').digest('hex');
}

function outcomeFromRow(row: {
  commandId: string;
  status: 'APPLIED' | 'CONFLICT' | 'REJECTED';
  outcome: Prisma.JsonValue;
  serverSequence: bigint;
}): CommandOutcome {
  const stored = (row.outcome ?? {}) as Record<string, unknown>;
  if (row.status === 'APPLIED') {
    return {
      status: 'APPLIED',
      commandId: row.commandId,
      aggregateVersion: Number(stored.aggregateVersion ?? 0),
      serverSequence: Number(row.serverSequence),
    };
  }
  if (row.status === 'CONFLICT') {
    return {
      status: 'CONFLICT',
      commandId: row.commandId,
      reason: String(stored.reason ?? ''),
      currentVersion: typeof stored.currentVersion === 'number' ? stored.currentVersion : null,
    };
  }
  return rejected(row.commandId, stored.code as RejectionCode, String(stored.reason ?? ''));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

interface BatchContext {
  db: AppPrismaClient;
  userId: number;
  eventId: string;
  nowMs: number;
}

/** State read under the event lock for each command, never cached across commands. */
interface LockedState {
  permissions: ReadonlySet<EventPermission>;
  authorityEpoch: number;
  dataEpoch: number;
}

/** Authorization of one command: current permissions first, then a valid offline grant. */
async function authorize(
  tx: Tx,
  context: BatchContext,
  state: LockedState,
  envelope: CommandEnvelope,
  { permission, limitedPermission }: CommandDefinition,
): Promise<{ ok: true; limited: boolean } | { ok: false; code: RejectionCode; reason: string }> {
  if (state.permissions.has(permission)) return { ok: true, limited: false };
  if (limitedPermission && state.permissions.has(limitedPermission)) {
    return { ok: true, limited: true };
  }
  if (!envelope.authorizationGrantId) {
    return { ok: false, code: 'FORBIDDEN', reason: `Missing permission ${permission}.` };
  }
  const grant = await tx.offlineGrant.findUnique({ where: { id: envelope.authorizationGrantId } });
  if (!grant || grant.userId !== context.userId || grant.eventId !== context.eventId) {
    return { ok: false, code: 'FORBIDDEN', reason: 'Unknown offline grant.' };
  }
  // A grant never outlives the holder's access to the event: someone who is no
  // longer staff (removed, organization role gone, event moved) has no permission
  // at all under the lock, whatever grant they hold.
  if (
    grant.revokedAt ||
    grant.authorityEpoch !== state.authorityEpoch ||
    state.permissions.size === 0
  ) {
    return { ok: false, code: 'GRANT_REVOKED', reason: 'The offline grant was revoked.' };
  }
  if (context.nowMs > grant.expiresAt.getTime() + GRANT_RECONCILIATION_WINDOW_MS) {
    return { ok: false, code: 'GRANT_EXPIRED', reason: 'The reconciliation window has passed.' };
  }
  const granted = (Array.isArray(grant.permissions) ? grant.permissions : []) as EventPermission[];
  const limited =
    limitedPermission !== undefined &&
    !granted.includes(permission) &&
    granted.includes(limitedPermission);
  // `createdAt` comes from the device clock; the reconciliation window above
  // bounds how far a backdated command can reach.
  const check = checkGrant(
    {
      grantId: grant.id,
      actorId: grant.userId,
      deviceId: grant.deviceId,
      eventId: grant.eventId,
      organizationId: null,
      permissions: granted,
      issuedAt: grant.issuedAt.toISOString(),
      expiresAt: grant.expiresAt.toISOString(),
      authorityEpoch: grant.authorityEpoch,
      signature: '',
    },
    {
      eventId: context.eventId,
      deviceId: envelope.deviceId,
      permission: limited ? limitedPermission : permission,
      atMs: Date.parse(envelope.createdAt),
    },
  );
  if ('reason' in check) {
    const expired = check.reason === 'EXPIRED' || check.reason === 'NOT_YET_VALID';
    return {
      ok: false,
      code: expired ? 'GRANT_EXPIRED' : 'FORBIDDEN',
      reason: `Offline grant check failed: ${check.reason}.`,
    };
  }
  return { ok: true, limited };
}

async function persist(
  tx: Tx,
  envelope: CommandEnvelope,
  hash: string,
  status: 'APPLIED' | 'CONFLICT' | 'REJECTED',
  outcome: StoredOutcome,
) {
  return tx.operationCommand.create({
    data: {
      authorityEpoch: envelope.authorityEpoch ?? INITIAL_EPOCH,
      dataEpoch: envelope.dataEpoch ?? INITIAL_EPOCH,
      commandId: envelope.commandId,
      eventId: envelope.eventId,
      deviceId: envelope.deviceId,
      deviceSequence: envelope.deviceSequence,
      commandType: envelope.commandType,
      schemaVersion: envelope.schemaVersion,
      aggregateType: envelope.aggregateType,
      aggregateId: envelope.aggregateId,
      actorId: envelope.actorId,
      authorizationGrantId: envelope.authorizationGrantId,
      correlationId: envelope.correlationId,
      envelopeHash: hash,
      envelope: envelope as unknown as Prisma.InputJsonValue,
      status,
      outcome: outcome as Prisma.InputJsonValue,
      clientCreatedAt: new Date(envelope.createdAt),
    },
    select: { commandId: true, status: true, outcome: true, serverSequence: true },
  });
}

async function processOne(
  context: BatchContext,
  raw: unknown,
  touched: Set<number>,
): Promise<CommandOutcome> {
  const rawId =
    typeof raw === 'object' &&
    raw !== null &&
    typeof (raw as { commandId?: unknown }).commandId === 'string'
      ? (raw as { commandId: string }).commandId
      : '';
  const problems = validateEnvelope(raw);
  if (problems.length > 0) {
    const detail = problems.map((problem) => `${problem.field}: ${problem.message}`).join('; ');
    return rejected(rawId, 'INVALID_ENVELOPE', detail.slice(0, 500));
  }
  const envelope = raw as CommandEnvelope;
  const { commandId } = envelope;
  // Never journal commands addressed elsewhere or on behalf of someone else:
  // storing them would let a caller reserve another device's command id.
  if (envelope.eventId !== context.eventId) {
    return rejected(commandId, 'EVENT_MISMATCH', 'The command belongs to another event.');
  }
  if (envelope.actorId !== context.userId) {
    return rejected(commandId, 'FORBIDDEN', 'Commands can only be submitted by their actor.');
  }
  const hash = envelopeHash(envelope);
  const definition = getCommandDefinition(envelope.commandType);
  if (!definition) return rejected(commandId, 'UNKNOWN_COMMAND', 'Unknown command type.');

  const replay = async (): Promise<CommandOutcome | null> => {
    const existing = await context.db.operationCommand.findUnique({
      where: { commandId },
      select: {
        commandId: true,
        status: true,
        outcome: true,
        serverSequence: true,
        envelopeHash: true,
        eventId: true,
      },
    });
    if (!existing) return null;
    if (existing.envelopeHash !== hash || existing.eventId !== context.eventId) {
      return rejected(
        commandId,
        'DUPLICATE_COMMAND_ID',
        'The commandId was used for another command.',
      );
    }
    return outcomeFromRow(existing);
  };

  const previous = await replay();
  if (previous) return previous;

  const prepared = prepareCommand(envelope);
  if ('code' in prepared && prepared.code === 'NOT_SUPPORTED') {
    // Not journaled, so a newer server can still apply it when resent.
    return rejected(commandId, prepared.code, prepared.reason);
  }

  try {
    // The event-wide lock every REST, IOF and MeOS writer takes (ADR 0034): it
    // serializes this command with imports, readouts and payments, orders
    // `serverSequence` assignment and commit per event (so the change-feed
    // cursor cannot skip a late commit), and is always taken before any
    // aggregate row, which keeps the lock order consistent. Retries on
    // deadlock are bounded by `eventPunchTransaction`.
    return await eventPunchTransaction(context.db, context.eventId, async (tx) => {
      // A concurrent or repeated delivery of the same command (lost
      // acknowledgment) answers with the stored outcome; nothing runs twice.
      const stored = await tx.operationCommand.findUnique({
        where: { commandId },
        select: {
          commandId: true,
          status: true,
          outcome: true,
          serverSequence: true,
          envelopeHash: true,
          eventId: true,
        },
      });
      if (stored) {
        if (stored.envelopeHash !== hash || stored.eventId !== context.eventId) {
          return rejected(
            commandId,
            'DUPLICATE_COMMAND_ID',
            'The commandId was used for another command.',
          );
        }
        return outcomeFromRow(stored);
      }

      const lockedEvent = await tx.event.findUniqueOrThrow({
        where: { id: context.eventId },
        select: { authorityEpoch: true, dataEpoch: true },
      });
      // Permissions are re-read under the lock: access revoked earlier in the
      // same batch (or by a concurrent request) applies to this command.
      const access = await loadEventAccess(
        tx,
        { isAuthenticated: true, type: 'jwt', userId: context.userId },
        context.eventId,
      );
      const state: LockedState = {
        permissions: access.permissions,
        authorityEpoch: lockedEvent.authorityEpoch,
        dataEpoch: lockedEvent.dataEpoch,
      };

      const sequenceOwner = await tx.operationCommand.findUnique({
        where: {
          eventId_deviceId_deviceSequence: {
            eventId: envelope.eventId,
            deviceId: envelope.deviceId,
            deviceSequence: envelope.deviceSequence,
          },
        },
        select: { commandId: true },
      });
      if (sequenceOwner) {
        return rejected(
          commandId,
          'DEVICE_SEQUENCE_REUSED',
          'The device sequence number is taken.',
        );
      }

      // Epoch fences hold even for users who still have current permissions.
      // The command stays in the journal (audit trail) but is never applied.
      if ((envelope.dataEpoch ?? INITIAL_EPOCH) !== state.dataEpoch) {
        const row = await persist(tx, envelope, hash, 'REJECTED', {
          code: 'DATA_EPOCH_STALE',
          reason: `The event data was reset (data epoch ${state.dataEpoch}); resynchronize and recreate the command.`,
        });
        return outcomeFromRow(row);
      }
      if ((envelope.authorityEpoch ?? INITIAL_EPOCH) !== state.authorityEpoch) {
        const row = await persist(tx, envelope, hash, 'REJECTED', {
          code: 'AUTHORITY_EPOCH_STALE',
          reason: `Event authority changed (authority epoch ${state.authorityEpoch}); resynchronize and recreate the command.`,
        });
        return outcomeFromRow(row);
      }

      const authorization = await authorize(tx, context, state, envelope, definition);
      if ('code' in authorization) {
        const row = await persist(tx, envelope, hash, 'REJECTED', {
          code: authorization.code,
          reason: authorization.reason,
        });
        return outcomeFromRow(row);
      }

      if (envelope.dependencies.length > 0) {
        const dependencies = await tx.operationCommand.findMany({
          where: { commandId: { in: [...envelope.dependencies] } },
          select: { status: true, eventId: true },
        });
        if (dependencies.length < new Set(envelope.dependencies).size) {
          return rejected(
            commandId,
            'DEPENDENCY_MISSING',
            'A dependency has not been received yet.',
          );
        }
        if (dependencies.some((d) => d.status !== 'APPLIED' || d.eventId !== context.eventId)) {
          const row = await persist(tx, envelope, hash, 'REJECTED', {
            code: 'DEPENDENCY_REJECTED',
            reason: 'A dependency was not applied.',
          });
          return outcomeFromRow(row);
        }
      }

      if ('code' in prepared) {
        const row = await persist(tx, envelope, hash, 'REJECTED', {
          code: prepared.code,
          reason: prepared.reason,
        });
        return outcomeFromRow(row);
      }
      if (prepared.aggregateId !== envelope.aggregateId) {
        const row = await persist(tx, envelope, hash, 'REJECTED', {
          code: 'INVALID_ENVELOPE',
          reason: `aggregateId must be ${prepared.aggregateId} for ${envelope.commandType}.`,
        });
        return outcomeFromRow(row);
      }

      // Serialize commands per aggregate.
      await tx.$executeRaw`
        INSERT IGNORE INTO OperationAggregate (eventId, aggregateType, aggregateId, version, updatedAt)
        VALUES (${envelope.eventId}, ${envelope.aggregateType}, ${envelope.aggregateId}, 0, NOW(3))`;
      const [aggregate] = await tx.$queryRaw<Array<{ version: number }>>`
        SELECT version FROM OperationAggregate
        WHERE eventId = ${envelope.eventId}
          AND aggregateType = ${envelope.aggregateType}
          AND aggregateId = ${envelope.aggregateId}
        FOR UPDATE`;
      const currentVersion = Number(aggregate?.version ?? 0);

      if (
        definition.policy === 'REVISION' &&
        envelope.expectedAggregateVersion !== currentVersion
      ) {
        const row = await persist(tx, envelope, hash, 'CONFLICT', {
          reason: 'The aggregate changed since the command was created.',
          currentVersion,
        });
        return outcomeFromRow(row);
      }

      const result = await prepared.run({
        tx,
        envelope,
        actorId: context.userId,
        limited: authorization.limited,
      });
      if (result.kind === 'conflict') {
        const row = await persist(tx, envelope, hash, 'CONFLICT', {
          reason: result.reason,
          currentVersion,
        });
        return outcomeFromRow(row);
      }
      if (result.kind === 'rejected' && result.code === 'DEPENDENCY_MISSING') {
        // Not final: the handler waits for data still in transit; the device retries.
        return rejected(commandId, result.code, result.reason);
      }
      if (result.kind === 'rejected') {
        const row = await persist(tx, envelope, hash, 'REJECTED', {
          code: result.code,
          reason: result.reason,
        });
        return outcomeFromRow(row);
      }
      const aggregateVersion = currentVersion + 1;
      await tx.operationAggregate.update({
        where: {
          eventId_aggregateType_aggregateId: {
            eventId: envelope.eventId,
            aggregateType: envelope.aggregateType,
            aggregateId: envelope.aggregateId,
          },
        },
        data: { version: aggregateVersion },
      });
      const row = await persist(tx, envelope, hash, 'APPLIED', { aggregateVersion });
      for (const id of result.touchedCompetitorIds ?? []) touched.add(id);
      return outcomeFromRow(row);
    });
  } catch (error) {
    // A concurrent submission of the same command won the race: answer with its outcome.
    if (isUniqueViolation(error)) {
      const winner = await replay();
      if (winner) return winner;
      return rejected(commandId, 'DEVICE_SEQUENCE_REUSED', 'The device sequence number is taken.');
    }
    throw error;
  }
}

/**
 * Applies a batch of offline commands in order. At-least-once delivery from
 * devices becomes exactly-once effects: every journaled command stores its
 * outcome and a resend with the same envelope returns that outcome.
 */
export async function ingestCommands(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  commands: readonly unknown[],
  nowMs: number = Date.now(),
): Promise<IngestResult> {
  if (commands.length > MAX_COMMANDS_PER_BATCH) {
    throw new AuthzError(`At most ${MAX_COMMANDS_PER_BATCH} commands per batch`, 413);
  }
  const access = await loadEventAccess(db, auth, eventId);
  const hasGrant =
    access.permissions.size > 0 ||
    (await db.offlineGrant.count({ where: { eventId, userId: access.userId } })) > 0;
  if (!hasGrant) throw new AuthzError('Event not found', 404);

  const context: BatchContext = {
    db,
    userId: access.userId,
    eventId,
    nowMs,
  };
  const touched = new Set<number>();
  const outcomes: CommandOutcome[] = [];
  for (const command of commands) {
    outcomes.push(await processOne(context, command, touched));
  }
  const last = await db.operationCommand.findFirst({
    where: { eventId },
    orderBy: { serverSequence: 'desc' },
    select: { serverSequence: true },
  });
  const epochs = await db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { authorityEpoch: true, dataEpoch: true },
  });
  return {
    outcomes,
    serverSequence: Number(last?.serverSequence ?? 0n),
    touchedCompetitorIds: [...touched],
    authorityEpoch: epochs.authorityEpoch,
    dataEpoch: epochs.dataEpoch,
  };
}

/** Permission needed to read applied commands of each aggregate in the change feed. */
const READ_PERMISSION: Record<string, EventPermission> = {
  competitor: 'competitors.read',
  cardAssignment: 'competitors.read',
  rentalCard: 'competitors.read',
  timing: 'results.read',
  result: 'results.read',
  payment: 'payments.read',
  cashdeskSession: 'payments.read',
  startList: 'startlist.read',
};

export interface ChangePage {
  changes: Array<{
    serverSequence: number;
    commandId: string;
    commandType: string;
    aggregateType: string;
    aggregateId: string;
    deviceId: string;
    payload: unknown;
    receivedAt: string;
  }>;
  /** Cursor for the next page; equals `after` when nothing new arrived. */
  nextCursor: number;
  hasMore: boolean;
  authorityEpoch: number;
  dataEpoch: number;
  /**
   * True when the caller's `dataEpoch` is not the current one: the event data
   * was reset, so the cursor is void. Discard the local projection and the
   * pending commands, then reload from cursor 0 (ADR 0034).
   */
  resetRequired: boolean;
}

/**
 * Applied commands after a cursor, for projections on other devices. Commands
 * of aggregates the caller may not read are skipped but still advance the cursor.
 */
export async function listChanges(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  after: number,
  limit: number,
  clientDataEpoch?: number,
): Promise<ChangePage> {
  const access = await requireEventPermission(db, auth, eventId, 'event.read');
  const take = Math.min(Math.max(limit, 1), MAX_CHANGES_PER_PAGE);
  const epochs = await db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { authorityEpoch: true, dataEpoch: true },
  });
  if (clientDataEpoch !== undefined && clientDataEpoch !== epochs.dataEpoch) {
    return {
      changes: [],
      nextCursor: 0,
      hasMore: false,
      authorityEpoch: epochs.authorityEpoch,
      dataEpoch: epochs.dataEpoch,
      resetRequired: true,
    };
  }
  const rows = await db.operationCommand.findMany({
    // Commands of an earlier data epoch stay in the journal for audit but are
    // never replayed onto the current projection.
    where: {
      eventId,
      status: 'APPLIED',
      dataEpoch: epochs.dataEpoch,
      serverSequence: { gt: BigInt(after) },
    },
    orderBy: { serverSequence: 'asc' },
    take: take + 1,
    select: {
      serverSequence: true,
      commandId: true,
      commandType: true,
      aggregateType: true,
      aggregateId: true,
      deviceId: true,
      envelope: true,
      receivedAt: true,
    },
  });
  const page = rows.slice(0, take);
  const visible = page.filter((row) => {
    const permission = READ_PERMISSION[row.aggregateType];
    return permission !== undefined && access.permissions.has(permission);
  });
  const lastRow = page[page.length - 1];
  return {
    changes: visible.map((row) => ({
      serverSequence: Number(row.serverSequence),
      commandId: row.commandId,
      commandType: row.commandType,
      aggregateType: row.aggregateType,
      aggregateId: row.aggregateId,
      deviceId: row.deviceId,
      payload: (row.envelope as { payload?: unknown } | null)?.payload ?? null,
      receivedAt: row.receivedAt.toISOString(),
    })),
    nextCursor: lastRow ? Number(lastRow.serverSequence) : after,
    hasMore: rows.length > take,
    authorityEpoch: epochs.authorityEpoch,
    dataEpoch: epochs.dataEpoch,
    resetRequired: false,
  };
}

function signGrant(grant: Omit<OfflineGrantToken, 'signature'>): string {
  // Purpose-separated key, as for entry access tokens; the secret comes from Vault in deployments.
  const key = `${env.JWT_TOKEN_SECRET_KEY}:${GRANT_SIGNING_PURPOSE}:v${GRANT_SIGNING_VERSION}`;
  return createHmac('sha256', key).update(canonicalGrantPayload(grant)).digest('base64url');
}

/**
 * Issues an offline grant for one device: a snapshot of the caller's offline
 * capable permissions, valid for at most 72 hours. The server keeps the grant
 * and re-validates every command made under it during reconciliation.
 */
export async function issueOfflineGrant(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  input: { deviceId: string; hours: number },
  nowMs: number = Date.now(),
): Promise<OfflineGrantToken> {
  // Fast refusal for callers without any right; the decisive check follows
  // under the event lock, where ingestion and revocation also run.
  await requireEventPermission(db, auth, eventId, 'offline.prepare');
  const hours = Math.min(Math.max(Math.trunc(input.hours), 1), 72);
  const issuedAt = new Date(nowMs);
  const expiresAt = new Date(nowMs + hours * 60 * 60 * 1000);
  const id = randomUUID();
  const unsigned = await eventPunchTransaction(db, eventId, async (tx) => {
    const access = await requireEventPermission(tx, auth, eventId, 'offline.prepare');
    const event = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { authorityEpoch: true },
    });
    const permissions = [...access.permissions].filter((permission) =>
      COMMAND_PERMISSIONS.has(permission),
    );
    await tx.offlineGrant.create({
      data: {
        id,
        eventId,
        userId: access.userId,
        deviceId: input.deviceId,
        permissions,
        issuedAt,
        expiresAt,
        authorityEpoch: event.authorityEpoch,
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: access.organizationId,
      action: 'offline.grant.issue',
      targetType: 'offlineGrant',
      targetId: id,
      details: { hours, permissions: permissions.length },
    });
    const token: Omit<OfflineGrantToken, 'signature'> = {
      grantId: id,
      actorId: access.userId,
      deviceId: input.deviceId,
      eventId,
      organizationId: access.organizationId,
      permissions,
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      authorityEpoch: event.authorityEpoch,
    };
    return token;
  });
  return { ...unsigned, signature: signGrant(unsigned) };
}

/** The grant holder or staff managers may revoke a grant (e.g. a lost laptop). */
export async function revokeOfflineGrant(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  grantId: string,
): Promise<boolean> {
  await loadEventAccess(db, auth, eventId);
  await eventPunchTransaction(db, eventId, async (tx) => {
    const access = await loadEventAccess(tx, auth, eventId);
    const grant = await tx.offlineGrant.findUnique({ where: { id: grantId } });
    if (!grant || grant.eventId !== eventId) throw new AuthzError('Grant not found', 404);
    if (grant.userId !== access.userId && !access.permissions.has('event.members.manage')) {
      throw new AuthzError('Forbidden', 403);
    }
    if (grant.revokedAt) return;
    await tx.offlineGrant.update({ where: { id: grantId }, data: { revokedAt: new Date() } });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: access.organizationId,
      action: 'offline.grant.revoke',
      targetType: 'offlineGrant',
      targetId: grantId,
    });
  });
  return true;
}
