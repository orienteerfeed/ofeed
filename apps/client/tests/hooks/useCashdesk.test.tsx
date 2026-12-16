import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CashdeskError, useCashdesk } from '@/hooks/useCashdesk';
import { cashdeskStorageKey, loadCashdesk } from '@/lib/office/cashdesk-store';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

function setup(storage = memoryStorage(), actorId: number | null = 7) {
  let n = 0;
  const enqueue = vi.fn(async () => ({ commandId: `cmd-${++n}` }));
  const hook = renderHook(() =>
    useCashdesk({
      eventId: 'e1',
      actorId,
      sync: { enqueue: enqueue as never },
      storage,
      now: () => 1_765_000_000_000,
      createId: () => SESSION_ID,
    })
  );
  return { hook, enqueue, storage };
}

beforeEach(() => vi.clearAllMocks());

describe('useCashdesk', () => {
  it('opens, collects and closes through journaled commands', async () => {
    const { hook, enqueue, storage } = setup();

    await act(() => hook.result.current.open('CZK', 50_000));
    expect(enqueue).toHaveBeenLastCalledWith({
      organizationId: null,
      actorId: 7,
      commandType: 'cashdesk.session.open',
      aggregateId: SESSION_ID,
      payload: {
        sessionClientId: SESSION_ID,
        currency: 'CZK',
        openingMinor: 50_000,
      },
    });
    expect(hook.result.current.session?.openCommandId).toBe('cmd-1');

    await act(async () => {
      await hook.result.current.collect({
        entryId: 'en1',
        paymentReference: '4711',
        method: 'CASH',
        amountMinor: 35_000,
        currency: 'CZK',
      });
    });
    expect(enqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        commandType: 'payment.record',
        aggregateId: 'en1',
        dependencies: ['cmd-1'],
        payload: {
          entryId: 'en1',
          method: 'CASH',
          amountMinor: 35_000,
          currency: 'CZK',
          paidAtMs: 1_765_000_000_000,
          cashdeskSessionClientId: SESSION_ID,
        },
      })
    );
    expect(hook.result.current.expectedMinor).toBe(85_000);
    // Survives a reload: the receipt is in storage after the journal write.
    expect(loadCashdesk(storage, 'e1')?.payments).toHaveLength(1);

    await act(() => hook.result.current.close(84_000, '  short 10  '));
    expect(enqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        commandType: 'cashdesk.session.close',
        aggregateId: SESSION_ID,
        dependencies: ['cmd-1'],
        payload: {
          sessionClientId: SESSION_ID,
          closingMinor: 84_000,
          note: 'short 10',
          paymentCount: 1,
        },
      })
    );
    expect(hook.result.current.session).toBeNull();
    expect(storage.getItem(cashdeskStorageKey('e1'))).toBeNull();
  });

  it('returns cash: the drawer holds less and the refund counts as a receipt', async () => {
    const { hook, enqueue, storage } = setup();
    const refund = {
      entryId: 'en1',
      paymentReference: '4711',
      method: 'CASH' as const,
      amountMinor: 20_000,
      currency: 'CZK',
      kind: 'REFUND' as const,
      reason: 'Did not start',
    };
    await expect(hook.result.current.refund(refund)).rejects.toMatchObject({
      code: 'NO_OPEN_SESSION',
    });
    await act(() => hook.result.current.open('CZK', 50_000));
    await act(async () => {
      await hook.result.current.refund(refund);
    });
    expect(enqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        commandType: 'payment.compensate',
        aggregateId: 'en1',
        dependencies: ['cmd-1'],
        payload: {
          entryId: 'en1',
          kind: 'REFUND',
          reason: 'Did not start',
          method: 'CASH',
          amountMinor: 20_000,
          currency: 'CZK',
          paidAtMs: 1_765_000_000_000,
          cashdeskSessionClientId: SESSION_ID,
        },
      })
    );
    expect(hook.result.current.expectedMinor).toBe(30_000);
    expect(loadCashdesk(storage, 'e1')?.payments[0]?.amountMinor).toBe(-20_000);

    await act(() => hook.result.current.close(30_000, ''));
    expect(enqueue).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ paymentCount: 1 }),
      })
    );
  });

  it('refuses cash without a session and in another currency', async () => {
    const { hook, enqueue } = setup();
    const cash = {
      entryId: 'en1',
      paymentReference: '4711',
      method: 'CASH' as const,
      amountMinor: 100,
      currency: 'CZK',
    };
    await expect(hook.result.current.collect(cash)).rejects.toEqual(
      new CashdeskError('NO_OPEN_SESSION')
    );
    await act(() => hook.result.current.open('EUR', 0));
    await expect(hook.result.current.collect(cash)).rejects.toMatchObject({
      code: 'CURRENCY_MISMATCH',
    });
    expect(enqueue).toHaveBeenCalledTimes(1);
  });

  it('records QR payments without a session as standalone receipts', async () => {
    const { hook, enqueue, storage } = setup();
    await act(async () => {
      await hook.result.current.collect({
        entryId: 'en2',
        paymentReference: '4712',
        method: 'QR',
        amountMinor: 20_000,
        currency: 'CZK',
      });
    });
    expect(enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        dependencies: [],
        payload: expect.objectContaining({ cashdeskSessionClientId: null }),
      })
    );
    expect(loadCashdesk(storage, 'e1')).toBeNull();
  });

  it('does not store a session when the journal write fails', async () => {
    const { hook, enqueue, storage } = setup();
    enqueue.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(hook.result.current.open('CZK', 0)).rejects.toThrow(
      'quota exceeded'
    );
    expect(loadCashdesk(storage, 'e1')).toBeNull();
  });

  it('requires a signed-in actor and a single open session', async () => {
    const signedOut = setup(memoryStorage(), null);
    await expect(
      signedOut.hook.result.current.open('CZK', 0)
    ).rejects.toMatchObject({
      code: 'NOT_SIGNED_IN',
    });
    const { hook } = setup();
    await act(() => hook.result.current.open('CZK', 0));
    await expect(hook.result.current.open('CZK', 0)).rejects.toMatchObject({
      code: 'SESSION_ALREADY_OPEN',
    });
  });
});
