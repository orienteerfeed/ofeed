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
    let timer: ReturnType<typeof setTimeout> | undefined;

    function updateAndSchedule() {
      const current = Date.now();
      setNow(current);

      const wait = msUntilEntriesPhaseChange(status, closeAt, current);
      if (wait !== null) {
        timer = setTimeout(
          updateAndSchedule,
          Math.min(wait + 50, MAX_TIMER_MS)
        );
      }
    }

    // Only the deadline inputs own the timer. Refreshing time must not
    // restart the effect; the scheduled callback advances it instead.
    updateAndSchedule();
    return () => {
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [status, closeAt]);

  return getEntriesPhase(status, closeAt, now);
}
