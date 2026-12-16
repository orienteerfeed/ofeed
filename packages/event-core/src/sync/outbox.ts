import type { CommandEnvelope, CommandOutcome } from './envelope.js';

/**
 * Pure outbox state. Storage adapters (IndexedDB, SQLite) persist these
 * entries; this module only decides what to send next and how acknowledgements
 * change the state. An entry leaves the PENDING states only on an explicit,
 * durable server outcome — never merely because a request was sent.
 */
export type OutboxStatus =
  /** Recorded locally, not yet acknowledged. */
  | 'PENDING'
  /** Server recorded APPLIED; kept until pruned after projection reconciliation. */
  | 'ACKNOWLEDGED'
  /** Server recorded CONFLICT; needs an authorized resolution. */
  | 'CONFLICT'
  /** Server recorded REJECTED; evidence kept for review and export. */
  | 'REJECTED';

export interface OutboxEntry {
  envelope: CommandEnvelope;
  status: OutboxStatus;
  attempts: number;
  /** Epoch ms before which the entry is not retried. */
  nextAttemptAtMs: number;
  lastError: string | null;
  outcome: CommandOutcome | null;
  /** Epoch ms when the local journal write committed. */
  recordedAtMs: number;
}

export const MAX_BACKOFF_MS = 60_000;
export const BASE_BACKOFF_MS = 1_000;

/** Exponential backoff with full jitter in [0.5, 1.0] of the capped base. */
export function backoffMs(attempts: number, random: () => number): number {
  const exponent = Math.min(Math.max(0, attempts - 1), 16);
  const base = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** exponent);
  const sample = random();
  // A broken random source (NaN/Infinity) must not produce a NaN retry time.
  const unit = Number.isFinite(sample) ? Math.min(Math.max(sample, 0), 1) : 1;
  const jitter = 0.5 + unit / 2;
  return Math.round(base * jitter);
}

export function newOutboxEntry(envelope: CommandEnvelope, nowMs: number): OutboxEntry {
  return {
    envelope,
    status: 'PENDING',
    attempts: 0,
    nextAttemptAtMs: nowMs,
    lastError: null,
    outcome: null,
    recordedAtMs: nowMs,
  };
}

function aggregateKey(envelope: CommandEnvelope): string {
  return `${envelope.aggregateType}:${envelope.aggregateId}`;
}

/**
 * Chooses the next batch to send. Rules:
 * - Only PENDING entries whose backoff has elapsed.
 * - Per aggregate, strictly in device-sequence order: an aggregate blocked by an
 *   earlier pending/conflicting entry is skipped entirely.
 * - Dependencies must be acknowledged or included earlier in the same batch;
 *   a dependency that was rejected or conflicted blocks the dependent entry.
 */
export interface SelectBatchOptions {
  /**
   * Send at most one command per aggregate per round. Later commands of an
   * aggregate then wait for the earlier outcome, so a CONFLICT blocks them
   * instead of letting the server apply them out of context.
   */
  onePerAggregate?: boolean;
}

export function selectBatch(
  entries: readonly OutboxEntry[],
  nowMs: number,
  maxBatchSize: number,
  options: SelectBatchOptions = {}
): OutboxEntry[] {
  const ordered = [...entries].sort(
    (a, b) =>
      a.envelope.deviceSequence - b.envelope.deviceSequence ||
      a.envelope.commandId.localeCompare(b.envelope.commandId)
  );
  const statusById = new Map(ordered.map(entry => [entry.envelope.commandId, entry.status]));
  const blockedAggregates = new Set<string>();
  const selected: OutboxEntry[] = [];
  const selectedIds = new Set<string>();
  const selectedAggregates = new Set<string>();

  for (const entry of ordered) {
    if (selected.length >= maxBatchSize) break;
    const key = aggregateKey(entry.envelope);
    if (entry.status === 'ACKNOWLEDGED' || entry.status === 'REJECTED') continue;
    if (entry.status === 'CONFLICT') {
      blockedAggregates.add(key);
      continue;
    }
    if (blockedAggregates.has(key)) continue;
    if (options.onePerAggregate && selectedAggregates.has(key)) continue;

    const dependenciesReady = entry.envelope.dependencies.every(dependency => {
      const status = statusById.get(dependency);
      return status === 'ACKNOWLEDGED' || selectedIds.has(dependency) || status === undefined;
    });
    const due = entry.nextAttemptAtMs <= nowMs;
    if (!dependenciesReady || !due) {
      blockedAggregates.add(key);
      continue;
    }
    selected.push(entry);
    selectedIds.add(entry.envelope.commandId);
    selectedAggregates.add(key);
  }
  return selected;
}

