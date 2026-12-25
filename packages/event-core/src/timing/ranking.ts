/**
 * Class ranking.
 *
 * - Only status `OK` with an official time is ranked (CZ 22.5: DSQ/DNF receive no place).
 * - Ranked entries are ordered by official time; equal times share the place and the
 *   following places are skipped (CZ 22.2, `tiesShareRank`): 1, 2, 2, 4.
 * - Within equal times, and inside every unranked group, entries are ordered by
 *   `competitorId` (code-unit order) for a deterministic display; this never changes places.
 * - Unranked entries follow in `STATUS_DISPLAY_ORDER`; inside a status group entries with a
 *   time come first (ascending), then entries without a time.
 */

import type { ResultStatus } from './model.js';
import { compareStrings, itemAt } from './internal.js';

export const STATUS_DISPLAY_ORDER: readonly ResultStatus[] = [
  'OK',
  'NotCompeting',
  'OverTime',
  'MissingPunch',
  'Disqualified',
  'DidNotFinish',
  'Active',
  'DidNotStart',
  'Inactive',
];

export interface RankableResult {
  readonly competitorId: string;
  readonly status: ResultStatus;
  readonly officialTimeMs: number | null;
}

export interface RankedEntry<T extends RankableResult> {
  readonly result: T;
  /** 1-based place, or `null` when the entry is not ranked. */
  readonly position: number | null;
  /** Official time minus the winner's official time; `null` when not ranked. */
  readonly behindMs: number | null;
}

export interface RankOptions {
  /** Defaults to `true` (CZ 22.2). When `false`, equal times get consecutive places. */
  readonly tiesShareRank?: boolean;
  /**
   * Event precision in ms (1000 whole seconds, 100 tenths, 10 hundredths). When given, times
   * are truncated to it before comparison, so results evaluated at a finer resolution (e.g.
   * after a precision change) still tie correctly. `behindMs` uses the truncated times.
   */
  readonly precisionMs?: number;
}

/**
 * Assigns competition ranks to values already sorted ascending.
 * `[10, 20, 20, 30]` → `[1, 2, 2, 4]` with shared ties, `[1, 2, 3, 4]` without.
 */
export function competitionRanks(
  sortedValues: readonly number[],
  tiesShareRank: boolean
): number[] {
  const ranks: number[] = [];
  sortedValues.forEach((value, index) => {
    if (index > 0 && tiesShareRank && itemAt(sortedValues, index - 1) === value) {
      ranks.push(itemAt(ranks, index - 1));
    } else {
      ranks.push(index + 1);
    }
  });
  return ranks;
}

function statusOrder(status: ResultStatus): number {
  const index = STATUS_DISPLAY_ORDER.indexOf(status);
  return index === -1 ? STATUS_DISPLAY_ORDER.length : index;
}

function compareTimeThenId(a: RankableResult, b: RankableResult): number {
  if (a.officialTimeMs !== null && b.officialTimeMs !== null) {
    if (a.officialTimeMs !== b.officialTimeMs) return a.officialTimeMs - b.officialTimeMs;
  } else if (a.officialTimeMs !== null) {
    return -1;
  } else if (b.officialTimeMs !== null) {
    return 1;
  }
  return compareStrings(a.competitorId, b.competitorId);
}

function isRankable(result: RankableResult): boolean {
  return result.status === 'OK' && result.officialTimeMs !== null;
}

/** Ranks the results of one class. Pure: the input array is not modified. */
export function rankClass<T extends RankableResult>(
  results: readonly T[],
  options: RankOptions = {}
): RankedEntry<T>[] {
  const tiesShareRank = options.tiesShareRank ?? true;
  const precisionMs = options.precisionMs;
  if (precisionMs !== undefined && (!Number.isSafeInteger(precisionMs) || precisionMs <= 0)) {
    throw new RangeError(`precisionMs must be a positive integer, got ${precisionMs}`);
  }
  const rankedTime = (result: T): number => {
    const time = result.officialTimeMs ?? 0;
    return precisionMs === undefined ? time : time - (time % precisionMs);
  };
  const ranked = results
    .filter(isRankable)
    .sort(
      (a, b) => rankedTime(a) - rankedTime(b) || compareStrings(a.competitorId, b.competitorId)
    );
  const unranked = results
    .filter(result => !isRankable(result))
    .sort((a, b) => statusOrder(a.status) - statusOrder(b.status) || compareTimeThenId(a, b));

  const times = ranked.map(rankedTime);
  const ranks = competitionRanks(times, tiesShareRank);
  const winnerTime = times[0] ?? 0;

  const entries: RankedEntry<T>[] = ranked.map((result, index) => ({
    result,
    position: itemAt(ranks, index),
    behindMs: itemAt(times, index) - winnerTime,
  }));
  for (const result of unranked) entries.push({ result, position: null, behindMs: null });
  return entries;
}
