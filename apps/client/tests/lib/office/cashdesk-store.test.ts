import { describe, expect, it } from 'vitest';

import {
  cashdeskStorageKey,
  clearCashdesk,
  expectedCashMinor,
  loadCashdesk,
  saveCashdesk,
  type CashdeskSessionRecord,
} from '@/lib/office/cashdesk-store';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

const record: CashdeskSessionRecord = {
  version: 1,
  sessionClientId: '11111111-1111-4111-8111-111111111111',
  openCommandId: 'cmd-open',
  currency: 'CZK',
  openingMinor: 50_000,
  openedAtMs: 1_765_000_000_000,
  payments: [
    {
      commandId: 'p1',
      entryId: 'en1',
      paymentReference: '4711',
      method: 'CASH',
      amountMinor: 35_000,
      paidAtMs: 1_765_000_100_000,
    },
    {
      commandId: 'p2',
      entryId: 'en2',
      paymentReference: '4712',
      method: 'QR',
      amountMinor: 20_000,
      paidAtMs: 1_765_000_200_000,
    },
  ],
};

describe('cashdesk store', () => {
  it('round-trips a session per event', () => {
    const storage = memoryStorage();
    saveCashdesk(storage, 'e1', record);
    expect(storage.data.has(cashdeskStorageKey('e1'))).toBe(true);
    expect(loadCashdesk(storage, 'e1')).toEqual(record);
    expect(loadCashdesk(storage, 'e2')).toBeNull();
    clearCashdesk(storage, 'e1');
    expect(loadCashdesk(storage, 'e1')).toBeNull();
  });

  it('ignores corrupt or foreign data instead of throwing', () => {
    const storage = memoryStorage();
    storage.setItem(cashdeskStorageKey('e1'), '{not json');
    expect(loadCashdesk(storage, 'e1')).toBeNull();
    storage.setItem(
      cashdeskStorageKey('e1'),
      JSON.stringify({ ...record, openingMinor: -1 })
    );
    expect(loadCashdesk(storage, 'e1')).toBeNull();
  });

  it('expects the opening balance plus cash receipts only', () => {
    expect(expectedCashMinor(record)).toBe(85_000);
  });
});
