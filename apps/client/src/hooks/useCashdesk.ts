import { useCallback, useMemo, useState } from 'react';

import type { OfflineSync } from '@/hooks/useOfflineSync';
import {
  clearCashdesk,
  expectedCashMinor,
  loadCashdesk,
  saveCashdesk,
  type CashdeskSessionRecord,
  type KeyValueStorage,
} from '@/lib/office/cashdesk-store';

export type CashdeskErrorCode =
  | 'SESSION_ALREADY_OPEN'
  | 'NO_OPEN_SESSION'
  | 'CURRENCY_MISMATCH'
  | 'NOT_SIGNED_IN';

export class CashdeskError extends Error {
  constructor(readonly code: CashdeskErrorCode) {
    super(code);
    this.name = 'CashdeskError';
  }
}

export interface CollectPaymentInput {
  entryId: string;
  paymentReference: string;
  method: 'CASH' | 'QR';
  amountMinor: number;
  currency: string;
}

export interface RefundPaymentInput extends CollectPaymentInput {
  /** `REFUND` lowers the order price; `CORRECTION` makes the amount due again. */
  kind: 'REFUND' | 'CORRECTION';
  reason: string;
}

export interface Cashdesk {
  session: CashdeskSessionRecord | null;
  /** Opening balance plus cash recorded on this device, minor units. */
  expectedMinor: number | null;
  open: (currency: string, openingMinor: number) => Promise<void>;
  collect: (input: CollectPaymentInput) => Promise<string>;
  /** Returns money; `amountMinor` is the positive returned amount. */
  refund: (input: RefundPaymentInput) => Promise<string>;
  close: (closingMinor: number, note: string | null) => Promise<void>;
}

interface CashdeskOptions {
  eventId: string;
  actorId: number | null;
  sync: Pick<OfflineSync, 'enqueue'>;
  storage?: KeyValueStorage;
  now?: () => number;
  createId?: () => string;
}

/**
 * Race office cashdesk on top of the offline journal. Every action is a
 * journaled command (`cashdesk.session.open`, `payment.record`,
 * `payment.compensate`, `cashdesk.session.close`); the session record in storage is written only
 * after the command is durable, so a reload never loses a receipt.
 */
export function useCashdesk({
  eventId,
  actorId,
  sync,
  storage = window.localStorage,
  now = Date.now,
  createId = () => crypto.randomUUID(),
}: CashdeskOptions): Cashdesk {
  const [session, setSession] = useState<CashdeskSessionRecord | null>(() =>
    loadCashdesk(storage, eventId)
  );

  const requireActor = useCallback((): number => {
    if (actorId === null) throw new CashdeskError('NOT_SIGNED_IN');
    return actorId;
  }, [actorId]);

  const open = useCallback(
    async (currency: string, openingMinor: number) => {
      const actor = requireActor();
      if (loadCashdesk(storage, eventId))
        throw new CashdeskError('SESSION_ALREADY_OPEN');
      const sessionClientId = createId();
      const envelope = await sync.enqueue({
        organizationId: null,
        actorId: actor,
        commandType: 'cashdesk.session.open',
        aggregateId: sessionClientId,
        payload: { sessionClientId, currency, openingMinor },
      });
      const record: CashdeskSessionRecord = {
        version: 1,
        sessionClientId,
        openCommandId: envelope.commandId,
        currency,
        openingMinor,
        openedAtMs: now(),
        payments: [],
      };
      saveCashdesk(storage, eventId, record);
      setSession(record);
    },
    [createId, eventId, now, requireActor, storage, sync]
  );

  /** Journals a receipt or a refund and adds it to the open session. */
  const move = useCallback(
    async (
      input: CollectPaymentInput,
      refund: Pick<RefundPaymentInput, 'kind' | 'reason'> | null
    ): Promise<string> => {
      const actor = requireActor();
      const current = loadCashdesk(storage, eventId);
      if (input.method === 'CASH') {
        if (!current) throw new CashdeskError('NO_OPEN_SESSION');
        if (current.currency !== input.currency)
          throw new CashdeskError('CURRENCY_MISMATCH');
      }
      // QR receipts join the open session when currencies match, so the
      // session report lists them; otherwise they stand alone.
      const linked =
        current && current.currency === input.currency ? current : null;
      const paidAtMs = now();
      const envelope = await sync.enqueue({
        organizationId: null,
        actorId: actor,
        commandType: refund ? 'payment.compensate' : 'payment.record',
        aggregateId: input.entryId,
        dependencies: linked ? [linked.openCommandId] : [],
        payload: {
          entryId: input.entryId,
          ...(refund ? { kind: refund.kind, reason: refund.reason } : {}),
          method: input.method,
          amountMinor: input.amountMinor,
          currency: input.currency,
          paidAtMs,
          cashdeskSessionClientId: linked?.sessionClientId ?? null,
        },
      });
      if (linked) {
        const record: CashdeskSessionRecord = {
          ...linked,
          payments: [
            ...linked.payments,
            {
              commandId: envelope.commandId,
              entryId: input.entryId,
              paymentReference: input.paymentReference,
              method: input.method,
              amountMinor: refund ? -input.amountMinor : input.amountMinor,
              paidAtMs,
            },
          ],
        };
        saveCashdesk(storage, eventId, record);
        setSession(record);
      }
      return envelope.commandId;
    },
    [eventId, now, requireActor, storage, sync]
  );

  const collect = useCallback(
    (input: CollectPaymentInput) => move(input, null),
    [move]
  );
  const refund = useCallback(
    ({ kind, reason, ...input }: RefundPaymentInput) =>
      move(input, { kind, reason }),
    [move]
  );

  const close = useCallback(
    async (closingMinor: number, note: string | null) => {
      const actor = requireActor();
      const current = loadCashdesk(storage, eventId);
      if (!current) throw new CashdeskError('NO_OPEN_SESSION');
      // Depend on the open command only (dependencies are capped at 32);
      // paymentCount makes the server wait until every receipt arrived.
      await sync.enqueue({
        organizationId: null,
        actorId: actor,
        commandType: 'cashdesk.session.close',
        aggregateId: current.sessionClientId,
        dependencies: [current.openCommandId],
        payload: {
          sessionClientId: current.sessionClientId,
          closingMinor,
          note: note?.trim() ? note.trim() : null,
          paymentCount: current.payments.length,
        },
      });
      clearCashdesk(storage, eventId);
      setSession(null);
    },
    [eventId, requireActor, storage, sync]
  );

  const expectedMinor = useMemo(
    () => (session ? expectedCashMinor(session) : null),
    [session]
  );

  return { session, expectedMinor, open, collect, refund, close };
}
