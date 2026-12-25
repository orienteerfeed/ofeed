import {
  COMMAND_ENVELOPE_VERSION,
  getCommandDefinition,
  newOutboxEntry,
  pruneAcknowledged,
  validateEnvelope,
  type CommandEnvelope,
  type CommandType,
  type OfflineGrant,
  type OutboxEntry,
} from '@repo/event-core';

import {
  openOfflineDatabase,
  requestToPromise,
  runTransaction,
  STORES,
} from './idb';

/** A change from the server feed (`GET /operations/events/{id}/changes`). */
export interface SyncedChange {
  serverSequence: number;
  commandId: string;
  commandType: string;
  aggregateType: string;
  aggregateId: string;
  deviceId: string;
  payload: unknown;
  receivedAt: string;
}

interface StoredOutboxEntry {
  commandId: string;
  eventId: string;
  entry: OutboxEntry;
}

interface MetaRecord<T> {
  key: string;
  value: T;
}

export interface EnqueueInput {
  eventId: string;
  organizationId: string | null;
  actorId: number;
  commandType: CommandType;
  aggregateId: string;
  payload: unknown;
  expectedAggregateVersion?: number | null;
  dependencies?: string[];
  authorizationGrantId?: string | null;
  correlationId?: string;
}

export class InvalidCommandError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidCommandError';
  }
}

const DEVICE_ID_KEY = 'journalDeviceId';
const SEQUENCE_KEY = 'deviceSequence';
const cursorKey = (eventId: string) => `cursor:${eventId}`;
const grantKey = (eventId: string) => `grant:${eventId}`;
const epochKey = (eventId: string) => `epochs:${eventId}`;

/** Epochs of the event the device last learned from the server (ADR 0034). */
export interface EventEpochs {
  authorityEpoch: number;
  dataEpoch: number;
}

async function readMeta<T>(
  store: IDBObjectStore,
  key: string
): Promise<T | undefined> {
  const record = await requestToPromise<MetaRecord<T> | undefined>(
    store.get(key)
  );
  return record?.value;
}

/**
 * Durable, append-first journal of commands made on this device.
 *
 * The journal has its own device id, created together with the database: if
 * the browser storage is wiped, a new id starts a fresh sequence instead of
 * colliding with sequence numbers the server already holds.
 */
export class OfflineJournal {
  private constructor(
    private readonly db: IDBDatabase,
    readonly deviceId: string
  ) {}

  static async open(
    factory?: IDBFactory,
    createId: () => string = () => crypto.randomUUID()
  ): Promise<OfflineJournal> {
    const db = await openOfflineDatabase(factory);
    const deviceId = await runTransaction(
      db,
      [STORES.meta],
      'readwrite',
      async tx => {
        const meta = tx.objectStore(STORES.meta);
        const existing = await readMeta<string>(meta, DEVICE_ID_KEY);
        if (existing) return existing;
        const created = `web-${createId()}`;
        await requestToPromise(
          meta.put({ key: DEVICE_ID_KEY, value: created })
        );
        return created;
      }
    );
    return new OfflineJournal(db, deviceId);
  }

  close(): void {
    this.db.close();
  }

  /**
   * Records a command durably before anything is sent: the returned promise
   * resolves only after the IndexedDB transaction committed.
   */
  async enqueue(
    input: EnqueueInput,
    nowMs: number = Date.now(),
    createId: () => string = () => crypto.randomUUID()
  ): Promise<CommandEnvelope> {
    const definition = getCommandDefinition(input.commandType);
    if (!definition)
      throw new InvalidCommandError(`Unknown command ${input.commandType}`);
    const commandId = createId();
    return runTransaction(
      this.db,
      [STORES.outbox, STORES.meta],
      'readwrite',
      async tx => {
        const meta = tx.objectStore(STORES.meta);
        const sequence =
          ((await readMeta<number>(meta, SEQUENCE_KEY)) ?? 0) + 1;
        const envelope: CommandEnvelope = {
          envelopeVersion: COMMAND_ENVELOPE_VERSION,
          commandId,
          commandType: input.commandType,
          schemaVersion: definition.schemaVersion,
          organizationId: input.organizationId,
          eventId: input.eventId,
          actorId: input.actorId,
          deviceId: this.deviceId,
          deviceSequence: sequence,
          aggregateType: definition.aggregateType,
          aggregateId: input.aggregateId,
          expectedAggregateVersion: input.expectedAggregateVersion ?? null,
          createdAt: new Date(nowMs).toISOString(),
          payload: input.payload,
          authorizationGrantId: input.authorizationGrantId ?? null,
          correlationId: input.correlationId ?? commandId,
          dependencies: input.dependencies ?? [],
          // Captured against the epochs this device knows; the server refuses a
          // command whose epoch has moved (revoked authority, data reset).
          ...((await readMeta<EventEpochs>(meta, epochKey(input.eventId))) ??
            {}),
        };
        const problems = validateEnvelope(envelope);
        if (problems.length > 0) {
          throw new InvalidCommandError(
            problems
              .map(problem => `${problem.field}: ${problem.message}`)
              .join('; ')
          );
        }
        await requestToPromise(
          meta.put({ key: SEQUENCE_KEY, value: sequence })
        );
        const stored: StoredOutboxEntry = {
          commandId,
          eventId: input.eventId,
          entry: newOutboxEntry(envelope, nowMs),
        };
        await requestToPromise(tx.objectStore(STORES.outbox).put(stored));
        return envelope;
      }
    );
  }

