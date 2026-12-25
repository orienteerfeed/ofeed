import { createHmac } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canonicalGrantPayload,
  COMMAND_ENVELOPE_VERSION,
  getCommandDefinition,
  type CommandEnvelope,
  type CommandType,
  type EventPermission,
} from '@repo/event-core';

const receipts = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const refundEntryPaymentInTransaction = vi.hoisted(() => vi.fn());
const refundLimit = vi.hoisted(() => ({ value: null as unknown }));
const dataSource = vi.hoisted(() => ({ value: null as string | null }));
// The refund arithmetic has its own tests (entry-payment-write.test.ts).
vi.mock('../../entry/entry-payment-write.js', () => ({
  refundEntryPaymentInTransaction,
  createEntryPaymentInTransaction: vi.fn(async (_tx: unknown, data: Record<string, unknown>) => {
    receipts.push(data);
    return data;
  }),
}));
const projections = vi.hoisted(() => ({
  projectReadoutResult: vi.fn(async (): Promise<unknown> => null),
  reprojectLatestReadout: vi.fn(async () => null),
  findEffectiveReadout: vi.fn(async (): Promise<unknown> => null),
  hasNewerEffectiveReadout: vi.fn(async () => false),
  EFFECTIVE_READOUT_STATUSES: ['ASSIGNED', 'DUPLICATE'],
  restoreAfterVoid: vi.fn(async () => 'RESTORED'),
}));
// The result evaluation has its own tests (readout-result.test.ts).
vi.mock('../readout-result.js', () => projections);
// The event-wide lock and favorite capture have their own tests; here the fake
// database stands in for the transaction (ADR 0034 lock ordering is covered by the
// MariaDB integration suite).
vi.mock('../../punch/punch-write.js', () => ({
  eventPunchTransaction: (
    client: { $transaction: (operation: (tx: unknown) => Promise<unknown>) => Promise<unknown> },
    _eventId: string,
    operation: (tx: unknown) => Promise<unknown>,
  ) => client.$transaction(operation),
  isPunchWriteConflict: () => false,
}));
vi.mock('../../organizer/access.service.js', () => ({
  loadEventAccess: vi.fn(),
  requireEventPermission: vi.fn(),
}));

import env from '../../../config/env.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { loadEventAccess, requireEventPermission } from '../../organizer/access.service.js';
import {
  GRANT_RECONCILIATION_WINDOW_MS,
  ingestCommands,
  issueOfflineGrant,
  listChanges,
  revokeOfflineGrant,
} from '../operations.service.js';

const EVENT = 'event-1';
const USER = 7;
const NOW = Date.parse('2026-06-01T10:00:00.000Z');
const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: USER };

type Row = Record<string, unknown> & { commandId: string; serverSequence: bigint };

