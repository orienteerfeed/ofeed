import { readoutWritesResults, type CommandEnvelope, type RejectionCode } from '@repo/event-core';
import {
  OPERATION_PAYLOAD_SCHEMAS,
  type CardAssignPayload,
  type CashdeskSessionClosePayload,
  type CashdeskSessionOpenPayload,
  type PaymentCompensatePayload,
  type PaymentRecordPayload,
  type ReadoutAssignPayload,
  type ReadoutVoidPayload,
  type ResultDecisionRecordPayload,
  type SupportedOperationCommandType,
  type TimingReadoutRecordPayload,
} from '@repo/shared';
import { Prisma } from '../../generated/prisma/client.js';
import { createCompetitorProtocolEntries } from '../competitor/competitor-change.service.js';
import {
  createEntryPaymentInTransaction,
  refundEntryPaymentInTransaction,
} from '../entry/entry-payment-write.js';
import {
  EFFECTIVE_READOUT_STATUSES,
  findEffectiveReadout,
  hasNewerEffectiveReadout,
  projectReadoutResult,
  reprojectLatestReadout,
  restoreAfterVoid,
  type ReadoutProjection,
} from './readout-result.js';

type Tx = Prisma.TransactionClient;

export type HandlerResult =
  | { kind: 'applied'; touchedCompetitorIds?: number[] }
  | { kind: 'conflict'; reason: string }
  | { kind: 'rejected'; code: RejectionCode; reason: string };

export interface HandlerContext {
  tx: Tx;
  envelope: CommandEnvelope;
  /** Authenticated actor; equals `envelope.actorId`. */
  actorId: number;
  /** The actor holds only the `limitedPermission` of the command. */
  limited: boolean;
}

type Handler<P> = (context: HandlerContext, payload: P) => Promise<HandlerResult>;

const notFound = (reason: string): HandlerResult => ({
  kind: 'rejected',
  code: 'NOT_FOUND',
  reason,
});

async function findEventCompetitor(tx: Tx, eventId: string, competitorId: number) {
  return tx.competitor.findFirst({
    where: { id: competitorId, class: { eventId } },
    select: { id: true, card: true, teamId: true },
  });
}

/** The result before the readout, stored on it so voiding can restore it. */
function resultBefore(projection: ReadoutProjection | null) {
  return projection?.written && projection.before
    ? (projection.before as unknown as Prisma.InputJsonValue)
    : undefined;
}

/** Timing software reads the cards itself; OFeed takes no readouts then (ADR 0022). */
async function refuseExternalTiming(tx: Tx, eventId: string): Promise<HandlerResult | null> {
  const { dataSource } = await tx.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { dataSource: true },
  });
  if (readoutWritesResults(dataSource ?? null)) return null;
  return {
    kind: 'rejected',
    code: 'NOT_SUPPORTED',
    reason: 'The event takes its results from timing software; OFeed does not read cards for it.',
  };
}

