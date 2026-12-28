import { createHash, randomUUID } from 'node:crypto';
import { createEntryOrderInputSchema, type CreateEntryOrderInput } from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { McpOperationProposal, Prisma } from '../../generated/prisma/client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import env from '../../config/env.js';
import { logger } from '../../lib/logging.js';
import { AuthzError, isDelegatedAuth, type AuthzAuthContext } from '../../utils/authz.js';
import { createEntryOrder, entryOrderStatusUpdateForGraphQL } from '../entry/entry.service.js';
import { effectiveFeatures, getMcpSettings, getUserPolicy } from '../mcp/mcp-policy.service.js';
import { writeAudit } from '../organizer/audit.js';
import { eventPunchTransaction } from '../punch/punch-write.js';
import {
  getEntryDraft,
  priceFingerprint,
  quoteDraft,
  type DraftQuote,
} from './entry-draft.service.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

/**
 * Operation proposals (ADR 0038). An AI connector can only PROPOSE an R4
 * operation; it executes after the signed-in user approves it inside OFeed.
 * The proposal is bound to the user, client, grant, target and a hash of the
 * normalized payload; approval re-validates and re-prices, and execution is a
 * conditional status transition so it happens at most once.
 */
export const PROPOSAL_TTL_MS = 15 * 60_000;

