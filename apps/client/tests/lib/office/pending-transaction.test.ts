import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';

import {
  PENDING_TTL_MS,
  PendingOfficeConflictError,
  PendingOfficeStore,
} from '@/lib/office/pending-transaction';

let counter = 0;
const nextId = () => `request-${(counter += 1)}`;

describe('PendingOfficeStore', () => {
  it('keeps the request id across a reload and for the same body', async () => {
    const factory = new IDBFactory();
    const first = await PendingOfficeStore.open(factory);
    const started = await first.begin('e1', 7, '{"a":1}', nextId, 1_000);
    first.close();

    const reopened = await PendingOfficeStore.open(factory);
    expect(await reopened.load('e1', 7, 2_000)).toEqual(started);
    expect(await reopened.begin('e1', 7, '{"a":1}', nextId, 3_000)).toEqual(
      started
    );
  });

  it('refuses a different body while the earlier outcome is unknown', async () => {
    const store = await PendingOfficeStore.open(new IDBFactory());
    const a = await store.begin('e1', 7, '{"a":1}', nextId, 1_000);
    await expect(
      store.begin('e1', 7, '{"a":2}', nextId, 2_000)
    ).rejects.toBeInstanceOf(PendingOfficeConflictError);
    // The unresolved transaction is untouched and still retryable.
    expect(await store.load('e1', 7, 3_000)).toEqual(a);
  });

  it('accepts a different body after the outcome is known or the record expired', async () => {
    const store = await PendingOfficeStore.open(new IDBFactory());
    const a = await store.begin('e1', 7, '{"a":1}', nextId, 1_000);
    await store.clear('e1', 7);
    const b = await store.begin('e1', 7, '{"a":2}', nextId, 2_000);
    expect(b.requestId).not.toBe(a.requestId);
    const c = await store.begin(
      'e1',
      7,
      '{"a":3}',
      nextId,
      2_000 + PENDING_TTL_MS + 1
    );
    expect(c.requestId).not.toBe(b.requestId);
  });

  it('forgets a transaction once its outcome is known', async () => {
    const store = await PendingOfficeStore.open(new IDBFactory());
    await store.begin('e1', 7, '{}', nextId, 1_000);
    await store.clear('e1', 7);
    expect(await store.load('e1', 7, 2_000)).toBeNull();
  });

  it('scopes the record to event and user and drops it for another user', async () => {
    const store = await PendingOfficeStore.open(new IDBFactory());
    await store.begin('e1', 7, '{"name":"Ada"}', nextId, 1_000);
    expect(await store.load('e2', 7, 2_000)).toBeNull();
    // Another signed-in user opens the same event: the record is removed.
    expect(await store.load('e1', 8, 2_000)).toBeNull();
    expect(await store.load('e1', 7, 2_000)).toBeNull();
  });

  it('drops a record older than the retention time', async () => {
    const store = await PendingOfficeStore.open(new IDBFactory());
    await store.begin('e1', 7, '{}', nextId, 1_000);
    expect(await store.load('e1', 7, 1_000 + PENDING_TTL_MS + 1)).toBeNull();
  });
});
