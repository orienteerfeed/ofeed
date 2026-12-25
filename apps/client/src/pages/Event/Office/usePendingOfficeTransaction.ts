import { useCallback, useEffect, useRef, useState } from 'react';

import {
  PendingOfficeConflictError,
  PendingOfficeStore,
  type PendingOfficeTransaction,
} from '@/lib/office/pending-transaction';

export interface PendingOfficeState {
  /** Unconfirmed transaction found after a reload or a lost response. */
  pending: PendingOfficeTransaction | null;
  /** Stores the body durably and returns the idempotency key to send. */
  begin: (body: string) => Promise<string>;
  /** The outcome is known (success or definite refusal): forget it. */
  settle: () => Promise<void>;
}

/**
 * Durable idempotency state of the race-office desk, scoped to event and user.
 * When IndexedDB is unavailable the desk still works with an in-memory key,
 * which survives retries on the page but not a reload.
 */
export function usePendingOfficeTransaction(
  eventId: string,
  userId: number | null
): PendingOfficeState {
  const [pending, setPending] = useState<PendingOfficeTransaction | null>(null);
  const storeRef = useRef<Promise<PendingOfficeStore | null> | null>(null);
  const memory = useRef<{ body: string; id: string } | null>(null);

  const store = useCallback(() => {
    storeRef.current ??= PendingOfficeStore.open().catch(() => null);
    return storeRef.current;
  }, []);

  useEffect(() => {
    if (userId === null) return;
    let active = true;
    void store().then(async opened => {
      const found = await opened?.load(eventId, userId);
      if (active) setPending(found ?? null);
    });
    return () => {
      active = false;
    };
  }, [eventId, userId, store]);

  const begin = useCallback(
    async (body: string) => {
      const opened = userId === null ? null : await store();
      if (opened && userId !== null) {
        const started = await opened.begin(eventId, userId, body);
        // The banner appears at once, not only after a reload.
        setPending(started);
        return started.requestId;
      }
      if (memory.current && memory.current.body !== body)
        throw new PendingOfficeConflictError(memory.current.id);
      memory.current ??= { body, id: crypto.randomUUID() };
      setPending({
        requestId: memory.current.id,
        body,
        createdAtMs: Date.now(),
      });
      return memory.current.id;
    },
    [eventId, userId, store]
  );

  const settle = useCallback(async () => {
    memory.current = null;
    setPending(null);
    const opened = userId === null ? null : await store();
    if (opened && userId !== null) await opened.clear(eventId, userId);
  }, [eventId, userId, store]);

  return { pending, begin, settle };
}