function siCardNumber(transponderId: string): number | null {
  if (!transponderId.startsWith('si:')) return null;
  const value = Number(transponderId.slice(3));
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

const recordReadout: Handler<TimingReadoutRecordPayload> = async (
  { tx, envelope, actorId },
  payload,
) => {
  const { eventId } = envelope;
  const refusal = await refuseExternalTiming(tx, eventId);
  if (refusal) return refusal;
  // APPEND_DEDUPLICATE: evidence is always kept; a second readout of the same
  // card content is marked DUPLICATE and inherits the original assignment.
  const original = await tx.cardReadout.findFirst({
    where: {
      eventId,
      transponderId: payload.transponderId,
      contentHash: payload.contentHash,
      // A voided readout does not make a re-read of the same card a duplicate.
      status: { notIn: ['DUPLICATE', 'VOIDED'] },
    },
    select: { competitorId: true },
    orderBy: { createdAt: 'asc' },
  });
  let status: 'ASSIGNED' | 'UNKNOWN_CARD' | 'AMBIGUOUS' | 'DUPLICATE';
  let competitorId: number | null = null;
  const touched: number[] = [];
  if (original) {
    status = 'DUPLICATE';
    competitorId = original.competitorId;
  } else {
    const cardNumber = siCardNumber(payload.transponderId);
    const candidates =
      cardNumber === null
        ? []
        : await tx.competitor.findMany({
            where: { card: cardNumber, class: { eventId } },
            select: { id: true },
            take: 2,
          });
    if (candidates.length === 1 && candidates[0]) {
      status = 'ASSIGNED';
      competitorId = candidates[0].id;
      touched.push(competitorId);
    } else {
      status = candidates.length === 0 ? 'UNKNOWN_CARD' : 'AMBIGUOUS';
    }
  }
  // A new card content of a known competitor sets the result (spec readout-result).
  // A readout that is older than one already effective is kept as evidence only.
  const readAt = new Date(payload.readAtMs);
  const superseded =
    status === 'ASSIGNED' &&
    competitorId !== null &&
    (await hasNewerEffectiveReadout(tx, eventId, competitorId, readAt));
  const projection =
    status === 'ASSIGNED' && competitorId !== null && !superseded
      ? await projectReadoutResult(tx, {
          eventId,
          competitorId,
          evidence: payload.evidence as Prisma.JsonValue,
          actorId,
        })
      : null;
  await tx.cardReadout.create({
    data: {
      eventId,
      commandId: envelope.commandId,
      transponderId: payload.transponderId,
      deviceId: envelope.deviceId,
      readAt,
      evidence: payload.evidence as Prisma.InputJsonValue,
      contentHash: payload.contentHash,
      competitorId,
      status,
      resultBefore: resultBefore(projection),
    },
  });
  return { kind: 'applied', touchedCompetitorIds: touched };
};

const assignReadout: Handler<ReadoutAssignPayload> = async ({ tx, envelope, actorId }, payload) => {
  const refusal = await refuseExternalTiming(tx, envelope.eventId);
  if (refusal) return refusal;
  const readout = await tx.cardReadout.findFirst({
    where: { eventId: envelope.eventId, commandId: payload.readoutCommandId },
    select: {
      id: true,
      evidence: true,
      status: true,
      competitorId: true,
      resultBefore: true,
      readAt: true,
    },
  });
  if (!readout) return notFound('Readout not found in this event.');
  if (readout.status === 'VOIDED') {
    return { kind: 'conflict', reason: 'The readout was removed.' };
  }
  if (!(await findEventCompetitor(tx, envelope.eventId, payload.competitorId))) {
    return notFound('Competitor not found in this event.');
  }
  const { eventId } = envelope;
  const former =
    readout.competitorId !== null && readout.competitorId !== payload.competitorId
      ? readout.competitorId
      : null;
  const touched = [payload.competitorId];

  // Moving a readout between competitors first gives the former competitor the
  // result it had without this readout (the previous readout, or the snapshot
  // taken before the first one); this runs while the readout still belongs to
  // that competitor so its snapshot is found.
  if (former !== null) {
    const effective = await findEffectiveReadout(tx, eventId, former);
    if (effective?.id === readout.id) {
      const outcome = await restoreAfterVoid(tx, {
        eventId,
        competitorId: former,
        actorId,
        excludeReadoutId: readout.id,
      });
      if (outcome !== 'UNCHANGED') touched.push(former);
    } else if (readout.resultBefore !== null) {
      // Not the effective readout, but it holds the state before the first
      // readout: hand that snapshot to the earliest readout that stays.
      const heir = await tx.cardReadout.findFirst({
        where: {
          eventId,
          competitorId: former,
          id: { not: readout.id },
          status: { in: [...EFFECTIVE_READOUT_STATUSES] },
        },
        orderBy: [{ readAt: 'asc' }, { createdAt: 'asc' }],
        select: { id: true },
      });
      if (heir) {
        await tx.cardReadout.update({
          where: { id: heir.id },
          data: { resultBefore: readout.resultBefore as Prisma.InputJsonValue },
        });
      }
    }
  }

  // A readout that is older than the competitor's effective one is kept as
  // evidence and does not replace the newer result.
  const superseded = await hasNewerEffectiveReadout(
    tx,
    eventId,
    payload.competitorId,
    readout.readAt,
    readout.id,
  );
  const projection = superseded
    ? null
    : await projectReadoutResult(tx, {
        eventId,
        competitorId: payload.competitorId,
        evidence: readout.evidence,
        actorId,
      });
  // Re-assigning to the same competitor keeps the result before the first assignment.
  const sameCompetitor =
    readout.competitorId === payload.competitorId && readout.resultBefore !== null;
  await tx.cardReadout.update({
    where: { id: readout.id },
    data: {
      competitorId: payload.competitorId,
      status: 'ASSIGNED',
      assignedById: actorId,
      ...(sameCompetitor ? {} : { resultBefore: resultBefore(projection) }),
    },
  });
  return { kind: 'applied', touchedCompetitorIds: touched };
};

/**
 * Removes a readout (wrong card, test read). The evidence stays as VOIDED
 * (ADR 0024); when it set the competitor's result, the previous readout or
 * the result before the first readout returns.
 */
const voidReadout: Handler<ReadoutVoidPayload> = async ({ tx, envelope, actorId }, payload) => {
  const { eventId } = envelope;
  const readout = await tx.cardReadout.findFirst({
    where: { eventId, commandId: payload.readoutCommandId },
    select: { id: true, status: true, competitorId: true },
  });
  if (!readout) return notFound('Readout not found in this event.');
  if (readout.status === 'VOIDED') return { kind: 'applied' };
  const { competitorId } = readout;
  const effective =
    competitorId === null ? null : await findEffectiveReadout(tx, eventId, competitorId);
  await tx.cardReadout.update({
    where: { id: readout.id },
    data: {
      status: 'VOIDED',
      voidedAt: new Date(),
      voidedById: actorId,
      voidReason: payload.reason,
    },
  });
  if (competitorId === null || effective?.id !== readout.id) return { kind: 'applied' };
  const outcome = await restoreAfterVoid(tx, { eventId, competitorId, actorId });
  return {
    kind: 'applied',
    touchedCompetitorIds: outcome === 'UNCHANGED' ? [] : [competitorId],
  };
};

const recordDecision: Handler<ResultDecisionRecordPayload> = async (
  { tx, envelope, actorId },
  payload,
) => {
  if (!(await findEventCompetitor(tx, envelope.eventId, payload.competitorId))) {
    return notFound('Competitor not found in this event.');
  }
  const { competitorId, kind, reason, decidedAtMs, ...details } = payload;
  await tx.resultDecision.create({
    data: {
      eventId: envelope.eventId,
      commandId: envelope.commandId,
      competitorId,
      kind,
      payload: details as Prisma.InputJsonValue,
      reason,
      decidedById: actorId,
      decidedAt: new Date(decidedAtMs),
    },
  });
  // The decision changes the result of the competitor's latest readout.
  await reprojectLatestReadout(tx, { eventId: envelope.eventId, competitorId, actorId });
  return { kind: 'applied', touchedCompetitorIds: [competitorId] };
};

const assignCard: Handler<CardAssignPayload> = async ({ tx, envelope, actorId }, payload) => {
  const cardNumber = siCardNumber(payload.transponderId);
  if (cardNumber === null) {
    return { kind: 'rejected', code: 'INVALID_PAYLOAD', reason: 'Only SI cards are supported.' };
  }
  const competitor = await findEventCompetitor(tx, envelope.eventId, payload.competitorId);
  if (!competitor) return notFound('Competitor not found in this event.');
  if (competitor.card === cardNumber) return { kind: 'applied' };
  // EXCLUSIVE_ASSIGNMENT: one card per competitor in the event; relay team
  // members may share a card across legs.
  const holder = await tx.competitor.findFirst({
    where: {
      card: cardNumber,
      class: { eventId: envelope.eventId },
      id: { not: competitor.id },
      ...(competitor.teamId === null ? {} : { NOT: { teamId: competitor.teamId } }),
    },
    select: { id: true },
  });
  if (holder) {
    return {
      kind: 'conflict',
      reason: `Card ${cardNumber} is assigned to competitor ${holder.id}.`,
    };
  }
  const previousCard = competitor.card;
  await tx.competitor.update({ where: { id: competitor.id }, data: { card: cardNumber } });
  await createCompetitorProtocolEntries(tx, {
    eventId: envelope.eventId,
    competitorId: competitor.id,
    origin: payload.origin,
    authorId: actorId,
    changes: [
      {
        type: 'si_card_change',
        previousValue: previousCard === null ? null : String(previousCard),
        newValue: String(cardNumber),
      },
    ],
  });
  return { kind: 'applied', touchedCompetitorIds: [competitor.id] };
};

const releaseCard: Handler<CardAssignPayload> = async ({ tx, envelope, actorId }, payload) => {
  const cardNumber = siCardNumber(payload.transponderId);
  const competitor = await findEventCompetitor(tx, envelope.eventId, payload.competitorId);
  if (!competitor) return notFound('Competitor not found in this event.');
  if (cardNumber === null || competitor.card !== cardNumber) {
    return { kind: 'conflict', reason: 'The card is not assigned to this competitor.' };
  }
  await tx.competitor.update({ where: { id: competitor.id }, data: { card: null } });
  await createCompetitorProtocolEntries(tx, {
    eventId: envelope.eventId,
    competitorId: competitor.id,
    origin: payload.origin,
    authorId: actorId,
    changes: [{ type: 'si_card_change', previousValue: String(cardNumber), newValue: '' }],
  });
  return { kind: 'applied', touchedCompetitorIds: [competitor.id] };
};

const openCashdesk: Handler<CashdeskSessionOpenPayload> = async (
  { tx, envelope, actorId },
  payload,
) => {
  const existing = await tx.cashdeskSession.findUnique({
    where: { eventId_clientId: { eventId: envelope.eventId, clientId: payload.sessionClientId } },
    select: { id: true },
  });
  if (existing) return { kind: 'conflict', reason: 'The cashdesk session already exists.' };
  await tx.cashdeskSession.create({
    data: {
      eventId: envelope.eventId,
      clientId: payload.sessionClientId,
      deviceId: envelope.deviceId,
      operatorId: actorId,
      currency: payload.currency,
      openingMinor: payload.openingMinor,
      openedAt: new Date(envelope.createdAt),
    },
  });
  return { kind: 'applied' };
};

/**
 * Payments and refunds of a session that arrived but were refused for good.
 * The device counted them, so without this the session could never close.
 */
async function countRefusedPayments(
  tx: Tx,
  eventId: string,
  deviceId: string,
  sessionClientId: string,
): Promise<number> {
  const commands = await tx.operationCommand.findMany({
    where: {
      eventId,
      deviceId,
      aggregateType: 'payment',
      status: { in: ['CONFLICT', 'REJECTED'] },
    },
    select: { envelope: true },
  });
  return commands.filter((command) => {
    const envelope = command.envelope as { payload?: { cashdeskSessionClientId?: unknown } } | null;
    return envelope?.payload?.cashdeskSessionClientId === sessionClientId;
  }).length;
}

const closeCashdesk: Handler<CashdeskSessionClosePayload> = async ({ tx, envelope }, payload) => {
  const session = await tx.cashdeskSession.findUnique({
    where: { eventId_clientId: { eventId: envelope.eventId, clientId: payload.sessionClientId } },
    select: { id: true, closedAt: true, openingMinor: true, deviceId: true },
  });
  if (!session) return notFound('Cashdesk session not found.');
  if (session.closedAt) return { kind: 'conflict', reason: 'The cashdesk session is closed.' };
  const receipts = await tx.entryPayment.findMany({
    where: { eventId: envelope.eventId, cashdeskClientId: payload.sessionClientId },
    select: { method: true, amount: true },
  });
  const refused =
    receipts.length < payload.paymentCount
      ? await countRefusedPayments(tx, envelope.eventId, session.deviceId, payload.sessionClientId)
      : 0;
  if (receipts.length + refused < payload.paymentCount) {
    // Receipts of this session are still on their way; the device retries the close.
    return {
      kind: 'rejected',
      code: 'DEPENDENCY_MISSING',
      reason: `Waiting for ${
        payload.paymentCount - receipts.length - refused
      } receipt(s) of this session.`,
    };
  }
  const cashMinor = receipts
    .filter((receipt) => receipt.method === 'CASH')
    .reduce((sum, receipt) => sum + toMinor(receipt.amount), 0);
  await tx.cashdeskSession.update({
    where: { id: session.id },
    data: {
      closingMinor: payload.closingMinor,
      expectedMinor: session.openingMinor + cashMinor,
      closedAt: new Date(envelope.createdAt),
      closingNote: payload.note,
    },
  });
  return { kind: 'applied' };
};

/** Decimal(10,2) amount to integer minor units without floating-point rounding. */
function toMinor(amount: Prisma.Decimal): number {
  return amount.mul(100).toDecimalPlaces(0).toNumber();
}

function fromMinor(amountMinor: number): Prisma.Decimal {
  return new Prisma.Decimal(amountMinor).div(100).toDecimalPlaces(2);
}

/** Session and currency checks shared by receipts and refunds; null when the money may move. */
async function checkPaymentTarget(
  { tx, envelope }: HandlerContext,
  payload: { entryId: string; currency: string; cashdeskSessionClientId: string | null },
): Promise<HandlerResult | null> {
  const { eventId } = envelope;
  if (payload.cashdeskSessionClientId !== null) {
    const session = await tx.cashdeskSession.findUnique({
      where: { eventId_clientId: { eventId, clientId: payload.cashdeskSessionClientId } },
      select: { closedAt: true, currency: true, deviceId: true },
    });
    if (!session) return notFound('Cashdesk session not found.');
    if (session.closedAt) return { kind: 'conflict', reason: 'The cashdesk session is closed.' };
    if (session.deviceId !== envelope.deviceId) {
      return { kind: 'conflict', reason: 'The cashdesk session belongs to another device.' };
    }
    if (session.currency !== payload.currency) {
      return {
        kind: 'rejected',
        code: 'INVALID_PAYLOAD',
        reason: 'Payment currency must match the cashdesk currency.',
      };
    }
  }
  // Same entry lock as the REST receipt endpoint, so both paths serialize.
  const rows = await tx.$queryRaw<Array<{ currency: string }>>`
    SELECT currency FROM Entry WHERE id = ${payload.entryId} AND eventId = ${eventId} FOR UPDATE
  `;
  const entry = rows[0];
  if (!entry) return notFound('Entry not found in this event.');
  if (entry.currency !== payload.currency) {
    return {
      kind: 'rejected',
      code: 'INVALID_PAYLOAD',
      reason: 'Payment currency must match the entry currency.',
    };
  }
  return null;
}

const recordPayment: Handler<PaymentRecordPayload> = async (context, payload) => {
  const { tx, envelope, actorId } = context;
  const refusal = await checkPaymentTarget(context, payload);
  if (refusal) return refusal;
  await createEntryPaymentInTransaction(tx, {
    eventId: envelope.eventId,
    entryId: payload.entryId,
    clientPaymentId: envelope.commandId,
    method: payload.method,
    amount: fromMinor(payload.amountMinor),
    currency: payload.currency,
    paidAt: new Date(payload.paidAtMs),
    deviceId: envelope.deviceId,
    operatorId: actorId,
    cashdeskClientId: payload.cashdeskSessionClientId,
  });
  return { kind: 'applied' };
};

/**
 * Cash desk operators return at most the event limit per entry, counting every
 * earlier refund of the entry, so the limit cannot be split. Needs the entry lock.
 */
async function checkRefundLimit(
  tx: Tx,
  eventId: string,
  payload: PaymentCompensatePayload,
): Promise<HandlerResult | null> {
  const event = await tx.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { cashdeskRefundLimit: true, currency: { select: { iso4217Alpha3: true } } },
  });
  const limit = event.cashdeskRefundLimit;
  if (limit === null || event.currency.iso4217Alpha3 !== payload.currency) {
    return {
      kind: 'rejected',
      code: 'FORBIDDEN',
      reason: 'The cashdesk may not return money for this entry.',
    };
  }
  const returned = await tx.entryPayment.aggregate({
    where: { eventId, entryId: payload.entryId, amount: { lt: 0 } },
    _sum: { amount: true },
  });
  const total = fromMinor(payload.amountMinor).minus(returned._sum.amount ?? 0);
  if (total.lessThanOrEqualTo(limit)) return null;
  return {
    kind: 'rejected',
    code: 'FORBIDDEN',
    reason: 'The refunds of this entry would exceed the cashdesk limit.',
  };
}

