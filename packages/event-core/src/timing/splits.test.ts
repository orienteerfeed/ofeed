import { describe, expect, it } from 'vitest';

import type { PositionMatch } from './course.js';
import { analyzeClassSplits, computeFinishLeg, computeSplits, type SplitTime } from './splits.js';

const match = (position: number, controlCode: number, timeMs: number | null): PositionMatch => ({
  position,
  controlCode,
  elementIndex: position - 1,
  state: timeMs === null ? 'MISSING' : 'MATCHED',
  punchIndex: timeMs === null ? null : position - 1,
  timeMs,
});

describe('computeSplits', () => {
  it('computes leg and cumulative times from the start', () => {
    const splits = computeSplits(1_000, [match(1, 31, 61_000), match(2, 32, 181_000)]);
    expect(splits).toEqual([
      { position: 1, controlCode: 31, punchTimeMs: 61_000, legMs: 60_000, cumulativeMs: 60_000 },
      { position: 2, controlCode: 32, punchTimeMs: 181_000, legMs: 120_000, cumulativeMs: 180_000 },
    ]);
    expect(computeFinishLeg(1_000, splits, 241_000)).toBe(60_000);
    expect(computeFinishLeg(1_000, [], 241_000)).toBe(240_000);
  });

  it('nulls both legs adjacent to a missing punch', () => {
    const splits = computeSplits(0, [
      match(1, 31, 60_000),
      match(2, 32, null),
      match(3, 33, 200_000),
    ]);
    expect(splits.map(s => s.legMs)).toEqual([60_000, null, null]);
    expect(splits.map(s => s.cumulativeMs)).toEqual([60_000, null, 200_000]);
    expect(computeFinishLeg(0, computeSplits(0, [match(1, 31, null)]), 100_000)).toBeNull();
  });

  it('returns null legs without a start', () => {
    expect(computeSplits(null, [match(1, 31, 60_000)])[0]?.legMs).toBeNull();
  });
});

describe('analyzeClassSplits', () => {
  const splitsOf = (legs: (readonly [number, number | null])[]): SplitTime[] => {
    let cumulative = 0;
    return legs.map(([code, leg], index) => {
      if (leg !== null) cumulative += leg;
      return {
        position: index + 1,
        controlCode: code,
        punchTimeMs: leg === null ? null : cumulative,
        legMs: leg,
        cumulativeMs: leg === null ? null : cumulative,
      };
    });
  };

  it('ranks legs with shared ties, truncation and behind-best', () => {
    const analysis = analyzeClassSplits(
      [
        {
          competitorId: 'a',
          splits: splitsOf([
            [31, 60_400],
            [32, 90_000],
          ]),
          finishLegMs: 20_000,
        },
        {
          competitorId: 'b',
          splits: splitsOf([
            [31, 60_900],
            [32, null],
          ]),
          finishLegMs: 15_000,
        },
        {
          competitorId: 'c',
          splits: splitsOf([
            [31, 70_000],
            [32, 80_000],
          ]),
        },
      ],
      1000
    );
    const legs = (id: string) =>
      analysis
        .find(item => item.competitorId === id)
        ?.legs.map(leg => [leg.legKey, leg.legRank, leg.legBehindMs]);
    expect(legs('a')).toEqual([
      ['1:S-31', 1, 0],
      ['2:31-32', 2, 10_000],
      ['3:32-F', 2, 5_000],
    ]);
    // 60.9 s truncates to 60 s → tie with a.
    expect(legs('b')).toEqual([
      ['1:S-31', 1, 0],
      ['2:31-32', null, null],
      ['3:32-F', 1, 0],
    ]);
    expect(legs('c')).toEqual([
      ['1:S-31', 3, 10_000],
      ['2:31-32', 1, 0],
    ]);
  });

  it('does not compare legs of different forks', () => {
    const analysis = analyzeClassSplits(
      [
        {
          competitorId: 'a',
          splits: splitsOf([
            [31, 60_000],
            [32, 60_000],
          ]),
        },
        {
          competitorId: 'b',
          splits: splitsOf([
            [31, 70_000],
            [33, 50_000],
          ]),
        },
      ],
      1000
    );
    expect(analysis[0]?.legs[1]).toMatchObject({ legKey: '2:31-32', legRank: 1 });
    expect(analysis[1]?.legs[1]).toMatchObject({ legKey: '2:31-33', legRank: 1 });
    expect(analysis[1]?.legs[0]).toMatchObject({ legRank: 2, legBehindMs: 10_000 });
  });
});
