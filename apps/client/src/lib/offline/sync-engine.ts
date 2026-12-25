import {
  applyOutcomes,
  deriveConnectionIndicator,
  markRetry,
  retryNow,
  selectBatch,
  summarizeOutbox,
  type CommandEnvelope,
  type CommandOutcome,
  type ConnectionIndicator,
  type OutboxSummary,
} from '@repo/event-core';

import { ENDPOINTS } from '@/lib/api/endpoints';

import { OfflineStorageError } from './idb';
import type { OfflineJournal, SyncedChange } from './journal';

export type TransportErrorKind = 'network' | 'auth' | 'server' | 'client';

export class TransportError extends Error {
  constructor(
    message: string,
    readonly kind: TransportErrorKind,
    readonly status: number | null = null
  ) {
    super(message);
    this.name = 'TransportError';
  }
}

export interface ChangePage {
  changes: SyncedChange[];
  nextCursor: number;
  hasMore: boolean;
  authorityEpoch?: number;
  dataEpoch?: number;
  /** The event data was replaced: discard the projection, restart at 0. */
  resetRequired?: boolean;
}

export interface SubmitResult {
  outcomes: CommandOutcome[];
  serverSequence: number;
  authorityEpoch?: number;
  dataEpoch?: number;
}

export interface SyncTransport {
  submit(
    eventId: string,
    commands: readonly CommandEnvelope[]
  ): Promise<SubmitResult>;
  changes(
    eventId: string,
    after: number,
    limit: number,
    dataEpoch?: number
  ): Promise<ChangePage>;
}

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

async function call<T>(
  fetchFn: FetchFn,
  url: string,
  init?: RequestInit
): Promise<T> {
  let response: Response;
  try {
    response = await fetchFn(url, init);
  } catch (cause) {
    throw new TransportError(
      cause instanceof Error ? cause.message : 'Network request failed',
      'network'
    );
  }
  if (response.status === 401)
    throw new TransportError('Sign-in expired', 'auth', 401);
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { message?: unknown };
      if (typeof body.message === 'string') message = body.message;
    } catch {
      // Non-JSON error bodies keep the status message.
    }
    throw new TransportError(
      message,
      response.status >= 500 ? 'server' : 'client',
      response.status
    );
  }
  const body = (await response.json()) as { results?: { data?: T } };
  if (!body.results?.data)
    throw new TransportError('Unexpected response shape', 'server');
  return body.results.data;
}

