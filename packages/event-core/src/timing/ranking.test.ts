import { describe, expect, it } from 'vitest';

import type { ResultStatus } from './model.js';
import { competitionRanks, rankClass, type RankableResult } from './ranking.js';

const entry = (
  competitorId: string,
  status: ResultStatus,
  officialTimeMs: number | null
): RankableResult => ({ competitorId, status, officialTimeMs });

describe('rankClass', () => {
  it('shares the place for equal times and skips the next place (CZ 22.2)', () => {
    const ranked = rankClass([
      entry('d', 'OK', 300_000),
      entry('c', 'OK', 200_000),
      entry('a', 'OK', 100_000),
      entry('b', 'OK', 200_000),
    ]);
    expect(ranked.map(r => [r.result.competitorId, r.position, r.behindMs])).toEqual([
      ['a', 1, 0],
      ['b', 2, 100_000],
      ['c', 2, 100_000],
      ['d', 4, 200_000],
    ]);
  });

  it('can rank ties consecutively when the ruleset does not share ranks', () => {
    const ranked = rankClass([entry('b', 'OK', 100), entry('a', 'OK', 100)], {
      tiesShareRank: false,
    });
    expect(ranked.map(r => [r.result.competitorId, r.position])).toEqual([
      ['a', 1],
      ['b', 2],
    ]);
  });

  it('lists non-OK statuses after ranked entries in the documented order', () => {
    const ranked = rankClass([
      entry('dns', 'DidNotStart', null),
      entry('mp', 'MissingPunch', 90_000),
      entry('ok', 'OK', 120_000),
      entry('nc', 'NotCompeting', 80_000),
      entry('ot', 'OverTime', 500_000),
      entry('dsq', 'Disqualified', 70_000),
      entry('dnf', 'DidNotFinish', null),
      entry('run', 'Active', null),
      entry('ina', 'Inactive', null),
      entry('ok-no-time', 'OK', null),
    ]);
    expect(ranked.map(r => [r.result.competitorId, r.position])).toEqual([
      ['ok', 1],
      ['ok-no-time', null],
      ['nc', null],
      ['ot', null],
      ['mp', null],
      ['dsq', null],
      ['dnf', null],
      ['run', null],
      ['dns', null],
      ['ina', null],
    ]);
    expect(ranked.filter(r => r.position === null).every(r => r.behindMs === null)).toBe(true);
  });

  it('returns an empty list for an empty class', () => {
    expect(rankClass([])).toEqual([]);
  });
});

describe('competitionRanks', () => {
  it('produces standard competition ranking', () => {
    expect(competitionRanks([1, 2, 2, 2, 5], true)).toEqual([1, 2, 2, 2, 5]);
    expect(competitionRanks([1, 1, 3], false)).toEqual([1, 2, 3]);
  });
});

describe('rankClass with event precision', () => {
  const ok = (competitorId: string, officialTimeMs: number) => ({
    competitorId,
    status: 'OK' as const,
    officialTimeMs,
  });
  const results = [ok('a', 61_230), ok('b', 61_280), ok('c', 61_900), ok('d', 62_010)];

  it.each([
    [1000, [1, 1, 1, 4]],
    [100, [1, 1, 3, 4]],
    [10, [1, 2, 3, 4]],
  ])('ties at %i ms precision', (precisionMs, places) => {
    const ranked = rankClass(results, { precisionMs });
    expect(ranked.map(entry => entry.position)).toEqual(places);
  });

  it('rejects a non-positive precision', () => {
    expect(() => rankClass(results, { precisionMs: 0 })).toThrow(RangeError);
  });
});