function uniqueError(): Error {
  return new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

function createDb() {
  const commands: Row[] = [];
  const aggregates = new Map<string, number>();
  const grants = new Map<string, Record<string, unknown>>();
  const readouts: Array<Record<string, unknown>> = [];
  const competitors = [
    { id: 1, card: 8001234 as number | null, teamId: null as number | null, eventId: EVENT },
    { id: 2, card: null as number | null, teamId: null as number | null, eventId: EVENT },
    { id: 3, card: 9000001 as number | null, teamId: null as number | null, eventId: 'other' },
  ];
  let sequence = 0n;
  const sessions = new Map<string, Record<string, unknown>>();
  const entries = [{ id: 'entry-1', eventId: EVENT, currency: 'CZK' }];
  receipts.length = 0;
  const db = {
    state: { commands, aggregates, grants, readouts, competitors, sessions, entries },
    raceBeforeCreate: null as null | (() => void),
    $transaction: vi.fn(),
    $executeRaw: vi.fn(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const key = values.slice(0, 3).join('|');
      if (!aggregates.has(key)) aggregates.set(key, 0);
      return 1;
    }),
    $queryRaw: vi.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
      if (strings.join('?').includes('FROM Entry')) {
        return entries
          .filter((entry) => entry.id === values[0] && entry.eventId === values[1])
          .map((entry) => ({ currency: entry.currency }));
      }
      return [{ version: aggregates.get(values.slice(0, 3).join('|')) ?? 0 }];
    }),
    event: {
      findUniqueOrThrow: vi.fn(async () => ({
        authorityEpoch: 1,
        dataEpoch: 1,
        cashdeskRefundLimit: refundLimit.value,
        dataSource: dataSource.value,
        currency: { iso4217Alpha3: 'CZK' },
      })),
    },
    operationCommand: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, any> }) => {
        if (where.commandId) return commands.find((c) => c.commandId === where.commandId) ?? null;
        const key = where.eventId_deviceId_deviceSequence;
        return (
          commands.find(
            (c) =>
              c.eventId === key.eventId &&
              c.deviceId === key.deviceId &&
              c.deviceSequence === key.deviceSequence,
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (db.raceBeforeCreate) {
          const race = db.raceBeforeCreate;
          db.raceBeforeCreate = null;
          race();
          throw uniqueError();
        }
        if (commands.some((c) => c.commandId === data.commandId)) throw uniqueError();
        sequence += 1n;
        const row = {
          ...data,
          serverSequence: sequence,
          receivedAt: new Date(NOW),
        } as unknown as Row;
        commands.push(row);
        return row;
      }),
      findMany: vi.fn(async ({ where, take }: { where: Record<string, any>; take?: number }) => {
        let rows = commands;
        if (where.commandId?.in)
          rows = rows.filter((c) => where.commandId.in.includes(c.commandId));
        if (where.eventId) rows = rows.filter((c) => c.eventId === where.eventId);
        if (where.dataEpoch !== undefined)
          rows = rows.filter((c) => c.dataEpoch === where.dataEpoch);
        if (where.deviceId) rows = rows.filter((c) => c.deviceId === where.deviceId);
        if (where.aggregateType) rows = rows.filter((c) => c.aggregateType === where.aggregateType);
        if (where.status?.in) rows = rows.filter((c) => where.status.in.includes(c.status));
        else if (where.status) rows = rows.filter((c) => c.status === where.status);
        if (where.serverSequence?.gt !== undefined) {
          rows = rows.filter((c) => c.serverSequence > where.serverSequence.gt);
        }
        return take ? rows.slice(0, take) : rows;
      }),
      findFirst: vi.fn(async () => commands[commands.length - 1] ?? null),
    },
    operationAggregate: {
      update: vi.fn(async ({ where, data }: any) => {
        const k = where.eventId_aggregateType_aggregateId;
        aggregates.set(`${k.eventId}|${k.aggregateType}|${k.aggregateId}`, data.version);
      }),
    },
    offlineGrant: {
      findUnique: vi.fn(async ({ where }: any) => grants.get(where.id) ?? null),
      count: vi.fn(
        async ({ where }: any) =>
          [...grants.values()].filter(
            (g) => g.eventId === where.eventId && g.userId === where.userId,
          ).length,
      ),
      create: vi.fn(async ({ data }: any) => {
        grants.set(data.id, { ...data, revokedAt: null });
      }),
      update: vi.fn(async ({ where, data }: any) => {
        grants.set(where.id, { ...grants.get(where.id), ...data });
      }),
    },
    competitor: {
      findFirst: vi.fn(async ({ where }: any) => {
        const found =
          competitors.find(
            (c) =>
              c.eventId === where.class.eventId &&
              (where.id === undefined || typeof where.id === 'object' || c.id === where.id) &&
              (where.card === undefined || c.card === where.card) &&
              (typeof where.id !== 'object' || c.id !== where.id.not),
          ) ?? null;
        return found ? { ...found } : null;
      }),
      findMany: vi.fn(async ({ where }: any) =>
        competitors.filter((c) => c.eventId === where.class.eventId && c.card === where.card),
      ),
      update: vi.fn(async ({ where, data }: any) => {
        const competitor = competitors.find((c) => c.id === where.id);
        if (competitor) Object.assign(competitor, data);
      }),
    },
    cardReadout: {
      findFirst: vi.fn(async ({ where }: any) => {
        return (
          readouts.find(
            (r) =>
              r.eventId === where.eventId &&
              (where.commandId === undefined || r.commandId === where.commandId) &&
              (where.contentHash === undefined ||
                (r.contentHash === where.contentHash &&
                  r.transponderId === where.transponderId &&
                  !(where.status?.notIn ?? []).includes(r.status))),
          ) ?? null
        );
      }),
      create: vi.fn(async ({ data }: any) => {
        readouts.push({ id: `r${readouts.length + 1}`, ...data });
      }),
      update: vi.fn(async ({ where, data }: any) => {
        Object.assign(readouts.find((r) => r.id === where.id) ?? {}, data);
      }),
    },
    resultDecision: { create: vi.fn() },
    cashdeskSession: {
      findUnique: vi.fn(async ({ where }: any) => {
        const row = sessions.get(where.eventId_clientId.clientId);
        return row ? { ...row } : null;
      }),
      create: vi.fn(async ({ data }: any) => {
        sessions.set(data.clientId, { id: `s-${data.clientId}`, closedAt: null, ...data });
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = [...sessions.values()].find((session) => session.id === where.id);
        if (row) Object.assign(row, data);
      }),
    },
    entryPayment: {
      aggregate: vi.fn(async ({ where }: any) => ({
        _sum: {
          amount: receipts
            .filter(
              (receipt: any) => receipt.entryId === where.entryId && receipt.amount.lessThan(0),
            )
            .reduce<Prisma.Decimal | null>(
              (sum, receipt: any) => receipt.amount.plus(sum ?? 0),
              null,
            ),
        },
      })),
      findMany: vi.fn(async ({ where }: any) =>
        receipts
          .filter(
            (receipt) =>
              receipt.eventId === where.eventId &&
              receipt.cashdeskClientId === where.cashdeskClientId,
          )
          .map((receipt) => ({ method: receipt.method, amount: receipt.amount })),
      ),
    },
    protocol: { createMany: vi.fn() },
    auditLog: { create: vi.fn() },
  };
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => unknown) =>
    operation(db),
  );
  return db;
}

