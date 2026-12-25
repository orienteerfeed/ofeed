import {
  openOfflineDatabase,
  requestToPromise,
  runTransaction,
  STORES,
} from '@/lib/offline/idb';

/**
 * A race-office transaction that was sent but not acknowledged (ADR 0029,
 * ADR 0034). The request id is the idempotency key: it is stored before the
 * request leaves the page, so a reload, a restart or a lost response retries
 * the same key and the server returns the original result instead of creating
 * a second entry or payment.
 *
 * Privacy: the body holds customer names, so it is kept only while the outcome
 * is unknown, scoped to event and signed-in user, dropped on success, on a
 * definite refusal, after `PENDING_TTL_MS` and when another user opens the desk.
 * It is never synchronized or logged.
 */
export interface PendingOfficeTransaction {
  requestId: string;
  /** JSON of the request without `requestId`; the server compares the body. */
  body: string;
  createdAtMs: number;
}

interface StoredPending extends PendingOfficeTransaction {
  key: string;
  eventId: string;
  userId: number;
}

/** A pending record older than this is dropped, not retried. */
export const PENDING_TTL_MS = 24 * 60 * 60 * 1000;
const PREFIX = 'office-pending:';
const keyOf = (eventId: string, userId: number) =>
  `${PREFIX}${eventId}:${userId}`;

/** An earlier transaction of this desk has no known outcome yet. */
export class PendingOfficeConflictError extends Error {
  constructor(readonly requestId: string) {
    super('An unconfirmed office transaction must be resolved first.');
    this.name = 'PendingOfficeConflictError';
  }
}

export class PendingOfficeStore {
  private constructor(private readonly db: IDBDatabase) {}

  static async open(factory?: IDBFactory): Promise<PendingOfficeStore> {
    return new PendingOfficeStore(await openOfflineDatabase(factory));
  }

  close(): void {
    this.db.close();
  }

  /**
   * Returns the pending transaction of this event and user. Records of other
   * users of the same event are deleted: they must not be visible or retried
   * under a different identity.
   */
  async load(
    eventId: string,
    userId: number,
    nowMs: number = Date.now()
  ): Promise<PendingOfficeTransaction | null> {
    return runTransaction(this.db, [STORES.meta], 'readwrite', async tx => {
      const meta = tx.objectStore(STORES.meta);
      const rows = await requestToPromise<
        Array<{ key: string; value: StoredPending }>
      >(meta.getAll());
      let found: PendingOfficeTransaction | null = null;
      for (const row of rows) {
        if (!row.key.startsWith(PREFIX)) continue;
        const record = row.value;
        const expired = nowMs - record.createdAtMs > PENDING_TTL_MS;
        const mine = record.eventId === eventId && record.userId === userId;
        if (expired || (record.eventId === eventId && !mine)) {
          await requestToPromise(meta.delete(row.key));
        } else if (mine) {
          found = {
            requestId: record.requestId,
            body: record.body,
            createdAtMs: record.createdAtMs,
          };
        }
      }
      return found;
    });
  }

  /**
   * Stores the transaction durably (resolves after commit) and returns the one
   * to send. The same body keeps its request id. A different body is refused
   * with `PendingOfficeConflictError` while an unresolved one exists; it is only
   * replaced after the outcome is known (`clear`) or the record has expired.
   */
  async begin(
    eventId: string,
    userId: number,
    body: string,
    createId: () => string = () => crypto.randomUUID(),
    nowMs: number = Date.now()
  ): Promise<PendingOfficeTransaction> {
    const key = keyOf(eventId, userId);
    return runTransaction(this.db, [STORES.meta], 'readwrite', async tx => {
      const meta = tx.objectStore(STORES.meta);
      const existing = await requestToPromise<
        { key: string; value: StoredPending } | undefined
      >(meta.get(key));
      const current = existing?.value;
      if (
        current &&
        current.body === body &&
        nowMs - current.createdAtMs <= PENDING_TTL_MS
      ) {
        return {
          requestId: current.requestId,
          body: current.body,
          createdAtMs: current.createdAtMs,
        };
      }
      if (current && nowMs - current.createdAtMs <= PENDING_TTL_MS) {
        // The earlier transaction may have been committed by the server: a
        // different body must not take its place before the outcome is known,
        // otherwise a second, duplicate registration could be created.
        throw new PendingOfficeConflictError(current.requestId);
      }
      const created: StoredPending = {
        key,
        eventId,
        userId,
        requestId: createId(),
        body,
        createdAtMs: nowMs,
      };
      await requestToPromise(meta.put({ key, value: created }));
      return {
        requestId: created.requestId,
        body: created.body,
        createdAtMs: created.createdAtMs,
      };
    });
  }

  /** Forgets the transaction once its outcome is known. */
  async clear(eventId: string, userId: number): Promise<void> {
    await runTransaction(this.db, [STORES.meta], 'readwrite', async tx => {
      await requestToPromise(
        tx.objectStore(STORES.meta).delete(keyOf(eventId, userId))
      );
    });
  }
}
