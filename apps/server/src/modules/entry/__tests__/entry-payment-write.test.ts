import { describe, expect, it, vi } from 'vitest';

import { Prisma } from '../../../generated/prisma/client.js';
import { refundEntryPaymentInTransaction, type EntryRefund } from '../entry-payment-write.js';

const D = (value: string) => new Prisma.Decimal(value);

function setup(options: {
  total: string;
  received: string | null;
  paid?: boolean;
  adjustment?: string;
  reason?: string;
}) {
  const entry = {
    id: 'en1',
    currency: 'CZK',
    paid: options.paid ?? true,
    totalAmount: D(options.total),
    priceAdjustment: options.adjustment === undefined ? null : D(options.adjustment),
    priceAdjustmentReason: options.reason ?? null,
  };
  let received = options.received === null ? null : D(options.received);
  const tx = {
    entry: {
      findUniqueOrThrow: vi.fn(async () => ({ ...entry })),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(entry, data);
      }),
    },
    entryPayment: {
      aggregate: vi.fn(async () => ({ _sum: { amount: received } })),
      create: vi.fn(async ({ data }: { data: { amount: Prisma.Decimal } }) => {
        received = (received ?? D('0')).plus(data.amount);
        return data;
      }),
    },
    userNotification: { createMany: vi.fn() },
  };
  const refund = (overrides: Partial<EntryRefund>) =>
    refundEntryPaymentInTransaction(tx as unknown as Prisma.TransactionClient, {
      eventId: 'e1',
      entryId: 'en1',
      clientPaymentId: 'c1',
      kind: 'REFUND',
      method: 'CASH',
      amount: D('350'),
      reason: 'Did not start',
      paidAt: new Date('2026-12-16T10:00:00Z'),
      deviceId: 'web-1',
      operatorId: 7,
      cashdeskClientId: null,
      ...overrides,
    });
  return { entry, tx, refund };
}

describe('refundEntryPaymentInTransaction', () => {
  it('returns the whole fee: negative receipt, price zero, nothing due', async () => {
    const { entry, tx, refund } = setup({ total: '350', received: '350' });
    await refund({});
    expect(tx.entryPayment.create.mock.calls[0][0].data.amount.toFixed(2)).toBe('-350.00');
    expect(entry.totalAmount.toFixed(2)).toBe('0.00');
    expect(entry.priceAdjustment?.toFixed(2)).toBe('-350.00');
    expect(entry).toMatchObject({
      paid: true,
      priceAdjustmentReason: 'Did not start',
      priceAdjustedById: 7,
    });
  });

  it('returns an overpayment before it touches the price', async () => {
    const only = setup({ total: '350', received: '400' });
    await only.refund({ amount: D('50') });
    expect(only.entry.totalAmount.toFixed(2)).toBe('350.00');
    expect(only.entry.priceAdjustment).toBeNull();

    const more = setup({ total: '350', received: '400' });
    await more.refund({ amount: D('150') });
    expect(more.entry.totalAmount.toFixed(2)).toBe('250.00');
  });

  it('adds to an earlier price adjustment and keeps its reason', async () => {
    const { entry, refund } = setup({
      total: '300',
      received: '300',
      adjustment: '-50',
      reason: 'Volunteer',
    });
    await refund({ amount: D('100') });
    expect(entry.priceAdjustment?.toFixed(2)).toBe('-150.00');
    expect(entry.priceAdjustmentReason).toBe('Did not start; Volunteer');
    await refund({ amount: D('1'), reason: 'x'.repeat(191) });
    expect(entry.priceAdjustmentReason).toHaveLength(191);
  });

  it('makes the amount due again when a receipt is corrected', async () => {
    const { entry, tx, refund } = setup({ total: '350', received: '350' });
    await refund({ kind: 'CORRECTION' });
    expect(entry.totalAmount.toFixed(2)).toBe('350.00');
    expect(entry.paid).toBe(false);
    expect(tx.userNotification.createMany).not.toHaveBeenCalled();
  });

  it.each([
    ['more than received', '349.99'],
    ['an entry marked paid without receipts', null],
  ])('writes nothing for %s', async (_label, received) => {
    const { tx, refund } = setup({ total: '350', received });
    expect(await refund({})).toBeNull();
    expect(tx.entryPayment.create).not.toHaveBeenCalled();
    expect(tx.entry.update).not.toHaveBeenCalled();
  });
});