let db: ReturnType<typeof createDb>;
let seq = 0;

function grantAccess(permissions: EventPermission[]) {
  const access = {
    userId: USER,
    eventId: EVENT,
    organizationId: null,
    subject: { userId: USER, platformRole: 'USER', organizationRoles: {}, eventRoles: {} },
    permissions: new Set(permissions),
  };
  vi.mocked(loadEventAccess).mockResolvedValue(access as never);
  vi.mocked(requireEventPermission).mockResolvedValue(access as never);
}

function uuid(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

function envelope(
  commandType: CommandType,
  aggregateId: string,
  payload: unknown,
  overrides: Partial<CommandEnvelope> = {},
): CommandEnvelope {
  seq += 1;
  const definition = getCommandDefinition(commandType);
  if (!definition) throw new Error(commandType);
  return {
    envelopeVersion: COMMAND_ENVELOPE_VERSION,
    commandId: uuid(seq),
    commandType,
    schemaVersion: 1,
    organizationId: null,
    eventId: EVENT,
    actorId: USER,
    deviceId: 'laptop-1',
    deviceSequence: seq,
    aggregateType: definition.aggregateType,
    aggregateId,
    expectedAggregateVersion: null,
    createdAt: new Date(NOW - 60_000).toISOString(),
    payload,
    authorizationGrantId: null,
    correlationId: uuid(100_000 + seq),
    dependencies: [],
    ...overrides,
  };
}

function readout(transponderId = 'si:8001234', contentHash = 'a'.repeat(32)) {
  return envelope('timing.readout.record', transponderId, {
    transponderId,
    readAtMs: NOW,
    contentHash,
    evidence: {
      start: null,
      finish: { timeMs: NOW - 1000, ambiguous: false },
      check: null,
      punches: [{ controlCode: 31, timeMs: NOW - 5000, ambiguous: false }],
      precisionMs: 1000,
    },
  });
}

const ALL: EventPermission[] = [
  'event.read',
  'timing.readout',
  'results.read',
  'results.correct',
  'competitors.read',
  'competitors.cards.assign',
  'payments.collect',
  'payments.refund',
  'cashdesk.close',
  'offline.prepare',
];

beforeEach(() => {
  vi.clearAllMocks();
  db = createDb();
  seq = 0;
  grantAccess(ALL);
});

const ingest = (commands: unknown[], now = NOW) =>
  ingestCommands(db as never, auth, EVENT, commands, now);

afterEach(() => {
  dataSource.value = null;
});

describe('command ingestion', () => {
  it('applies a readout once and replays the stored outcome on resend', async () => {
    const command = readout();
    const first = await ingest([command]);
    expect(first.outcomes[0]).toEqual({
      status: 'APPLIED',
      commandId: command.commandId,
      aggregateVersion: 1,
      serverSequence: 1,
    });
    expect(db.state.readouts[0]).toMatchObject({ status: 'ASSIGNED', competitorId: 1 });
    expect(first.touchedCompetitorIds).toEqual([1]);

    // Key order must not matter for idempotency.
    const reordered = Object.fromEntries(Object.entries(command).reverse());
    const second = await ingest([reordered]);
    expect(second.outcomes[0]).toEqual(first.outcomes[0]);
    expect(db.state.readouts).toHaveLength(1);
  });

  it.each(['QUICKEVENT', 'MEOS', 'IOF_XML'])(
    'takes no readout when the timing software is %s',
    async (source) => {
      dataSource.value = source;
      const result = await ingest([readout()]);
      expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'NOT_SUPPORTED' });
      expect(db.state.readouts).toHaveLength(0);
      expect(projections.projectReadoutResult).not.toHaveBeenCalled();
    },
  );

  it('rejects a reused commandId with a different envelope', async () => {
    const command = readout();
    await ingest([command]);
    const tampered = { ...command, payload: { ...(command.payload as object), readAtMs: NOW + 1 } };
    const result = await ingest([tampered]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'DUPLICATE_COMMAND_ID' });
  });

  it('keeps duplicate readout evidence but marks it DUPLICATE', async () => {
    await ingest([readout(), readout()]);
    expect(db.state.readouts.map((r) => r.status)).toEqual(['ASSIGNED', 'DUPLICATE']);
    expect(db.state.readouts[1]?.competitorId).toBe(1);
    // Only the first content sets the result; the duplicate changes nothing.
    expect(projections.projectReadoutResult).toHaveBeenCalledTimes(1);
    expect(projections.projectReadoutResult).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ eventId: EVENT, competitorId: 1 }),
    );
  });

  it('marks unknown cards and never matches competitors of other events', async () => {
    await ingest([readout('si:9000001')]);
    expect(db.state.readouts[0]).toMatchObject({ status: 'UNKNOWN_CARD', competitorId: null });
  });

  it('rejects payloads that carry extra (personal) fields', async () => {
    const command = readout();
    (command.payload as { evidence: Record<string, unknown> }).evidence.holderName = 'Jana';
    const result = await ingest([command]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'INVALID_PAYLOAD' });
    expect(db.state.readouts).toHaveLength(0);
  });

  it('does not journal commands of another actor, event or unsupported type', async () => {
    const result = await ingest([
      { ...readout(), actorId: 99 },
      { ...readout(), eventId: 'other' },
      envelope('competitor.update', 'c1', {}),
      { not: 'an envelope' },
    ]);
    expect(result.outcomes.map((o) => o.status === 'REJECTED' && o.code)).toEqual([
      'FORBIDDEN',
      'EVENT_MISMATCH',
      'NOT_SUPPORTED',
      'INVALID_ENVELOPE',
    ]);
    expect(db.state.commands).toHaveLength(0);
  });

  it('journals a forbidden command as REJECTED so the decision is final', async () => {
    grantAccess(['event.read']);
    const command = readout();
    const result = await ingest([command]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'FORBIDDEN' });
    expect(db.state.commands[0]?.status).toBe('REJECTED');
    expect(db.state.readouts).toHaveLength(0);
  });

  it('rejects a reused device sequence number', async () => {
    const first = readout();
    await ingest([first]);
    const clash = {
      ...readout('si:8001235', 'b'.repeat(32)),
      deviceSequence: first.deviceSequence,
    };
    const result = await ingest([clash]);
    expect(result.outcomes[0]).toMatchObject({ code: 'DEVICE_SEQUENCE_REUSED' });
  });

  it('answers a lost race with the winning outcome', async () => {
    const command = readout();
    // The racing row must carry the real hash: compute it through a first ingest on a copy.
    const probe = createDb();
    await ingestCommands(probe as never, auth, EVENT, [command], NOW);
    const winnerHash = probe.state.commands[0]?.envelopeHash as string;
    db.raceBeforeCreate = () => {
      db.state.commands.push({
        commandId: command.commandId,
        eventId: EVENT,
        envelopeHash: winnerHash,
        status: 'APPLIED',
        outcome: { aggregateVersion: 1 },
        serverSequence: 41n,
      });
    };
    const result = await ingest([command]);
    expect(result.outcomes[0]).toEqual({
      status: 'APPLIED',
      commandId: command.commandId,
      aggregateVersion: 1,
      serverSequence: 41,
    });
  });
});