/** REST transport for `/rest/v1/operations` (ADR 0020). */
export function createRestTransport(
  fetchFn: FetchFn,
  baseUrl: string
): SyncTransport {
  const root = baseUrl.replace(/\/+$/, '');
  return {
    submit: (eventId, commands) =>
      call(fetchFn, `${root}${ENDPOINTS.operationCommands(eventId)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ commands }),
      }),
    changes: (eventId, after, limit, dataEpoch) =>
      call(
        fetchFn,
        `${root}${ENDPOINTS.operationChanges(eventId, {
          after,
          limit,
          ...(dataEpoch === undefined ? {} : { dataEpoch }),
        })}`
      ),
  };
}

export interface SyncStatus {
  cloud: 'reachable' | 'unreachable' | 'degraded' | 'unknown';
  authorization: 'valid' | 'expired' | 'offline-grant';
  storage: 'ok' | 'quota-exceeded' | 'unavailable';
  syncInProgress: boolean;
  lastSyncError: string | null;
  lastSyncedAtMs: number | null;
  serverSequence: number;
  /** How often the local projection was discarded after a server data reset. */
  projectionResets: number;
  summary: OutboxSummary;
}

export interface SyncEngineOptions {
  journal: OfflineJournal;
  transport: SyncTransport;
  eventId: string;
  now?: () => number;
  random?: () => number;
  batchSize?: number;
  /**
   * The signed-in user. Commands in the event-scoped journal that another user
   * queued on this browser are neither submitted (the server would reject them
   * for a foreign actor and the rejection is final) nor counted; they stay in
   * the journal for their author. `null` (nobody signed in) submits nothing;
   * `undefined` disables the filter.
   */
  actorId?: number | null;
  /** Serializes syncs of one event across tabs when the Web Locks API exists. */
  locks?: Pick<LockManager, 'request'> | null;
}

const MAX_PUSH_ROUNDS = 10;
const MAX_PULL_PAGES = 20;
const PULL_PAGE_SIZE = 200;
/** Rejections that are not final: the command is retried later. */
const RETRYABLE_REJECTIONS = new Set(['DEPENDENCY_MISSING']);

const EMPTY_SUMMARY: OutboxSummary = {
  pending: 0,
  acknowledged: 0,
  conflicts: 0,
  rejected: 0,
  oldestPendingRecordedAtMs: null,
  maxAttempts: 0,
};

export class SyncEngine {
  private status: SyncStatus = {
    cloud: 'unknown',
    authorization: 'valid',
    storage: 'ok',
    syncInProgress: false,
    lastSyncError: null,
    lastSyncedAtMs: null,
    serverSequence: 0,
    projectionResets: 0,
    summary: EMPTY_SUMMARY,
  };
  private readonly listeners = new Set<(status: SyncStatus) => void>();
  private running: Promise<void> | null = null;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly batchSize: number;

  constructor(private readonly options: SyncEngineOptions) {
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.batchSize = Math.min(Math.max(options.batchSize ?? 50, 1), 100);
  }

  getStatus(): SyncStatus {
    return this.status;
  }

  subscribe(listener: (status: SyncStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  indicator(networkAvailable: boolean): ConnectionIndicator {
    return deriveConnectionIndicator({
      networkAvailable,
      cloud: this.status.cloud,
      edge: 'not-configured',
      authorization: this.status.authorization,
      storage: this.status.storage,
      sync: this.status.summary,
      syncInProgress: this.status.syncInProgress,
      lastSyncError: this.status.lastSyncError,
    });
  }

  private update(patch: Partial<SyncStatus>): void {
    this.status = { ...this.status, ...patch };
    for (const listener of this.listeners) listener(this.status);
  }

  private storageFailed(cause: unknown): boolean {
    if (!(cause instanceof OfflineStorageError)) return false;
    this.update({ storage: cause.kind, lastSyncError: cause.message });
    return true;
  }

  /** Journal entries this user may submit. */
  private async ownEntries(journal: OfflineJournal, eventId: string) {
    const entries = await journal.entries(eventId);
    const { actorId } = this.options;
    if (actorId === undefined) return entries;
    return entries.filter(
      entry => actorId !== null && entry.envelope.actorId === actorId
    );
  }

  async refreshSummary(): Promise<void> {
    try {
      const entries = await this.ownEntries(
        this.options.journal,
        this.options.eventId
      );
      this.update({ summary: summarizeOutbox(entries) });
    } catch (cause) {
      if (!this.storageFailed(cause)) throw cause;
    }
  }

  /** Makes every pending command due immediately (manual "retry now"). */
  async retryNow(): Promise<void> {
    const entries = await this.ownEntries(
      this.options.journal,
      this.options.eventId
    );
    await this.options.journal.saveEntries(retryNow(entries, this.now()));
    await this.syncOnce();
  }

  /** One push-then-pull round. Concurrent calls share the running round. */
  syncOnce(): Promise<void> {
    if (this.running) return this.running;
    const run = async () => {
      const locks = this.options.locks;
      if (locks) {
        await locks.request(
          `ofeed-sync:${this.options.eventId}`,
          { ifAvailable: true },
          async lock => {
            // Another tab is syncing this event; its results reach us via the journal.
            if (lock) await this.round();
          }
        );
      } else {
        await this.round();
      }
    };
    this.running = run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  /**
   * Sync for a command saved just now. A round already running may have read
   * the outbox before it, so it is followed by another one.
   */
  async syncLatest(): Promise<void> {
    // The caller that started the running round handles its failure.
    await this.running?.catch(() => undefined);
    await this.syncOnce();
  }

  private async round(): Promise<void> {
    const { journal, transport, eventId } = this.options;
    this.update({ syncInProgress: true });
    let failure: unknown = null;
    try {
      await this.push(journal, transport, eventId);
      if (this.status.authorization !== 'expired') {
        await this.pull(journal, transport, eventId);
        this.update({ lastSyncedAtMs: this.now() });
      }
    } catch (cause) {
      if (cause instanceof TransportError) this.handleTransportError(cause);
      else if (!this.storageFailed(cause)) failure = cause;
    }
    try {
      const entries = await this.ownEntries(journal, eventId);
      this.update({ summary: summarizeOutbox(entries) });
    } catch (cause) {
      if (!this.storageFailed(cause)) failure ??= cause;
    }
    this.update({ syncInProgress: false });
    if (failure) throw failure;
  }

  private handleTransportError(error: TransportError): void {
    if (error.kind === 'auth') {
      this.update({ authorization: 'expired', lastSyncError: error.message });
    } else if (error.kind === 'network') {
      this.update({ cloud: 'unreachable', lastSyncError: error.message });
    } else if (error.kind === 'server') {
      this.update({ cloud: 'degraded', lastSyncError: error.message });
    } else {
      this.update({ cloud: 'reachable', lastSyncError: error.message });
    }
  }

  private async push(
    journal: OfflineJournal,
    transport: SyncTransport,
    eventId: string
  ): Promise<void> {
    for (let round = 0; round < MAX_PUSH_ROUNDS; round += 1) {
      const entries = await this.ownEntries(journal, eventId);
      const batch = selectBatch(entries, this.now(), this.batchSize, {
        onePerAggregate: true,
      });
      if (batch.length === 0) return;
      const ids = batch.map(entry => entry.envelope.commandId);
      let result: SubmitResult;
      try {
        result = await transport.submit(
          eventId,
          batch.map(entry => entry.envelope)
        );
      } catch (cause) {
        if (cause instanceof TransportError && cause.kind !== 'auth') {
          const message = cause.message;
          await journal.saveEntries(
            markRetry(batch, ids, message, this.now(), this.random)
          );
        }
        throw cause;
      }
      const retryable = result.outcomes
        .filter(
          o => o.status === 'REJECTED' && RETRYABLE_REJECTIONS.has(o.code)
        )
        .map(o => o.commandId);
      const final = result.outcomes.filter(
        o => !retryable.includes(o.commandId)
      );
      const unanswered = ids.filter(
        id => !result.outcomes.some(o => o.commandId === id)
      );
      let updated = applyOutcomes(batch, final);
      updated = markRetry(
        updated,
        [...retryable, ...unanswered],
        'Waiting for a dependency',
        this.now(),
        this.random
      );
      await journal.saveEntries(updated);
      await this.rememberEpochs(journal, eventId, result, {
        advanceData: false,
      });
      this.update({
        cloud: 'reachable',
        authorization: 'valid',
        lastSyncError: null,
        serverSequence: Math.max(
          this.status.serverSequence,
          result.serverSequence
        ),
      });
      if (final.length === 0) return;
    }
    // More rounds remain due; the next scheduled sync continues.
  }

  /**
   * Remembers the epochs of a server answer. A push may learn a newer data
   * epoch only while no projection exists: otherwise the data epoch advances
   * solely through the feed, after the obsolete projection was discarded, so a
   * reset is never missed and old commands keep their old stamp.
   */
  private async rememberEpochs(
    journal: OfflineJournal,
    eventId: string,
    from: { authorityEpoch?: number; dataEpoch?: number },
    options: { advanceData: boolean }
  ): Promise<void> {
    if (from.authorityEpoch === undefined || from.dataEpoch === undefined)
      return;
    const known = await journal.getEpochs(eventId);
    await journal.saveEpochs(eventId, {
      authorityEpoch: from.authorityEpoch,
      dataEpoch:
        known && !options.advanceData ? known.dataEpoch : from.dataEpoch,
    });
  }

  private async pull(
    journal: OfflineJournal,
    transport: SyncTransport,
    eventId: string
  ): Promise<void> {
    let cursor = await journal.getCursor(eventId);
    for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
      const known = await journal.getEpochs(eventId);
      const result = await transport.changes(
        eventId,
        cursor,
        PULL_PAGE_SIZE,
        known?.dataEpoch
      );
      if (result.resetRequired) {
        // Data of another generation: the local projection is obsolete.
        await journal.resetProjection(eventId);
        await this.rememberEpochs(journal, eventId, result, {
          advanceData: true,
        });
        cursor = 0;
        this.update({ projectionResets: this.status.projectionResets + 1 });
        continue;
      }
      await this.rememberEpochs(journal, eventId, result, {
        advanceData: true,
      });
      await journal.appendChanges(eventId, result.changes, result.nextCursor);
      cursor = Math.max(cursor, result.nextCursor);
      this.update({ cloud: 'reachable', lastSyncError: null });
      if (!result.hasMore) break;
    }
    await journal.prune(eventId, cursor);
  }
}
