import type { AppPrismaClient } from '../../db/prisma-client.js';
import { enqueueUserNotification } from '../notifications/notifications.write.js';
import { NotFoundError } from '../../exceptions/index.js';
import { Prisma } from '../../generated/prisma/client.js';

/** Receipt, paid-flag and price writers acquire the same lock before reading. */
export async function entryPaymentTransaction<T>(
  prisma: AppPrismaClient,
  eventId: string,
  entryId: string,
  operation: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          const rows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM Entry WHERE id = ${entryId} AND eventId = ${eventId} FOR UPDATE
        `;
          if (!rows.length) throw new NotFoundError('Entry order not found for this event.');
          return operation(tx);
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
      );
    } catch (cause) {
      if (
        !(cause instanceof Prisma.PrismaClientKnownRequestError) ||
        !(
          cause.code === 'P2034' ||
          (cause.code === 'P2010' && /deadlock|lock wait timeout/i.test(cause.message))
        ) ||
        attempt >= 2
      )
        throw cause;
      await new Promise((resolve) => setTimeout(resolve, 20 * (attempt + 1)));
    }
  }
}

/** Call only after acquiring the entry lock. Empty ledgers preserve manual status. */
export async function reconcileEntryPaymentState(
  tx: Prisma.TransactionClient,
  eventId: string,
  entryId: string,
  operatorId: number | null,
) {
  const totals = await tx.entryPayment.aggregate({
    where: { eventId, entryId },
    _sum: { amount: true },
  });
  if (totals._sum.amount === null) return;
  const entry = await tx.entry.findUniqueOrThrow({ where: { id: entryId } });
  const paid = totals._sum.amount.greaterThanOrEqualTo(entry.totalAmount);
  if (entry.paid === paid) return;
  await tx.entry.update({
    where: { id: entryId },
    data: {
      paid,
      statusHistory: { create: { status: null, paymentState: paid, changedById: operatorId } },
    },
  });
}

/** Caller holds the entry lock; receipt and derived payment state commit together. */
export async function createEntryPaymentInTransaction(
  tx: Prisma.TransactionClient,
  data: Prisma.EntryPaymentUncheckedCreateInput,
) {
  const payment = await tx.entryPayment.create({ data });
  await enqueueUserNotification(tx, payment.eventId, {
    kind: 'ENTRY_PAYMENT_RECEIVED',
    entryId: payment.entryId,
    paymentId: payment.id,
    amount: payment.amount,
    currency: payment.currency,
    method: payment.method,
  });
  await reconcileEntryPaymentState(tx, data.eventId, data.entryId, data.operatorId);
  return payment;
}

export interface EntryRefund {
  eventId: string;
  entryId: string;
  clientPaymentId: string;
  kind: 'REFUND' | 'CORRECTION';
  method: 'CASH' | 'QR';
  /** Returned amount, positive. */
  amount: Prisma.Decimal;
  reason: string;
  paidAt: Date;
  deviceId: string;
  operatorId: number;
  cashdeskClientId: string | null;
}

const PRICE_REASON_MAX = 191;

/**
 * Writes a negative receipt (ADR 0026). Caller holds the entry lock and has
 * checked the currency. `REFUND` also lowers the order price, except for the
 * part that only returns an overpayment, so nothing stays due. Returns null
 * without writing when the entry has received less than the amount.
 */
export async function refundEntryPaymentInTransaction(
  tx: Prisma.TransactionClient,
  refund: EntryRefund,
) {
  const { eventId, entryId, amount } = refund;
  const entry = await tx.entry.findUniqueOrThrow({
    where: { id: entryId },
    select: {
      currency: true,
      totalAmount: true,
      priceAdjustment: true,
      priceAdjustmentReason: true,
    },
  });
  const totals = await tx.entryPayment.aggregate({
    where: { eventId, entryId, currency: entry.currency },
    _sum: { amount: true },
  });
  const received = totals._sum.amount ?? new Prisma.Decimal(0);
  if (amount.greaterThan(received)) return null;

  const receipt = await tx.entryPayment.create({
    data: {
      eventId,
      entryId,
      clientPaymentId: refund.clientPaymentId,
      method: refund.method,
      amount: amount.negated(),
      currency: entry.currency,
      paidAt: refund.paidAt,
      deviceId: refund.deviceId,
      operatorId: refund.operatorId,
      cashdeskClientId: refund.cashdeskClientId,
    },
  });
  const overpaid = Prisma.Decimal.max(0, received.minus(entry.totalAmount));
  const reduction = Prisma.Decimal.max(0, amount.minus(overpaid));
  if (refund.kind === 'REFUND' && reduction.greaterThan(0)) {
    const reason = entry.priceAdjustmentReason
      ? `${refund.reason}; ${entry.priceAdjustmentReason}`
      : refund.reason;
    await tx.entry.update({
      where: { id: entryId },
      data: {
        totalAmount: entry.totalAmount.minus(reduction),
        priceAdjustment: (entry.priceAdjustment ?? new Prisma.Decimal(0)).minus(reduction),
        priceAdjustmentReason: reason.slice(0, PRICE_REASON_MAX),
        priceAdjustedById: refund.operatorId,
      },
    });
  }
  await reconcileEntryPaymentState(tx, eventId, entryId, refund.operatorId);
  return receipt;
}