/** Returns money as a negative receipt (ADR 0026). */
const compensatePayment: Handler<PaymentCompensatePayload> = async (context, payload) => {
  const { tx, envelope, actorId, limited } = context;
  const refusal =
    (await checkPaymentTarget(context, payload)) ??
    (limited ? await checkRefundLimit(tx, envelope.eventId, payload) : null);
  if (refusal) return refusal;
  const receipt = await refundEntryPaymentInTransaction(tx, {
    eventId: envelope.eventId,
    entryId: payload.entryId,
    clientPaymentId: envelope.commandId,
    kind: payload.kind,
    method: payload.method,
    amount: fromMinor(payload.amountMinor),
    reason: payload.reason,
    paidAt: new Date(payload.paidAtMs),
    deviceId: envelope.deviceId,
    operatorId: actorId,
    cashdeskClientId: payload.cashdeskSessionClientId,
  });
  if (!receipt) {
    return { kind: 'conflict', reason: 'The entry has received less than the returned amount.' };
  }
  return { kind: 'applied' };
};

interface Registration<P> {
  handler: Handler<P>;
  /** The aggregate id a payload must use, so ordering and locking are per real entity. */
  aggregateId: (payload: P) => string;
}

function register<P>(handler: Handler<P>, aggregateId: (payload: P) => string): Registration<P> {
  return { handler, aggregateId };
}

