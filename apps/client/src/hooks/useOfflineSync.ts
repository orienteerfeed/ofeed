import { useUser } from '@/stores/auth/auth-store';
import {
  deriveConnectionIndicator,
  summarizeOutbox,
  type CommandEnvelope,
  type ConnectionIndicator,
} from '@repo/event-core';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';

import { config } from '@/config';
import {
  createRestTransport,
  OfflineJournal,
  OfflineStorageError,
  SyncEngine,
  type EnqueueInput,
  type SyncStatus,
} from '@/lib/offline';
import { authenticatedFetch } from '@/stores/auth/session-manager';

/** Sync cadence: quickly while work is pending, slowly when idle. */
export const PENDING_SYNC_INTERVAL_MS = 5_000;
export const IDLE_SYNC_INTERVAL_MS = 30_000;

let journalPromise: Promise<OfflineJournal> | null = null;

/** One journal (IndexedDB connection) per tab. */
export function getOfflineJournal(): Promise<OfflineJournal> {
  if (!journalPromise) {
    journalPromise = OfflineJournal.open().catch((cause: unknown) => {
      journalPromise = null;
      throw cause;
    });
  }
  return journalPromise;
}

function subscribeOnline(callback: () => void) {
  window.addEventListener('online', callback);
  window.addEventListener('offline', callback);
  return () => {
    window.removeEventListener('online', callback);
    window.removeEventListener('offline', callback);
  };
}

const EMPTY = summarizeOutbox([]);

export interface OfflineSync {
  ready: boolean;
  journal: OfflineJournal | null;
  status: SyncStatus | null;
  indicator: ConnectionIndicator;
  /** Durably records a command; resolves after the local write committed. */
  enqueue: (input: Omit<EnqueueInput, 'eventId'>) => Promise<CommandEnvelope>;
  retryNow: () => void;
  syncError: string | null;
}

export function useOfflineSync(eventId: string): OfflineSync {
  const userId = useUser()?.id ?? null;
  const [journal, setJournal] = useState<OfflineJournal | null>(null);
  const [storageFailure, setStorageFailure] =
    useState<OfflineStorageError | null>(null);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true
  );

  useEffect(() => {
    let cancelled = false;
    getOfflineJournal().then(
      opened => {
        if (!cancelled) setJournal(opened);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setStorageFailure(
          cause instanceof OfflineStorageError
            ? cause
            : new OfflineStorageError(String(cause), 'unavailable', { cause })
        );
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const engine = useMemo(() => {
    if (!journal) return null;
    return new SyncEngine({
      journal,
      eventId,
      actorId: userId,
      transport: createRestTransport(authenticatedFetch, config.BASE_API_URL),
      locks:
        typeof navigator !== 'undefined' && 'locks' in navigator
          ? navigator.locks
          : null,
    });
  }, [journal, eventId, userId]);

  const runSync = useCallback(
    (work: (engine: SyncEngine) => Promise<void>) => {
      if (!engine) return;
      work(engine).then(
        () => setSyncError(null),
        (cause: unknown) =>
          setSyncError(cause instanceof Error ? cause.message : String(cause))
      );
    },
    [engine]
  );

  useEffect(() => {
    if (!engine) return undefined;
    setStatus(engine.getStatus());
    const unsubscribe = engine.subscribe(setStatus);
    runSync(current => current.refreshSummary().then(() => current.syncOnce()));
    return unsubscribe;
  }, [engine, runSync]);

  const pending = status?.summary.pending ?? 0;
  useEffect(() => {
    if (!engine) return undefined;
    const timer = window.setInterval(
      () => runSync(current => current.syncOnce()),
      pending > 0 ? PENDING_SYNC_INTERVAL_MS : IDLE_SYNC_INTERVAL_MS
    );
    return () => window.clearInterval(timer);
  }, [engine, pending, runSync]);

  useEffect(() => {
    if (!engine) return undefined;
    const onOnline = () => runSync(current => current.retryNow());
    const onVisible = () => {
      if (document.visibilityState === 'visible')
        runSync(current => current.syncOnce());
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [engine, runSync]);

  const enqueue = useCallback(
    async (input: Omit<EnqueueInput, 'eventId'>) => {
      if (!journal || !engine) {
        throw (
          storageFailure ??
          new OfflineStorageError('Offline storage is not ready', 'unavailable')
        );
      }
      const envelope = await journal.enqueue({ ...input, eventId });
      await engine.refreshSummary();
      runSync(current => current.syncLatest());
      return envelope;
    },
    [journal, engine, eventId, runSync, storageFailure]
  );

  const retryNow = useCallback(
    () => runSync(current => current.retryNow()),
    [runSync]
  );

  const indicator = useMemo(() => {
    if (engine && status) return engine.indicator(online);
    return deriveConnectionIndicator({
      networkAvailable: online,
      cloud: 'unknown',
      edge: 'not-configured',
      authorization: 'valid',
      storage: storageFailure ? storageFailure.kind : 'ok',
      sync: EMPTY,
      syncInProgress: false,
      lastSyncError: storageFailure?.message ?? null,
    });
    // `status` changes trigger a new indicator from the engine.
  }, [engine, status, online, storageFailure]);

  return {
    ready: journal !== null,
    journal,
    status,
    indicator,
    enqueue,
    retryNow,
    syncError,
  };
}
