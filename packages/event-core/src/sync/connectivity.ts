import type { OutboxSummary } from './outbox.js';

/**
 * Connectivity and synchronization are separate dimensions. The indicator is
 * derived from all of them; `navigator.onLine` is only one weak input.
 */
export interface ConnectivityInputs {
  /** Browser/OS reports a network interface. */
  networkAvailable: boolean;
  /** Last authenticated cloud API health check outcome. */
  cloud: 'reachable' | 'unreachable' | 'degraded' | 'unknown';
  /** Local event server (Edge), when configured. */
  edge: 'connected' | 'unavailable' | 'not-configured';
  /** Session or offline grant validity. */
  authorization: 'valid' | 'expired' | 'offline-grant';
  /** Local durable storage health. */
  storage: 'ok' | 'quota-exceeded' | 'unavailable';
  sync: OutboxSummary;
  syncInProgress: boolean;
  lastSyncError: string | null;
}

export type ConnectionState =
  | 'STORAGE_FAILURE'
  | 'AUTH_EXPIRED'
  | 'CONFLICTS'
  | 'SYNC_FAILED'
  | 'SYNCHRONIZING'
  | 'EDGE_CONNECTED'
  | 'OFFLINE'
  | 'CLOUD_UNAVAILABLE'
  | 'DEGRADED'
  | 'PENDING'
  | 'ONLINE_SYNCED';

export type Severity = 'critical' | 'warning' | 'info' | 'ok';

export interface ConnectionIndicator {
  state: ConnectionState;
  severity: Severity;
  /** i18n key; parameters in `values`. */
  messageKey: string;
  values: { pending: number; conflicts: number; rejected: number };
  /** Never true while any command is unacknowledged. */
  fullySynchronized: boolean;
}

/**
 * Priority: data-safety problems first (storage, auth), then items needing
 * human attention, then transport state. Local storage failure is critical:
 * new operations are not saved.
 */
export function deriveConnectionIndicator(input: ConnectivityInputs): ConnectionIndicator {
  const values = {
    pending: input.sync.pending,
    conflicts: input.sync.conflicts,
    rejected: input.sync.rejected,
  };
  const make = (state: ConnectionState, severity: Severity, messageKey: string) => ({
    state,
    severity,
    messageKey,
    values,
    fullySynchronized: state === 'ONLINE_SYNCED',
  });

  if (input.storage !== 'ok') {
    return make('STORAGE_FAILURE', 'critical', 'connectivity.storageFailure');
  }
  if (input.authorization === 'expired') {
    return make('AUTH_EXPIRED', 'critical', 'connectivity.authExpired');
  }
  if (input.sync.conflicts > 0 || input.sync.rejected > 0) {
    return make('CONFLICTS', 'warning', 'connectivity.conflicts');
  }
  const cloudUp = input.cloud === 'reachable' || input.cloud === 'degraded';
  if (input.syncInProgress && (cloudUp || input.edge === 'connected')) {
    return make('SYNCHRONIZING', 'info', 'connectivity.synchronizing');
  }
  if (input.lastSyncError && input.sync.pending > 0 && cloudUp) {
    return make('SYNC_FAILED', 'warning', 'connectivity.syncFailed');
  }
  if (!cloudUp && input.edge === 'connected') {
    return make('EDGE_CONNECTED', 'info', 'connectivity.edgeConnected');
  }
  if (!input.networkAvailable) {
    return make('OFFLINE', 'warning', 'connectivity.offline');
  }
  if (input.cloud === 'unreachable' || input.cloud === 'unknown') {
    return make('CLOUD_UNAVAILABLE', 'warning', 'connectivity.cloudUnavailable');
  }
  if (input.cloud === 'degraded') {
    return make('DEGRADED', 'warning', 'connectivity.degraded');
  }
  if (input.sync.pending > 0) {
    return make('PENDING', 'info', 'connectivity.pending');
  }
  return make('ONLINE_SYNCED', 'ok', 'connectivity.synced');
}