describe('readout voiding', () => {
  const voidOf = (readoutCommandId: string, reason: string | null = 'Test read') =>
    envelope('readout.void', readoutCommandId, { readoutCommandId, reason });

  it('stores the result before the readout so it can be restored', async () => {
    projections.projectReadoutResult.mockResolvedValueOnce({
      written: true,
      before: { status: 'Inactive', startTime: null, finishTime: null, time: null, splits: [] },
    });
    await ingest([readout()]);
    expect(db.state.readouts[0]).toMatchObject({
      status: 'ASSIGNED',
      resultBefore: { status: 'Inactive', splits: [] },
    });
  });

  it('voids the effective readout and restores the result', async () => {
    const record = readout();
    await ingest([record]);
    projections.findEffectiveReadout.mockResolvedValueOnce({ id: 'r1', evidence: {} });
    const result = await ingest([voidOf(record.commandId)]);
    expect(result.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    expect(db.state.readouts[0]).toMatchObject({
      status: 'VOIDED',
      voidedById: USER,
      voidReason: 'Test read',
      competitorId: 1,
    });
    expect(projections.restoreAfterVoid).toHaveBeenCalledWith(expect.anything(), {
      eventId: EVENT,
      competitorId: 1,
      actorId: USER,
    });
    expect(result.touchedCompetitorIds).toEqual([1]);

    // Voiding again changes nothing; assigning a voided readout is refused.
    const again = await ingest([voidOf(record.commandId)]);
    expect(again.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    expect(projections.restoreAfterVoid).toHaveBeenCalledTimes(1);
    const assign = await ingest([
      envelope('readout.assign', record.commandId, {
        readoutCommandId: record.commandId,
        competitorId: 2,
      }),
    ]);
    expect(assign.outcomes[0]).toMatchObject({ status: 'CONFLICT' });
  });

  it('leaves the result alone when a later readout sets it', async () => {
    const record = readout();
    await ingest([record]);
    projections.findEffectiveReadout.mockResolvedValueOnce({ id: 'later', evidence: {} });
    const result = await ingest([voidOf(record.commandId, null)]);
    expect(db.state.readouts[0]).toMatchObject({ status: 'VOIDED', voidReason: null });
    expect(projections.restoreAfterVoid).not.toHaveBeenCalled();
    expect(result.touchedCompetitorIds).toEqual([]);
  });

  it('reads the same card content again as a new readout after voiding', async () => {
    const first = readout();
    await ingest([first, voidOf(first.commandId)]);
    await ingest([readout()]);
    expect(db.state.readouts.map((r) => r.status)).toEqual(['VOIDED', 'ASSIGNED']);
  });

  it('rejects voiding an unknown readout', async () => {
    const result = await ingest([voidOf(uuid(999))]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'NOT_FOUND' });
  });
});

describe('dependencies and aggregates', () => {
  it('holds back commands whose dependency has not arrived and rejects after a rejected one', async () => {
    const dependency = readout();
    const assign = envelope(
      'readout.assign',
      dependency.commandId,
      { readoutCommandId: dependency.commandId, competitorId: 2 },
      { dependencies: [dependency.commandId] },
    );
    const early = await ingest([assign]);
    expect(early.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'DEPENDENCY_MISSING' });
    expect(db.state.commands).toHaveLength(0);

    const late = await ingest([dependency, assign]);
    expect(late.outcomes.map((o) => o.status)).toEqual(['APPLIED', 'APPLIED']);
    expect(db.state.readouts[0]).toMatchObject({ competitorId: 2, assignedById: USER });

    grantAccess(['event.read']);
    const forbidden = readout('si:8001239', 'c'.repeat(32));
    const dependent = envelope(
      'readout.assign',
      forbidden.commandId,
      { readoutCommandId: forbidden.commandId, competitorId: 2 },
      { dependencies: [forbidden.commandId] },
    );
    grantAccess(['event.read']);
    await ingest([forbidden]);
    grantAccess(ALL);
    const result = await ingest([dependent]);
    expect(result.outcomes[0]).toMatchObject({ code: 'DEPENDENCY_REJECTED' });
  });

  it('requires the aggregate id the command type defines', async () => {
    const command = readout();
    const result = await ingest([{ ...command, aggregateId: 'something-else' }]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'INVALID_ENVELOPE' });
  });

  it('increments aggregate versions per entity', async () => {
    const result = await ingest([readout(), readout('si:8001234', 'd'.repeat(32))]);
    expect(result.outcomes.map((o) => o.status === 'APPLIED' && o.aggregateVersion)).toEqual([
      1, 2,
    ]);
  });
});