  async entries(eventId: string): Promise<OutboxEntry[]> {
    return runTransaction(this.db, [STORES.outbox], 'readonly', async tx => {
      const index = tx.objectStore(STORES.outbox).index('eventId');
      const rows = await requestToPromise<StoredOutboxEntry[]>(
        index.getAll(eventId)
      );
      return rows.map(row => row.entry);
    });
  }

  /** Persists updated entries (status, attempts, outcomes) after a sync round. */
  async saveEntries(entries: readonly OutboxEntry[]): Promise<void> {
    if (entries.length === 0) return;
    await runTransaction(this.db, [STORES.outbox], 'readwrite', async tx => {
      const outbox = tx.objectStore(STORES.outbox);
      for (const entry of entries) {
        const stored: StoredOutboxEntry = {
          commandId: entry.envelope.commandId,
          eventId: entry.envelope.eventId,
          entry,
        };
        await requestToPromise(outbox.put(stored));
      }
    });
  }

  /**
   * Removes acknowledged commands whose effect the device has already pulled
   * back through the change feed. Rejected and conflicting commands stay
   * until a user resolves them.
   */
  async prune(
    eventId: string,
    reconciledThroughServerSequence: number
  ): Promise<number> {
    return runTransaction(this.db, [STORES.outbox], 'readwrite', async tx => {
      const outbox = tx.objectStore(STORES.outbox);
      const rows = await requestToPromise<StoredOutboxEntry[]>(
        outbox.index('eventId').getAll(eventId)
      );
      const keep = new Set(
        pruneAcknowledged(
          rows.map(row => row.entry),
          reconciledThroughServerSequence
        ).map(entry => entry.envelope.commandId)
      );
      let removed = 0;
      for (const row of rows) {
        if (keep.has(row.commandId)) continue;
        await requestToPromise(outbox.delete(row.commandId));
        removed += 1;
      }
      return removed;
    });
  }

  async getCursor(eventId: string): Promise<number> {
    return runTransaction(this.db, [STORES.meta], 'readonly', async tx => {
      return (
        (await readMeta<number>(
          tx.objectStore(STORES.meta),
          cursorKey(eventId)
        )) ?? 0
      );
    });
  }

  /** Stores pulled changes and advances the cursor in one transaction. */
  async appendChanges(
    eventId: string,
    changes: readonly SyncedChange[],
    nextCursor: number
  ): Promise<void> {
    await runTransaction(
      this.db,
      [STORES.changes, STORES.meta],
      'readwrite',
      async tx => {
        const store = tx.objectStore(STORES.changes);
        for (const change of changes) {
          await requestToPromise(store.put({ ...change, eventId }));
        }
        const meta = tx.objectStore(STORES.meta);
        const current = (await readMeta<number>(meta, cursorKey(eventId))) ?? 0;
        if (nextCursor > current) {
          await requestToPromise(
            meta.put({ key: cursorKey(eventId), value: nextCursor })
          );
        }
      }
    );
  }

  async changes(eventId: string): Promise<SyncedChange[]> {
    return runTransaction(this.db, [STORES.changes], 'readonly', async tx => {
      const rows = await requestToPromise<
        Array<SyncedChange & { eventId: string }>
      >(tx.objectStore(STORES.changes).index('eventId').getAll(eventId));
      return rows
        .map(row => {
          const change: SyncedChange & { eventId?: string } = { ...row };
          delete change.eventId;
          return change;
        })
        .sort((a, b) => a.serverSequence - b.serverSequence);
    });
  }

  async getEpochs(eventId: string): Promise<EventEpochs | null> {
    return runTransaction(this.db, [STORES.meta], 'readonly', async tx => {
      return (
        (await readMeta<EventEpochs>(
          tx.objectStore(STORES.meta),
          epochKey(eventId)
        )) ?? null
      );
    });
  }

  async saveEpochs(eventId: string, epochs: EventEpochs): Promise<void> {
    await runTransaction(this.db, [STORES.meta], 'readwrite', async tx => {
      await requestToPromise(
        tx
          .objectStore(STORES.meta)
          .put({ key: epochKey(eventId), value: epochs })
      );
    });
  }

  /**
   * The event data was replaced on the server: drop the pulled projection and
   * restart the feed from the beginning. The outbox is kept; commands captured
   * before the reset are refused by the server and stay visible as rejected.
   */
  async resetProjection(eventId: string): Promise<void> {
    await runTransaction(
      this.db,
      [STORES.changes, STORES.meta],
      'readwrite',
      async tx => {
        const store = tx.objectStore(STORES.changes);
        const rows = await requestToPromise<
          Array<{ eventId: string; serverSequence: number }>
        >(store.index('eventId').getAll(eventId));
        for (const row of rows)
          await requestToPromise(store.delete([eventId, row.serverSequence]));
        await requestToPromise(
          tx.objectStore(STORES.meta).put({ key: cursorKey(eventId), value: 0 })
        );
      }
    );
  }

  async saveGrant(grant: OfflineGrant): Promise<void> {
    await runTransaction(this.db, [STORES.meta], 'readwrite', async tx => {
      await requestToPromise(
        tx
          .objectStore(STORES.meta)
          .put({ key: grantKey(grant.eventId), value: grant })
      );
    });
  }

  async grant(eventId: string): Promise<OfflineGrant | null> {
    return runTransaction(this.db, [STORES.meta], 'readonly', async tx => {
      return (
        (await readMeta<OfflineGrant>(
          tx.objectStore(STORES.meta),
          grantKey(eventId)
        )) ?? null
      );
    });
  }
}