export interface ProposalOrigin {
  userId: number;
  clientRowId: string | null;
  grantId: string | null;
}

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort()
      .map(
        (key) => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

export const payloadHash = (value: unknown) =>
  createHash('sha256').update(canonicalJson(value)).digest('hex');

export const approvalUrl = (proposalId: string) =>
  `${env.CLIENT_APP_URL.replace(/\/$/, '')}/connect/approve/${encodeURIComponent(proposalId)}`;

async function createOrReplay(
  db: Db,
  data: Omit<
    Prisma.McpOperationProposalUncheckedCreateInput,
    'id' | 'expiresAt' | 'payloadHash'
  > & {
    payload: Prisma.InputJsonValue;
  },
  now: Date,
): Promise<{ proposal: McpOperationProposal; replayed: boolean }> {
  const hash = payloadHash(data.payload);
  const existing = await db.mcpOperationProposal.findUnique({
    where: {
      userId_idempotencyKey: { userId: data.userId, idempotencyKey: data.idempotencyKey },
    },
  });
  if (existing) {
    if (existing.payloadHash !== hash || existing.kind !== data.kind) {
      throw new ConflictError(
        'This idempotency key was already used for a different operation.',
        'IDEMPOTENCY_KEY_REUSED',
      );
    }
    return { proposal: await refreshExpiry(db, existing, now), replayed: true };
  }
  const proposal = await db.mcpOperationProposal.create({
    data: {
      ...data,
      id: randomUUID(),
      payloadHash: hash,
      expiresAt: new Date(now.getTime() + PROPOSAL_TTL_MS),
    },
  });
  await writeAudit(db, {
    actorId: data.userId,
    eventId: data.eventId,
    action: 'mcp.proposal.create',
    targetType: 'McpOperationProposal',
    targetId: proposal.id,
    details: {
      kind: data.kind,
      clientRowId: data.clientRowId ?? null,
      grantId: data.grantId ?? null,
    },
  });
  return { proposal, replayed: false };
}

export function draftToOrderInput(
  content: Awaited<ReturnType<typeof getEntryDraft>>['content'],
  quote: DraftQuote,
): CreateEntryOrderInput {
  const paymentMethod = content.paymentMethod ?? quote.paymentMethods[0];
  if (!paymentMethod) throw new ValidationError('No payment method is available for this event.');
  return createEntryOrderInputSchema.parse({
    contactEmail: content.contact.email,
    contactFirstname: content.contact.firstname,
    contactLastname: content.contact.lastname,
    paymentMethod,
    items: content.items,
    ...(content.promoCode ? { promoCode: content.promoCode } : {}),
    ...(content.payerDetails ? { payerDetails: content.payerDetails } : {}),
  });
}

export async function proposeEntryOrder(
  db: AppPrismaClient,
  origin: ProposalOrigin,
  input: { draftId: string; idempotencyKey: string },
  now = new Date(),
) {
  const draft = await getEntryDraft(db, origin.userId, input.draftId, now);
  const quote = await quoteDraft(db, draft, now);
  if (!quote.valid) {
    throw new ValidationError(
      `The entry is not valid: ${quote.problems.map((problem) => problem.message).join(' ')}`,
    );
  }
  const order = draftToOrderInput(draft.content, quote);
  const { proposal, replayed } = await createOrReplay(
    db,
    {
      kind: 'ENTRY_ORDER_SUBMIT',
      userId: origin.userId,
      clientRowId: origin.clientRowId,
      grantId: origin.grantId,
      eventId: draft.eventId,
      targetType: 'Event',
      targetId: draft.eventId,
      payload: order as unknown as Prisma.InputJsonValue,
      priceSnapshot: priceFingerprint(quote) as unknown as Prisma.InputJsonValue,
      idempotencyKey: input.idempotencyKey,
    },
    now,
  );
  return { proposal, replayed, quote };
}

export async function proposeEntryCancellation(
  db: AppPrismaClient,
  origin: ProposalOrigin,
  input: { entryId: string; idempotencyKey: string },
  now = new Date(),
) {
  const entry = await db.entry.findFirst({
    where: { id: input.entryId, userId: origin.userId },
    select: {
      id: true,
      eventId: true,
      status: true,
      paid: true,
      totalAmount: true,
      currency: true,
    },
  });
  if (!entry) throw new NotFoundError('Entry order not found');
  if (entry.status === 'CANCELLED' || entry.status === 'REJECTED') {
    throw new ConflictError('The entry order is already closed.', 'ENTRY_CLOSED');
  }
  return createOrReplay(
    db,
    {
      kind: 'ENTRY_ORDER_CANCEL',
      userId: origin.userId,
      clientRowId: origin.clientRowId,
      grantId: origin.grantId,
      eventId: entry.eventId,
      targetType: 'Entry',
      targetId: entry.id,
      payload: { entryId: entry.id },
      resourceVersion: entry.status,
      priceSnapshot: {
        total: entry.totalAmount.toNumber(),
        currency: entry.currency,
        paid: entry.paid,
      },
      idempotencyKey: input.idempotencyKey,
    },
    now,
  );
}

/**
 * Admin switches and blocks must also stop operations that were prepared before
 * them: approval is the moment the connector actually changes data.
 */
async function connectorBlocked(
  db: AppPrismaClient,
  proposal: McpOperationProposal,
  userId: number,
): Promise<boolean> {
  const features = effectiveFeatures(await getMcpSettings(db));
  if (!features.enabled || !features.registration) return true;
  if ((await getUserPolicy(db, userId)).suspended) return true;
  if (!proposal.clientRowId) return false;
  const client = await db.connectorClient.findUnique({
    where: { id: proposal.clientRowId },
    select: { disabledAt: true },
  });
  return !client || client.disabledAt !== null;
}

/** The order as it is now; a cancellation is only approved if it did not change. */
function currentEntry(db: Db, entryId: string, userId: number) {
  return db.entry.findFirst({
    where: { id: entryId, userId },
    select: { status: true, paid: true, totalAmount: true, currency: true },
  });
}

/** Expires a pending proposal lazily; returns the current row. */
async function refreshExpiry(db: Db, proposal: McpOperationProposal, now: Date) {
  if (proposal.status === 'PENDING' && proposal.expiresAt <= now) {
    await db.mcpOperationProposal.updateMany({
      where: { id: proposal.id, status: 'PENDING' },
      data: { status: 'EXPIRED', decidedAt: now },
    });
    return { ...proposal, status: 'EXPIRED' as const, decidedAt: now };
  }
  return proposal;
}

export async function getProposalForUser(
  db: Db,
  userId: number,
  proposalId: string,
  now = new Date(),
) {
  if (!/^[0-9a-f-]{36}$/i.test(proposalId)) throw new NotFoundError('Proposal not found');
  const proposal = await db.mcpOperationProposal.findFirst({ where: { id: proposalId, userId } });
  if (!proposal) throw new NotFoundError('Proposal not found');
  return refreshExpiry(db, proposal, now);
}

function requireInteractiveUser(auth: AuthzAuthContext | null | undefined): number {
  // Approval must come from the user's own OFeed session, never from a connector token.
  if (!auth?.isAuthenticated || auth.type !== 'jwt' || isDelegatedAuth(auth)) {
    throw new AuthzError('Sign in to OFeed to approve this request', 401);
  }
  const userId = Number(auth.userId);
  if (!Number.isSafeInteger(userId) || userId <= 0) throw new AuthzError('Sign in required', 401);
  return userId;
}

export type ProposalDecision =
  | { status: 'EXECUTED'; resultRef: string | null }
  | { status: 'INVALIDATED' | 'EXPIRED' | 'REJECTED' | 'FAILED'; errorCode: string | null };

async function markFailed(
  db: AppPrismaClient,
  id: string,
  from: 'PENDING' | 'APPROVED',
  status: 'FAILED' | 'INVALIDATED',
  errorCode: string,
  now: Date,
) {
  await db.mcpOperationProposal.updateMany({
    where: { id, status: from },
    data: { status, errorCode: errorCode.slice(0, 64), decidedAt: now },
  });
}

function errorCodeOf(error: unknown) {
  if (error instanceof ConflictError) return error.errorCode ?? 'CONFLICT';
  if (error instanceof ValidationError) return 'VALIDATION_FAILED';
  if (error instanceof NotFoundError) return 'NOT_FOUND';
  if (error instanceof AuthzError) return 'FORBIDDEN';
  return 'EXECUTION_FAILED';
}

const isDomainError = (error: unknown) =>
  error instanceof ConflictError ||
  error instanceof ValidationError ||
  error instanceof NotFoundError ||
  error instanceof AuthzError;

async function executeEntrySubmit(
  db: AppPrismaClient,
  proposal: McpOperationProposal,
  userId: number,
  now: Date,
): Promise<ProposalDecision> {
  const order = createEntryOrderInputSchema.parse(proposal.payload);
  // Re-price with the live state; any difference invalidates the approval.
  const draftLike = {
    id: proposal.id,
    userId,
    eventId: proposal.eventId,
    version: 0,
    expiresAt: proposal.expiresAt,
    content: {
      contact: {
        email: order.contactEmail,
        firstname: order.contactFirstname,
        lastname: order.contactLastname,
      },
      items: order.items,
      paymentMethod: order.paymentMethod,
      promoCode: order.promoCode ?? null,
      payerDetails: order.payerDetails ?? null,
    },
  };
  const quote = await quoteDraft(db, draftLike, now);
  if (!quote.valid) {
    await markFailed(
      db,
      proposal.id,
      'PENDING',
      'INVALIDATED',
      quote.problems[0]?.code ?? 'INVALID',
      now,
    );
    return { status: 'INVALIDATED', errorCode: quote.problems[0]?.code ?? 'INVALID' };
  }
  if (canonicalJson(priceFingerprint(quote)) !== canonicalJson(proposal.priceSnapshot)) {
    await markFailed(db, proposal.id, 'PENDING', 'INVALIDATED', 'PRICE_CHANGED', now);
    return { status: 'INVALIDATED', errorCode: 'PRICE_CHANGED' };
  }
  const afterCommit: Array<() => void | Promise<void>> = [];
  try {
    const created = await eventPunchTransaction(db, proposal.eventId, async (tx) => {
      afterCommit.length = 0;
      const claimed = await tx.mcpOperationProposal.updateMany({
        where: { id: proposal.id, userId, status: 'PENDING', expiresAt: { gt: now } },
        data: { status: 'EXECUTED', decidedAt: now, executedAt: now },
      });
      if (claimed.count !== 1)
        throw new ConflictError('The request was already decided.', 'ALREADY_DECIDED');
      const result = await createEntryOrder(
        tx,
        { eventId: proposal.eventId, userId, auth: null, now },
        order,
        { tx, afterCommit },
      );
      await tx.mcpOperationProposal.update({
        where: { id: proposal.id },
        data: { resultRef: result.id },
      });
      await writeAudit(tx, {
        actorId: userId,
        eventId: proposal.eventId,
        action: 'mcp.proposal.execute',
        targetType: 'Entry',
        targetId: result.id,
        details: { proposalId: proposal.id, kind: proposal.kind },
      });
      return result;
    });
    for (const effect of afterCommit) await effect();
    return { status: 'EXECUTED', resultRef: created.id };
  } catch (error) {
    if (error instanceof ConflictError && error.errorCode === 'ALREADY_DECIDED') throw error;
    if (!isDomainError(error)) throw error;
    const code = errorCodeOf(error);
    await markFailed(db, proposal.id, 'PENDING', 'FAILED', code, now);
    return { status: 'FAILED', errorCode: code };
  }
}

async function executeEntryCancel(
  db: AppPrismaClient,
  proposal: McpOperationProposal,
  userId: number,
  now: Date,
): Promise<ProposalDecision> {
  const entry = await currentEntry(db, proposal.targetId, userId);
  const snapshot = {
    total: entry?.totalAmount.toNumber(),
    currency: entry?.currency,
    paid: entry?.paid,
  };
  if (
    !entry ||
    entry.status !== proposal.resourceVersion ||
    canonicalJson(snapshot) !== canonicalJson(proposal.priceSnapshot)
  ) {
    await markFailed(db, proposal.id, 'PENDING', 'INVALIDATED', 'ENTRY_CHANGED', now);
    return { status: 'INVALIDATED', errorCode: 'ENTRY_CHANGED' };
  }
  const claimed = await db.mcpOperationProposal.updateMany({
    where: { id: proposal.id, userId, status: 'PENDING', expiresAt: { gt: now } },
    data: { status: 'APPROVED', decidedAt: now },
  });
  if (claimed.count !== 1)
    throw new ConflictError('The request was already decided.', 'ALREADY_DECIDED');
  try {
    await entryOrderStatusUpdateForGraphQL(
      db,
      { isAuthenticated: true, type: 'jwt', userId },
      { entryId: proposal.targetId, status: 'CANCELLED' },
    );
  } catch (error) {
    if (!isDomainError(error)) {
      await markFailed(db, proposal.id, 'APPROVED', 'FAILED', 'EXECUTION_FAILED', now);
      throw error;
    }
    const code = errorCodeOf(error);
    await markFailed(db, proposal.id, 'APPROVED', 'FAILED', code, now);
    return { status: 'FAILED', errorCode: code };
  }
  await db.mcpOperationProposal.updateMany({
    where: { id: proposal.id, status: 'APPROVED' },
    data: { status: 'EXECUTED', executedAt: now, resultRef: proposal.targetId },
  });
  await writeAudit(db, {
    actorId: userId,
    eventId: proposal.eventId,
    action: 'mcp.proposal.execute',
    targetType: 'Entry',
    targetId: proposal.targetId,
    details: { proposalId: proposal.id, kind: proposal.kind },
  });
  return { status: 'EXECUTED', resultRef: proposal.targetId };
}

export async function approveProposal(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  proposalId: string,
  now = new Date(),
): Promise<ProposalDecision> {
  const userId = requireInteractiveUser(auth);
  const proposal = await getProposalForUser(db, userId, proposalId, now);
  if (proposal.status === 'EXPIRED') return { status: 'EXPIRED', errorCode: 'EXPIRED' };
  if (proposal.status !== 'PENDING') {
    throw new ConflictError('The request was already decided.', 'ALREADY_DECIDED');
  }
  // A revoked connection cannot have operations executed on its behalf.
  if (proposal.grantId) {
    const grant = await db.connectorGrant.findUnique({
      where: { id: proposal.grantId },
      select: { revokedAt: true },
    });
    if (!grant || grant.revokedAt) {
      await markFailed(db, proposal.id, 'PENDING', 'INVALIDATED', 'GRANT_REVOKED', now);
      return { status: 'INVALIDATED', errorCode: 'GRANT_REVOKED' };
    }
  }
  if (await connectorBlocked(db, proposal, userId)) {
    await markFailed(db, proposal.id, 'PENDING', 'INVALIDATED', 'CONNECTOR_UNAVAILABLE', now);
    return { status: 'INVALIDATED', errorCode: 'CONNECTOR_UNAVAILABLE' };
  }
  switch (proposal.kind) {
    case 'ENTRY_ORDER_SUBMIT':
      return executeEntrySubmit(db, proposal, userId, now);
    case 'ENTRY_ORDER_CANCEL':
      return executeEntryCancel(db, proposal, userId, now);
    default:
      logger.warn('Unsupported proposal kind for approval', { context: { kind: proposal.kind } });
      throw new ValidationError('This request cannot be approved here.');
  }
}

export async function rejectProposal(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  proposalId: string,
  now = new Date(),
): Promise<ProposalDecision> {
  const userId = requireInteractiveUser(auth);
  await getProposalForUser(db, userId, proposalId, now);
  const result = await db.mcpOperationProposal.updateMany({
    where: { id: proposalId, userId, status: 'PENDING' },
    data: { status: 'REJECTED', decidedAt: now },
  });
  if (result.count !== 1)
    throw new ConflictError('The request was already decided.', 'ALREADY_DECIDED');
  await writeAudit(db, {
    actorId: userId,
    action: 'mcp.proposal.reject',
    targetType: 'McpOperationProposal',
    targetId: proposalId,
  });
  return { status: 'REJECTED', errorCode: null };
}

/** View for the approval page; contains only what the user entered and the price. */
export async function proposalView(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  proposalId: string,
  now = new Date(),
) {
  const userId = requireInteractiveUser(auth);
  const proposal = await getProposalForUser(db, userId, proposalId, now);
  const [event, client] = await Promise.all([
    db.event.findUnique({
      where: { id: proposal.eventId },
      select: { id: true, name: true, date: true, timezone: true, location: true },
    }),
    proposal.clientRowId
      ? db.connectorClient.findUnique({
          where: { id: proposal.clientRowId },
          select: { name: true, clientUri: true },
        })
      : null,
  ]);
  let quote: DraftQuote | null = null;
  let cancellation: {
    entryId: string;
    total: number | null;
    currency: string | null;
    paid: boolean | null;
  } | null = null;
  if (proposal.kind === 'ENTRY_ORDER_SUBMIT') {
    const order = createEntryOrderInputSchema.parse(proposal.payload);
    quote = await quoteDraft(
      db,
      {
        id: proposal.id,
        userId,
        eventId: proposal.eventId,
        version: 0,
        expiresAt: proposal.expiresAt,
        content: {
          contact: {
            email: order.contactEmail,
            firstname: order.contactFirstname,
            lastname: order.contactLastname,
          },
          items: order.items,
          paymentMethod: order.paymentMethod,
          promoCode: order.promoCode ?? null,
          payerDetails: order.payerDetails ?? null,
        },
      },
      now,
    );
    const changed =
      quote.valid &&
      canonicalJson(priceFingerprint(quote)) !== canonicalJson(proposal.priceSnapshot);
    if (changed)
      quote = {
        ...quote,
        valid: false,
        problems: [
          {
            code: 'PRICE_CHANGED',
            message: 'The price changed since the assistant prepared this request.',
          },
        ],
      };
    return { proposal, event, client, order, quote, cancellation };
  }
  // Show the order as it is now, so a payment made meanwhile is visible.
  const entry = await currentEntry(db, proposal.targetId, userId);
  const snapshot = (proposal.priceSnapshot ?? {}) as {
    total?: number;
    currency?: string;
    paid?: boolean;
  };
  cancellation = {
    entryId: proposal.targetId,
    total: entry?.totalAmount.toNumber() ?? snapshot.total ?? null,
    currency: entry?.currency ?? snapshot.currency ?? null,
    paid: entry?.paid ?? snapshot.paid ?? null,
  };
  return { proposal, event, client, order: null, quote, cancellation };
}