describe('card assignment', () => {
  it('assigns exclusively and records a protocol entry for QuickEvent/MeOS', async () => {
    const taken = envelope('card.assign', 'si:8001234', {
      competitorId: 2,
      transponderId: 'si:8001234',
    });
    const free = envelope('card.assign', 'si:8001299', {
      competitorId: 2,
      transponderId: 'si:8001299',
      origin: 'START',
    });
    const result = await ingest([taken, free]);
    expect(result.outcomes[0]).toMatchObject({ status: 'CONFLICT' });
    expect(result.outcomes[1]).toMatchObject({ status: 'APPLIED' });
    expect(db.state.competitors[1]?.card).toBe(8001299);
    expect(db.protocol.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          competitorId: 2,
          origin: 'START',
          type: 'si_card_change',
          previousValue: null,
          newValue: '8001299',
          authorId: USER,
        }),
      ],
    });
  });

  it('rejects competitors outside the event', async () => {
    const command = envelope('card.assign', 'si:8001300', {
      competitorId: 3,
      transponderId: 'si:8001300',
    });
    const result = await ingest([command]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'NOT_FOUND' });
  });
});

describe('offline grants', () => {
  async function issue(hours = 24, permissions: EventPermission[] = ALL) {
    grantAccess(permissions);
    const grant = await issueOfflineGrant(
      db as never,
      auth,
      EVENT,
      { deviceId: 'laptop-1', hours },
      NOW - 3_600_000,
    );
    grantAccess(['event.read']);
    return grant;
  }

  it('issues a signed grant limited to offline-capable permissions', async () => {
    const grant = await issue(500);
    expect(Date.parse(grant.expiresAt) - Date.parse(grant.issuedAt)).toBe(72 * 3_600_000);
    expect(grant.permissions).toContain('timing.readout');
    expect(grant.permissions).not.toContain('event.read');
    expect(grant.permissions).not.toContain('offline.prepare');
    const { signature, ...unsigned } = grant;
    const key = `${env.JWT_TOKEN_SECRET_KEY}:offline-grant:v1`;
    expect(signature).toBe(
      createHmac('sha256', key).update(canonicalGrantPayload(unsigned)).digest('base64url'),
    );
    expect(db.auditLog.create).toHaveBeenCalled();
  });

  it('applies commands made offline under a valid grant after permissions were lost', async () => {
    const grant = await issue();
    const result = await ingest([{ ...readout(), authorizationGrantId: grant.grantId }]);
    expect(result.outcomes[0]).toMatchObject({ status: 'APPLIED' });
  });

  it('rejects revoked, superseded, expired and late grants', async () => {
    const grant = await issue(1);
    const withGrant = (overrides: Partial<CommandEnvelope> = {}) => ({
      ...readout('si:8001234', String(seq).padStart(32, 'e')),
      authorizationGrantId: grant.grantId,
      ...overrides,
    });

    const afterExpiry = await ingest([withGrant({ createdAt: new Date(NOW + 1).toISOString() })]);
    expect(afterExpiry.outcomes[0]).toMatchObject({ code: 'GRANT_EXPIRED' });

    const tooLate = await ingest(
      [withGrant()],
      Date.parse(grant.expiresAt) + GRANT_RECONCILIATION_WINDOW_MS + 1,
    );
    expect(tooLate.outcomes[0]).toMatchObject({ code: 'GRANT_EXPIRED' });

    db.event.findUniqueOrThrow.mockResolvedValueOnce({ authorityEpoch: 2, dataEpoch: 1 } as never);
    const superseded = await ingest([withGrant({ authorityEpoch: 2 })]);
    expect(superseded.outcomes[0]).toMatchObject({ code: 'GRANT_REVOKED' });

    const otherDevice = await ingest([withGrant({ deviceId: 'laptop-2' })]);
    expect(otherDevice.outcomes[0]).toMatchObject({ code: 'FORBIDDEN' });

    await revokeOfflineGrant(db as never, auth, EVENT, grant.grantId);
    const revoked = await ingest([withGrant()]);
    expect(revoked.outcomes[0]).toMatchObject({ code: 'GRANT_REVOKED' });
  });

  it('only the holder or a staff manager may revoke a grant', async () => {
    const grant = await issue();
    vi.mocked(loadEventAccess).mockResolvedValue({
      userId: 99,
      eventId: EVENT,
      organizationId: null,
      permissions: new Set(['event.read']),
    } as never);
    await expect(revokeOfflineGrant(db as never, auth, EVENT, grant.grantId)).rejects.toMatchObject(
      { statusCode: 403 },
    );
  });

  it('hides the event from users without permissions or grants', async () => {
    grantAccess([]);
    await expect(ingest([readout()])).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('change feed', () => {
  it('returns applied commands the caller may read and always advances the cursor', async () => {
    await ingest([
      readout(),
      envelope('cashdesk.session.open', uuid(900), {
        sessionClientId: uuid(900),
        currency: 'CZK',
        openingMinor: 50_000,
      }),
    ]);
    grantAccess(['event.read', 'results.read']);
    const page = await listChanges(db as never, auth, EVENT, 0, 10);
    expect(page.changes.map((c) => c.commandType)).toEqual(['timing.readout.record']);
    expect(page.nextCursor).toBe(2);
    expect(page.hasMore).toBe(false);
    const empty = await listChanges(db as never, auth, EVENT, page.nextCursor, 10);
    expect(empty).toMatchObject({
      changes: [],
      nextCursor: 2,
      hasMore: false,
      resetRequired: false,
      dataEpoch: 1,
    });
  });
});

describe('authority and data epochs (ADR 0034)', () => {
  const epochs = (authorityEpoch: number, dataEpoch: number) =>
    db.event.findUniqueOrThrow.mockResolvedValue({
      authorityEpoch,
      dataEpoch,
      cashdeskRefundLimit: null,
      dataSource: null,
      currency: { iso4217Alpha3: 'CZK' },
    } as never);

  it('treats an envelope without epochs as the initial generation', async () => {
    const result = await ingest([readout()]);
    expect(result.outcomes[0]).toMatchObject({ status: 'APPLIED' });
    expect(result).toMatchObject({ authorityEpoch: 1, dataEpoch: 1 });
  });

  it('journals but never applies a command captured before a data reset, even for current staff', async () => {
    epochs(1, 2);
    const stale = { ...readout(), dataEpoch: 1 };
    const result = await ingest([stale]);
    expect(result.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'DATA_EPOCH_STALE' });
    expect(db.state.readouts).toHaveLength(0);
    // Kept for audit with the epoch it was captured under; resend returns the same outcome.
    expect(db.state.commands[0]).toMatchObject({ status: 'REJECTED', dataEpoch: 1 });
    expect((await ingest([stale])).outcomes[0]).toMatchObject({ code: 'DATA_EPOCH_STALE' });
    expect(db.state.commands).toHaveLength(1);
  });

  it('refuses a command from before an ownership/authority change', async () => {
    epochs(2, 1);
    const result = await ingest([{ ...readout(), authorityEpoch: 1 }]);
    expect(result.outcomes[0]).toMatchObject({ code: 'AUTHORITY_EPOCH_STALE' });
    expect(db.state.readouts).toHaveLength(0);
    // A device that resynchronized stamps the new epoch and is accepted.
    const fresh = await ingest([{ ...readout('si:8001234', 'b'.repeat(32)), authorityEpoch: 2 }]);
    expect(fresh.outcomes[0]).toMatchObject({ status: 'APPLIED' });
  });

  it('answers a repeated delivery with the stored outcome (lost acknowledgment)', async () => {
    const command = readout();
    const first = await ingest([command]);
    const again = await ingest([command]);
    expect(again.outcomes[0]).toEqual(first.outcomes[0]);
    expect(db.state.readouts).toHaveLength(1);
  });

  it('serves only current-epoch changes and signals a reset for an older projection', async () => {
    await ingest([readout()]);
    grantAccess(['event.read', 'results.read']);
    epochs(1, 2);
    const reset = await listChanges(db as never, auth, EVENT, 5, 10, 1);
    expect(reset).toMatchObject({ resetRequired: true, nextCursor: 0, dataEpoch: 2, changes: [] });
    const current = await listChanges(db as never, auth, EVENT, 0, 10, 2);
    expect(current.resetRequired).toBe(false);
    // The epoch-1 command stays in the journal but is not replayed onto epoch 2.
    expect(current.changes).toEqual([]);
  });
});

describe('race office cashdesk', () => {
  const SESSION = uuid(950);
  const open = () =>
    envelope('cashdesk.session.open', SESSION, {
      sessionClientId: SESSION,
      currency: 'CZK',
      openingMinor: 50_000,
    });
  const pay = (amountMinor: number, overrides: Record<string, unknown> = {}) =>
    envelope('payment.record', 'entry-1', {
      entryId: 'entry-1',
      method: 'CASH',
      amountMinor,
      currency: 'CZK',
      paidAtMs: NOW - 1000,
      cashdeskSessionClientId: SESSION,
      ...overrides,
    });
  const close = (paymentCount: number, closingMinor = 80_000) =>
    envelope('cashdesk.session.close', SESSION, {
      sessionClientId: SESSION,
      closingMinor,
      note: null,
      paymentCount,
    });

  it('records receipts in the session and closes with the expected balance', async () => {
    const payment = pay(25_050);
    const result = await ingest([open(), payment, pay(10_000, { method: 'QR' })]);
    expect(result.outcomes.map((o) => o.status)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    expect(receipts[0]).toMatchObject({
      clientPaymentId: payment.commandId,
      operatorId: USER,
      deviceId: 'laptop-1',
      currency: 'CZK',
      method: 'CASH',
      cashdeskClientId: SESSION,
    });
    expect((receipts[0]?.amount as Prisma.Decimal).toFixed(2)).toBe('250.50');

    const closed = await ingest([close(2)]);
    expect(closed.outcomes[0]?.status).toBe('APPLIED');
    expect(db.state.sessions.get(SESSION)).toMatchObject({
      closingMinor: 80_000,
      // Opening 500.00 + cash 250.50; QR does not go into the drawer.
      expectedMinor: 75_050,
    });
  });

  it('waits for receipts still in transit before closing, without journaling the wait', async () => {
    await ingest([open(), pay(1_000)]);
    const early = close(2);
    const first = await ingest([early]);
    expect(first.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'DEPENDENCY_MISSING' });
    expect(db.state.commands.some((c) => c.commandId === early.commandId)).toBe(false);

    await ingest([pay(2_000)]);
    const retried = await ingest([early]);
    expect(retried.outcomes[0]?.status).toBe('APPLIED');
    expect(db.state.sessions.get(SESSION)?.expectedMinor).toBe(53_000);
  });

  it('rejects cash without a session, foreign or closed sessions and currency mismatches', async () => {
    await ingest([open()]);
    const noSession = await ingest([pay(100, { cashdeskSessionClientId: null })]);
    expect(noSession.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'INVALID_PAYLOAD' });

    const euro = await ingest([pay(100, { currency: 'EUR' })]);
    expect(euro.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'INVALID_PAYLOAD' });

    const otherDevice = pay(100);
    const foreign = await ingest([{ ...otherDevice, deviceId: 'tablet-2' }]);
    expect(foreign.outcomes[0]?.status).toBe('CONFLICT');

    const unknownEntry = await ingest([
      envelope('payment.record', 'entry-9', {
        entryId: 'entry-9',
        method: 'QR',
        amountMinor: 100,
        currency: 'CZK',
        paidAtMs: NOW,
        cashdeskSessionClientId: null,
      }),
    ]);
    expect(unknownEntry.outcomes[0]).toMatchObject({ status: 'REJECTED', code: 'NOT_FOUND' });

    await ingest([close(0, 50_000)]);
    const late = await ingest([pay(100)]);
    expect(late.outcomes[0]?.status).toBe('CONFLICT');
    expect(receipts).toHaveLength(0);
  });

  const refund = (overrides: Record<string, unknown> = {}) =>
    envelope('payment.compensate', 'entry-1', {
      entryId: 'entry-1',
      kind: 'REFUND',
      method: 'CASH',
      amountMinor: 10_000,
      currency: 'CZK',
      reason: 'Did not start',
      paidAtMs: NOW - 1000,
      cashdeskSessionClientId: SESSION,
      ...overrides,
    });

  it('returns cash from the open session and lowers the expected balance', async () => {
    refundEntryPaymentInTransaction.mockImplementation(async (_tx, data) => {
      receipts.push({ ...data, amount: data.amount.negated() });
      return data;
    });
    const command = refund();
    const result = await ingest([open(), pay(25_000), command]);
    expect(result.outcomes.map((o) => o.status)).toEqual(['APPLIED', 'APPLIED', 'APPLIED']);
    expect(refundEntryPaymentInTransaction).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        entryId: 'entry-1',
        clientPaymentId: command.commandId,
        kind: 'REFUND',
        reason: 'Did not start',
        operatorId: USER,
        cashdeskClientId: SESSION,
      }),
    );
    await ingest([close(2, 65_000)]);
    expect(db.state.sessions.get(SESSION)?.expectedMinor).toBe(65_000);
  });

  it('closes a session whose refund was refused', async () => {
    refundEntryPaymentInTransaction.mockResolvedValue(null);
    await ingest([open(), pay(25_000), refund()]);
    expect((await ingest([close(3, 75_000)])).outcomes[0]).toMatchObject({
      code: 'DEPENDENCY_MISSING',
    });
    expect((await ingest([close(2, 75_000)])).outcomes[0]?.status).toBe('APPLIED');
    expect(db.state.sessions.get(SESSION)?.expectedMinor).toBe(75_000);
  });

  it('refuses a refund above the received amount, without a session, reason or permission', async () => {
    await ingest([open()]);
    refundEntryPaymentInTransaction.mockResolvedValue(null);
    expect((await ingest([refund()])).outcomes[0]).toMatchObject({ status: 'CONFLICT' });

    refundEntryPaymentInTransaction.mockClear();
    for (const invalid of [
      { cashdeskSessionClientId: null },
      { reason: ' ' },
      { amountMinor: 0 },
    ]) {
      expect((await ingest([refund(invalid)])).outcomes[0]).toMatchObject({
        status: 'REJECTED',
        code: 'INVALID_PAYLOAD',
      });
    }
    grantAccess(ALL.filter((permission) => permission !== 'payments.refund'));
    expect((await ingest([refund()])).outcomes[0]).toMatchObject({
      status: 'REJECTED',
      code: 'FORBIDDEN',
    });
    expect(refundEntryPaymentInTransaction).not.toHaveBeenCalled();
  });
});

