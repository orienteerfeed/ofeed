/**
 * Minimal promise wrapper over IndexedDB for the offline journal.
 *
 * Keep only IndexedDB requests inside a transaction callback: awaiting
 * anything else (fetch, timers) lets the transaction auto-commit early.
 */

export const OFFLINE_DB_NAME = 'ofeed-offline';
export const OFFLINE_DB_VERSION = 1;

export const STORES = {
  outbox: 'outbox',
  meta: 'meta',
  changes: 'changes',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];

export type StorageFailureKind = 'unavailable' | 'quota-exceeded';

export class OfflineStorageError extends Error {
  constructor(
    message: string,
    readonly kind: StorageFailureKind,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = 'OfflineStorageError';
  }
}

function storageError(cause: unknown, fallback: string): OfflineStorageError {
  if (cause instanceof OfflineStorageError) return cause;
  const name = cause instanceof DOMException ? cause.name : '';
  const message = cause instanceof Error ? cause.message : fallback;
  return new OfflineStorageError(
    message || fallback,
    name === 'QuotaExceededError' ? 'quota-exceeded' : 'unavailable',
    { cause }
  );
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(storageError(request.error, 'IndexedDB request failed'));
  });
}

export function openOfflineDatabase(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  name: string = OFFLINE_DB_NAME
): Promise<IDBDatabase> {
  if (!factory) {
    return Promise.reject(
      new OfflineStorageError('IndexedDB is not available', 'unavailable')
    );
  }
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, OFFLINE_DB_VERSION);
    } catch (cause) {
      reject(storageError(cause, 'Cannot open IndexedDB'));
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.outbox)) {
        const outbox = db.createObjectStore(STORES.outbox, {
          keyPath: 'commandId',
        });
        outbox.createIndex('eventId', 'eventId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.meta)) {
        db.createObjectStore(STORES.meta, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.changes)) {
        const changes = db.createObjectStore(STORES.changes, {
          keyPath: ['eventId', 'serverSequence'],
        });
        changes.createIndex('eventId', 'eventId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(storageError(request.error, 'Cannot open IndexedDB'));
    request.onblocked = () =>
      reject(
        new OfflineStorageError(
          'The offline database is blocked by another tab',
          'unavailable'
        )
      );
  });
}

/**
 * Runs `work` in one transaction and resolves with its result only after the
 * transaction committed, so a resolved write is durable.
 */
export function runTransaction<T>(
  db: IDBDatabase,
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => Promise<T>
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = db.transaction(stores, mode);
    } catch (cause) {
      reject(storageError(cause, 'Cannot start an IndexedDB transaction'));
      return;
    }
    let result: T;
    let failure: unknown = null;
    transaction.oncomplete = () => {
      if (failure) reject(failure);
      else resolve(result);
    };
    transaction.onerror = () =>
      reject(storageError(transaction.error, 'IndexedDB transaction failed'));
    transaction.onabort = () =>
      reject(
        failure ??
          storageError(transaction.error, 'IndexedDB transaction aborted')
      );
    work(transaction).then(
      value => {
        result = value;
      },
      (cause: unknown) => {
        failure = cause;
        try {
          transaction.abort();
        } catch {
          // Already finished: oncomplete/onabort reports the failure.
        }
      }
    );
  });
}
