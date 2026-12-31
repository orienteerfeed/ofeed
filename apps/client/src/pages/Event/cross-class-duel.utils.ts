import {
  CROSS_CLASS_DUEL_MAX_COMPETITORS,
  type CrossClassCandidates,
} from '@repo/shared';
import { formatSecondsToTime } from '@/lib/date';

export const MAX_CROSS_CLASS_OTHERS = CROSS_CLASS_DUEL_MAX_COMPETITORS - 1;
export const MAX_PICKER_ROWS = 100;

/** Null means "not chosen yet": the automatic default applies. */
export interface CrossClassSelection {
  referenceId: number | null;
  ids: number[] | null;
}

export const EMPTY_CROSS_CLASS_SELECTION: CrossClassSelection = {
  referenceId: null,
  ids: null,
};

type Candidate = CrossClassCandidates['competitors'][number];
export type PickerFilter = 'all' | 'favorites' | 'mine';

export const competitorName = ({
  firstname,
  lastname,
}: {
  firstname: string;
  lastname: string;
}) => `${lastname} ${firstname}`.trim();

export function sharedLegsByClass(
  classes: CrossClassCandidates['classes']
): Map<number, number | null> {
  return new Map(classes.map(row => [row.id, row.sharedLegs]));
}

/** Favorites that may share legs with the reference, most shared legs first. */
export function eligibleFavorites(
  candidates: CrossClassCandidates,
  favoriteIds: ReadonlySet<number>,
  referenceId: number
): number[] {
  const shared = sharedLegsByClass(candidates.classes);
  const count = (row: Candidate) => shared.get(row.classId) ?? -1;
  return candidates.competitors
    .filter(
      row =>
        row.id !== referenceId &&
        favoriteIds.has(row.id) &&
        shared.get(row.classId) !== 0
    )
    .sort((a, b) => count(b) - count(a))
    .map(row => row.id);
}

/** Toggles a competitor; the first change freezes the automatic selection. */
export function toggleCompetitor(
  current: readonly number[],
  id: number
): number[] {
  if (current.includes(id)) return current.filter(other => other !== id);
  if (current.length >= MAX_CROSS_CLASS_OTHERS) return [...current];
  return [...current, id];
}

export function filterCandidates(
  candidates: CrossClassCandidates,
  options: {
    filter: PickerFilter;
    search: string;
    favoriteIds: ReadonlySet<number>;
    ownIds: readonly number[];
    referenceId: number | null;
  }
): Candidate[] {
  const { filter, search, favoriteIds, ownIds, referenceId } = options;
  const classNames = new Map(candidates.classes.map(c => [c.id, c.name]));
  const query = search.trim().toLocaleLowerCase();
  const priority = (row: Candidate) =>
    row.id === referenceId
      ? 0
      : ownIds.includes(row.id)
        ? 1
        : favoriteIds.has(row.id)
          ? 2
          : 3;
  return candidates.competitors
    .filter(row => {
      if (filter === 'mine' && !ownIds.includes(row.id)) return false;
      if (filter === 'favorites' && !favoriteIds.has(row.id)) return false;
      return `${competitorName(row)} ${row.firstname} ${row.lastname} ${row.organisation ?? ''} ${classNames.get(row.classId) ?? ''}`
        .toLocaleLowerCase()
        .includes(query);
    })
    .sort((a, b) => priority(a) - priority(b));
}

/** "−0:08" / "+0:08"; negative means faster than the baseline. */
export function formatDifference(seconds: number): string {
  const sign = seconds > 0 ? '+' : seconds < 0 ? '−' : '±';
  return `${sign}${formatSecondsToTime(Math.abs(seconds))}`;
}