const HANDLERS: { [K in SupportedOperationCommandType]: Registration<never> } = {
  'timing.readout.record': register(recordReadout, (p) => p.transponderId),
  'readout.assign': register(assignReadout, (p) => p.readoutCommandId),
  'readout.void': register(voidReadout, (p) => p.readoutCommandId),
  'result.decision.record': register(recordDecision, (p) => String(p.competitorId)),
  'card.assign': register(assignCard, (p) => p.transponderId),
  'card.release': register(releaseCard, (p) => p.transponderId),
  'cashdesk.session.open': register(openCashdesk, (p) => p.sessionClientId),
  'cashdesk.session.close': register(closeCashdesk, (p) => p.sessionClientId),
  'payment.record': register(recordPayment, (p) => p.entryId),
  'payment.compensate': register(compensatePayment, (p) => p.entryId),
} as const;

export type PreparedCommand =
  | {
      ok: true;
      aggregateId: string;
      run: (context: HandlerContext) => Promise<HandlerResult>;
    }
  | { ok: false; code: RejectionCode; reason: string };

/** Validates the payload of a supported command type and binds its handler. */
export function prepareCommand(envelope: CommandEnvelope): PreparedCommand {
  const type = envelope.commandType as SupportedOperationCommandType;
  const schema = OPERATION_PAYLOAD_SCHEMAS[type];
  const registration = HANDLERS[type] as Registration<unknown> | undefined;
  if (!schema || !registration) {
    return {
      ok: false,
      code: 'NOT_SUPPORTED',
      reason: `${envelope.commandType} is not processed by this server version yet.`,
    };
  }
  const parsed = schema.safeParse(envelope.payload);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join('.') || 'payload'}: ${issue.message}`)
      .join('; ');
    return { ok: false, code: 'INVALID_PAYLOAD', reason: detail.slice(0, 500) };
  }
  const payload: unknown = parsed.data;
  return {
    ok: true,
    aggregateId: registration.aggregateId(payload),
    run: (context) => registration.handler(context, payload),
  };
}
