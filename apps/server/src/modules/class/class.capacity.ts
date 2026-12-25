export const requiresStartSlot = (startMode: string): boolean => startMode === 'StartList';

/**
 * `availableCount` of a class without a limit. A number, so clients that do not
 * know `unlimited` still take entries.
 */
export const UNLIMITED_PLACES = 9999;

export type CapacityMode = 'FreeStart' | 'StartSlot';

export interface ComputeClassCapacityInput {
  effectiveStartMode: string;
  maxNumberOfCompetitors: number | null;
  competitorCount: number;
  /** Active entry items that have not yet been propagated into Competitor. */
  pendingEntryCount?: number;
  vacancyCount: number;
  /** OFeed has not drawn the class yet: only the class limit counts. */
  startListPending?: boolean;
}

export interface ComputedClassCapacity {
  /** {@link UNLIMITED_PLACES} when `unlimited`. */
  availableCount: number;
  /** The organizer set no limit and no start slots bound the class. */
  unlimited: boolean;
  capacityMode: CapacityMode;
  isFull: boolean;
}

export function computeClassCapacity(input: ComputeClassCapacityInput): ComputedClassCapacity {
  const {
    effectiveStartMode,
    maxNumberOfCompetitors,
    competitorCount,
    pendingEntryCount = 0,
    vacancyCount,
    startListPending = false,
  } = input;
  const slotBased = requiresStartSlot(effectiveStartMode) && !startListPending;

  // maxNumberOfCompetitors is the hard cap; null sets none.
  if (maxNumberOfCompetitors === null && !slotBased) {
    return {
      availableCount: UNLIMITED_PLACES,
      unlimited: true,
      capacityMode: 'FreeStart',
      isFull: false,
    };
  }

  const headroom =
    maxNumberOfCompetitors === null
      ? Number.POSITIVE_INFINITY
      : Math.max(0, maxNumberOfCompetitors - competitorCount - pendingEntryCount);

  if (!slotBased) {
    return {
      availableCount: headroom,
      unlimited: false,
      capacityMode: 'FreeStart',
      isFull: headroom === 0,
    };
  }

  const availableCount = Math.min(vacancyCount, headroom);
  return {
    availableCount,
    unlimited: false,
    capacityMode: 'StartSlot',
    isFull: availableCount === 0,
  };
}