describe('refunds by a cash desk operator', () => {
  const CASHIER: EventPermission[] = ['event.read', 'payments.collect', 'payments.refund.limited'];
  const refund = (amountMinor: number, overrides: Partial<CommandEnvelope> = {}) =>
    envelope(
      'payment.compensate',
      'entry-1',
      {
        entryId: 'entry-1',
        kind: 'REFUND',
        method: 'QR',
        amountMinor,
        currency: 'CZK',
        reason: 'Did not start',
        paidAtMs: NOW - 1000,
        cashdeskSessionClientId: null,
      },
      overrides,
    );
  const outcome = async (command: CommandEnvelope) => (await ingest([command])).outcomes[0];

  beforeEach(() => {
    receipts.length = 0;
    refundLimit.value = new Prisma.Decimal(200);
    grantAccess(CASHIER);
    refundEntryPaymentInTransaction.mockReset();
    refundEntryPaymentInTransaction.mockImplementation(async (_tx, data) => {
      receipts.push({ ...data, amount: data.amount.negated() });
      return data;
    });
  });

  it('allows the limit per entry, also when split into several refunds', async () => {
    expect(await outcome(refund(15_000))).toMatchObject({ status: 'APPLIED' });
    expect(await outcome(refund(5_001))).toMatchObject({ status: 'REJECTED', code: 'FORBIDDEN' });
    expect(await outcome(refund(5_000))).toMatchObject({ status: 'APPLIED' });
    expect(refundEntryPaymentInTransaction).toHaveBeenCalledTimes(2);
  });

  it('refuses everything while the event has no limit', async () => {
    refundLimit.value = null;
    expect(await outcome(refund(1))).toMatchObject({ status: 'REJECTED', code: 'FORBIDDEN' });
    expect(refundEntryPaymentInTransaction).not.toHaveBeenCalled();
  });

  it('does not limit somebody with payments.refund', async () => {
    refundLimit.value = null;
    grantAccess([...CASHIER, 'payments.refund']);
    expect(await outcome(refund(500_000))).toMatchObject({ status: 'APPLIED' });
  });

  it('keeps the limit for commands made under an offline grant', async () => {
    grantAccess(['event.read']);
    const grant = (permissions: EventPermission[]) =>
      db.offlineGrant.findUnique.mockResolvedValue({
        id: uuid(900),
        userId: USER,
        eventId: EVENT,
        deviceId: 'laptop-1',
        permissions,
        issuedAt: new Date(NOW - 3_600_000),
        expiresAt: new Date(NOW + 3_600_000),
        authorityEpoch: 1,
        revokedAt: null,
      } as never);
    const withGrant = { authorizationGrantId: uuid(900) };
    grant(['payments.refund.limited']);
    expect(await outcome(refund(20_001, withGrant))).toMatchObject({ code: 'FORBIDDEN' });
    expect(await outcome(refund(20_000, withGrant))).toMatchObject({ status: 'APPLIED' });
    grant(['payments.refund']);
    expect(await outcome(refund(90_000, withGrant))).toMatchObject({ status: 'APPLIED' });
    grant(['payments.collect']);
    expect(await outcome(refund(1, withGrant))).toMatchObject({ code: 'FORBIDDEN' });
  });
});