/**
 * Applies durable server outcomes. Outcomes for unknown command ids are
 * ignored. A command whose acknowledgement was lost is simply resent; the
 * server answers with the original outcome.
 */
export function applyOutcomes(
  entries: readonly OutboxEntry[],
  outcomes: readonly CommandOutcome[]
): OutboxEntry[] {
  const byId = new Map(outcomes.map(outcome => [outcome.commandId, outcome]));
  return entries.map(entry => {
    const outcome = byId.get(entry.envelope.commandId);
    if (!outcome) return entry;
    const status: OutboxStatus =
      outcome.status === 'APPLIED'
        ? 'ACKNOWLEDGED'
        : outcome.status === 'CONFLICT'
          ? 'CONFLICT'
          : 'REJECTED';
    return {
      ...entry,
      status,
      outcome,
      lastError: outcome.status === 'APPLIED' ? null : outcome.reason,
    };
  });
}

/** Transport failure (network error, timeout, 5xx, 429): schedule a retry; nothing is lost. */
export function markRetry(
  entries: readonly OutboxEntry[],
  commandIds: readonly string[],
  error: string,
  nowMs: number,
  random: () => number
): OutboxEntry[] {
  const retry = new Set(commandIds);
  return entries.map(entry => {
    if (!retry.has(entry.envelope.commandId) || entry.status !== 'PENDING') return entry;
    const attempts = entry.attempts + 1;
    return {
      ...entry,
      attempts,
      lastError: error,
      nextAttemptAtMs: nowMs + backoffMs(attempts, random),
    };
  });
}

/** Operator-triggered retry: make every pending entry due now. */
export function retryNow(entries: readonly OutboxEntry[], nowMs: number): OutboxEntry[] {
  return entries.map(entry =>
    entry.status === 'PENDING' ? { ...entry, nextAttemptAtMs: nowMs } : entry
  );
}

/**
 * Removes acknowledged entries older than the retention window once the local
 * projection has been reconciled with the server cursor. Rejected and
 * conflicting entries are never pruned automatically.
 */
export function pruneAcknowledged(
  entries: readonly OutboxEntry[],
  reconciledThroughServerSequence: number
): OutboxEntry[] {
  return entries.filter(
    entry =>
      entry.status !== 'ACKNOWLEDGED' ||
      entry.outcome?.status !== 'APPLIED' ||
      entry.outcome.serverSequence > reconciledThroughServerSequence
  );
}

export interface OutboxSummary {
  pending: number;
  conflicts: number;
  rejected: number;
  acknowledged: number;
  oldestPendingRecordedAtMs: number | null;
  /** Highest attempts among pending entries; signals a stuck queue. */
  maxAttempts: number;
}

export function summarizeOutbox(entries: readonly OutboxEntry[]): OutboxSummary {
  let pending = 0;
  let conflicts = 0;
  let rejected = 0;
  let acknowledged = 0;
  let oldest: number | null = null;
  let maxAttempts = 0;
  for (const entry of entries) {
    switch (entry.status) {
      case 'PENDING':
        pending += 1;
        oldest = oldest === null ? entry.recordedAtMs : Math.min(oldest, entry.recordedAtMs);
        maxAttempts = Math.max(maxAttempts, entry.attempts);
        break;
      case 'CONFLICT':
        conflicts += 1;
        break;
      case 'REJECTED':
        rejected += 1;
        break;
      case 'ACKNOWLEDGED':
        acknowledged += 1;
        break;
    }
  }
  return {
    pending,
    conflicts,
    rejected,
    acknowledged,
    oldestPendingRecordedAtMs: oldest,
    maxAttempts,
  };
}
