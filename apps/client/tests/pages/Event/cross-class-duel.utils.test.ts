import {
  eligibleFavorites,
  filterCandidates,
  formatDifference,
  MAX_CROSS_CLASS_OTHERS,
  toggleCompetitor,
} from '@/pages/Event/cross-class-duel.utils';
import { describe, expect, it } from 'vitest';

const person = (id: number, classId: number) => ({
  id,
  classId,
  firstname: 'Jan',
  lastname: `Runner ${id}`,
  organisation: null,
});
const candidates = {
  classes: [
    { id: 1, name: 'H21', accessible: true, sharedLegs: 8 },
    { id: 2, name: 'D21', accessible: true, sharedLegs: 3 },
    { id: 3, name: 'H12', accessible: true, sharedLegs: 0 },
    { id: 4, name: 'H35', accessible: true, sharedLegs: null },
  ],
  competitors: [1, 2, 3, 4, 5].map(id => person(id, [1, 2, 3, 4, 1][id - 1]!)),
};

describe('cross-class duel selection', () => {
  it('prefers favorites with the most shared legs and skips those with none', () => {
    expect(eligibleFavorites(candidates, new Set([1, 2, 3, 4, 5]), 1)).toEqual([
      5, 2, 4,
    ]);
  });

  it('never exceeds the limit or duplicates a competitor', () => {
    const full = Array.from({ length: MAX_CROSS_CLASS_OTHERS }, (_, i) => i);
    expect(toggleCompetitor(full, 99)).toEqual(full);
    expect(toggleCompetitor([2, 3], 2)).toEqual([3]);
    expect(toggleCompetitor([2], 3)).toEqual([2, 3]);
  });

  it('filters by class name and pins reference, own entry and favorites', () => {
    const options = {
      favoriteIds: new Set([4]),
      ownIds: [3],
      referenceId: 5,
      search: '',
      filter: 'all' as const,
    };
    expect(filterCandidates(candidates, options).map(row => row.id)).toEqual([
      5, 3, 4, 1, 2,
    ]);
    expect(
      filterCandidates(candidates, { ...options, search: 'd21' }).map(
        row => row.id
      )
    ).toEqual([2]);
    expect(
      filterCandidates(candidates, { ...options, filter: 'mine' }).map(
        row => row.id
      )
    ).toEqual([3]);
  });

  it('signs differences from the competitor’s point of view', () => {
    expect(formatDifference(-8)).toBe('−0:08');
    expect(formatDifference(75)).toBe('+1:15');
    expect(formatDifference(0)).toBe('±0:00');
  });
});
