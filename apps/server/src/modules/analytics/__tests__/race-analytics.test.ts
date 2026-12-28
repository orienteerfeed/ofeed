import { describe, expect, it } from 'vitest';
import {
  analyzePerformance,
  buildLegReferences,
  classStatistics,
  compareLegs,
  legsOf,
  median,
  rankOf,
  type AnalyticsCompetitor,
} from '../race-analytics.js';

const runner = (
  id: number,
  splits: Array<[number, number | null]>,
  time: number | null,
  status = 'OK',
): AnalyticsCompetitor => ({
  id,
  name: `R${id}`,
  status,
  time,
  splits: splits.map(([controlCode, t]) => ({ controlCode, time: t })),
});

describe('race analytics', () => {
  it('builds legs keyed by control pair and occurrence', () => {
    const legs = legsOf(
      runner(
        1,
        [
          [31, 60],
          [32, 150],
          [31, 200],
          [32, 260],
        ],
        300,
      ),
    );
    expect(legs.map((leg) => leg.key)).toEqual([
      'S>31#1',
      '31>32#1',
      '32>31#1',
      '31>32#2',
      '32>F#1',
    ]);
    expect(legs.map((leg) => leg.duration)).toEqual([60, 90, 50, 60, 40]);
  });

  it('orders splits stored out of order by their time', () => {
    const legs = legsOf(
      runner(
        1,
        [
          [32, 120],
          [31, 60],
        ],
        180,
      ),
    );
    expect(legs.map((leg) => leg.key)).toEqual(['S>31#1', '31>32#1', '32>F#1']);
    expect(legs.map((leg) => leg.duration)).toEqual([60, 60, 60]);
  });

  it('keeps a split without time at its stored position while ordering the others', () => {
    const legs = legsOf(
      runner(
        1,
        [
          [33, 200],
          [32, null],
          [31, 60],
        ],
        260,
      ),
    );
    expect(legs.map((leg) => leg.key)).toEqual(['S>31#1', '31>32#1', '32>33#1', '33>F#1']);
    expect(legs.map((leg) => leg.duration)).toEqual([60, null, null, 60]);
  });

  it('marks legs with a missing punch as incomplete instead of inventing times', () => {
    const legs = legsOf(
      runner(
        1,
        [
          [31, 60],
          [32, null],
          [33, 200],
        ],
        260,
        'MissingPunch',
      ),
    );
    expect(legs.map((leg) => leg.duration)).toEqual([60, null, null, 60]);
  });

  it('uses standard competition ranking and medians', () => {
    expect(rankOf(10, [10, 10, 12])).toBe(1);
    expect(rankOf(12, [10, 10, 12])).toBe(3);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
  });

  it('estimates losses against the runner’s own pace and the theoretical best', () => {
    const field = [
      runner(
        1,
        [
          [31, 60],
          [32, 120],
        ],
        180,
      ),
      runner(
        2,
        [
          [31, 66],
          [32, 132],
        ],
        198,
      ),
      runner(
        3,
        [
          [31, 63],
          [32, 186],
        ],
        249,
      ), // big loss on 31>32
      runner(
        4,
        [
          [31, 70],
          [32, 140],
        ],
        210,
      ),
    ];
    const references = buildLegReferences(field);
    const result = analyzePerformance(field[2]!, references);
    expect(result.theoreticalBest).toBe(180);
    expect(result.legs[1]!.estimatedLoss).toBeGreaterThan(40);
    expect(result.legs[0]!.estimatedLoss).toBeLessThan(5);
    expect(result.timeWithoutLosses).toBe(249 - (result.totalEstimatedLoss ?? 0));
    expect(result.completeness).toMatchObject({ legs: 3, legsWithTime: 3, classified: true });
  });

  it('excludes non-classified runners from references and needs 3 samples for losses', () => {
    const field = [
      runner(1, [[31, 10]], 20, 'Disqualified'),
      runner(2, [[31, 60]], 120),
      runner(3, [[31, 70]], 130),
    ];
    const references = buildLegReferences(field);
    expect(references.get('S>31#1')!.best).toBe(60);
    expect(references.get('S>31#1')!.sampleSize).toBe(2);
    expect(analyzePerformance(field[1]!, references).legs[0]!.estimatedLoss).toBeNull();
  });

  it('compares forked courses only on shared legs', () => {
    const a = runner(
      1,
      [
        [31, 60],
        [33, 120],
        [40, 200],
      ],
      240,
    );
    const b = runner(
      2,
      [
        [32, 70],
        [33, 130],
        [40, 190],
      ],
      230,
    );
    const comparison = compareLegs([a, b]);
    expect(comparison.common.map((leg) => `${leg.from}>${leg.to}`)).toEqual(['33>40', '40>F']);
    expect(comparison.notComparable).toBe(2);
    expect(comparison.common[0]!.fastestCompetitorId).toBe(2);
  });

  it('class statistics omit times when the result mode hides them', () => {
    const results = [
      { status: 'OK', time: 100 },
      { status: 'OK', time: 120 },
      { status: 'MissingPunch', time: 90 },
      { status: 'DidNotStart', time: null },
    ];
    expect(classStatistics(results, true)).toMatchObject({
      starters: 3,
      classified: 2,
      winningTime: 100,
      medianTime: 110,
    });
    expect(classStatistics(results, false)).toMatchObject({
      winningTime: null,
      medianTime: null,
      meanTime: null,
    });
  });
});
