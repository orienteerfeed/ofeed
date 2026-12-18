export type EntriesStatus = 'OPEN' | 'CLOSED';
export type EntriesPhase = EntriesStatus | 'CLOSING_SOON';

/** Entries are "closing soon" during the last three hours before the deadline. */
export const ENTRIES_CLOSING_SOON_MS = 3 * 60 * 60 * 1000;

function parseTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : time;
}

/**
 * Entries phase shown to visitors: open entries whose deadline is less than
 * three hours away become `CLOSING_SOON`. A passed or missing deadline keeps
 * the status reported by the server.
 */
export function getEntriesPhase(
  status: EntriesStatus,
  closeAt: string | null | undefined,
  now: number
): EntriesPhase {
  if (status !== 'OPEN') return status;
  const close = parseTime(closeAt);
  if (close === null) return status;
  const remaining = close - now;
  return remaining > 0 && remaining <= ENTRIES_CLOSING_SOON_MS
    ? 'CLOSING_SOON'
    : status;
}

/**
 * Milliseconds until the phase can change next (entering the last three
 * hours, or the deadline itself); `null` when it cannot change anymore.
 */
export function msUntilEntriesPhaseChange(
  status: EntriesStatus,
  closeAt: string | null | undefined,
  now: number
): number | null {
  if (status !== 'OPEN') return null;
  const close = parseTime(closeAt);
  if (close === null) return null;
  const enterWindow = close - ENTRIES_CLOSING_SOON_MS - now;
  if (enterWindow > 0) return enterWindow;
  const untilClose = close - now;
  return untilClose > 0 ? untilClose : null;
}
