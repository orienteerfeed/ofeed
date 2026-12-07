import {
  type EntriesPhase,
  type EntriesStatus,
  getEntriesPhase,
  msUntilEntriesPhaseChange,
} from '@/lib/entriesDeadline';
import { useEffect, useState } from 'react';

// setTimeout overflows above 2^31 - 1 ms (about 24.8 days).
const MAX_TIMER_MS = 2_147_483_647;

/**
 * Entries phase that flips to `CLOSING_SOON` without a reload when the
 * deadline gets within three hours.
 */
export function useEntriesPhase(
  status: EntriesStatus,
  closeAt: string | null | undefined
): EntriesPhase {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const current = Date.now();
    setNow(current);
    const wait = msUntilEntriesPhaseChange(status, closeAt, current);
    if (wait === null) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(wait + 50, MAX_TIMER_MS)
    );
    return () => clearTimeout(timer);
  }, [status, closeAt, now]);

  return getEntriesPhase(status, closeAt, now);
}
