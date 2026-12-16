import { describe, expect, it } from 'vitest';
import { compareSplits, type ClassRun } from '../split-standings.js';

const run = (time: number, ...splits: Array<[number, number | null]>): ClassRun => ({
  time,
  splits: splits.map(([controlCode, value]) => ({ controlCode, time: value })),
});
const own = (officialTimeMs: number | null, ...splits: Array<[number, number | null]>) => ({
  officialTimeMs,
  splits: splits.map(([controlCode, cumulativeMs]) => ({ controlCode, cumulativeMs })),
});

describe('compareSplits', () => {
  it('gives places and losses per leg, per split and on the finish leg', () => {
    const result = compareSplits(own(100_000, [31, 30_000], [32, 70_000]), [
      run(90, [31, 20], [32, 65]),
      run(120, [31, 40], [32, 75]),
    ]);
    expect(result.splits).toEqual([
      { place: 2, legPlace: 2, legLossMs: 10_000 },
      { place: 2, legPlace: 2, legLossMs: 5_000 },
    ]);
    // 30 s to the finish against 25 s and 45 s.
    expect(result.finish).toEqual({ legMs: 30_000, legPlace: 2, legLossMs: 5_000 });
    expect(result.lossToBestSplitsMs).toBe(20_000);
  });

  it('ranks the first finisher of the class first without a loss', () => {
    const result = compareSplits(own(60_000, [31, 60_000 / 2]), []);
    expect(result.splits).toEqual([{ place: 1, legPlace: 1, legLossMs: 0 }]);
    expect(result.lossToBestSplitsMs).toBe(0);
  });

  it('shares a place on equal times and counts whole seconds', () => {
    const result = compareSplits(own(60_900, [31, 30_900]), [run(60, [31, 30])]);
    expect(result.splits[0]).toEqual({ place: 1, legPlace: 1, legLossMs: 0 });
    expect(result.finish?.legLossMs).toBe(0);
  });

  it('gives no place to a missing control, nor to the leg after it', () => {
    const result = compareSplits(own(90_000, [31, 20_000], [32, null], [33, 60_000]), [
      run(80, [31, 20], [32, 40], [33, 50]),
    ]);
    expect(result.splits[1]).toEqual({ place: null, legPlace: null, legLossMs: null });
    expect(result.splits[2]).toEqual({ place: 2, legPlace: null, legLossMs: null });
    expect(result.lossToBestSplitsMs).toBeNull();
  });

  it('compares another course variant only on the same legs', () => {
    const result = compareSplits(own(100_000, [31, 30_000], [32, 60_000], [40, 80_000]), [
      run(70, [31, 20], [35, 30], [40, 50]),
    ]);
    expect(result.splits.map((split) => split.legPlace)).toEqual([2, 1, 1]);
    // After the variant the cumulative times are not comparable.
    expect(result.splits.map((split) => split.place)).toEqual([2, 1, 1]);
    expect(result.finish?.legPlace).toBe(1);
  });

  it('ignores partial radio splits and unusable times', () => {
    const result = compareSplits(own(100_000, [31, 30_000], [32, 60_000]), [
      run(90, [31, 25]),
      run(95, [31, 50], [32, 40]),
    ]);
    expect(result.splits.map((split) => split.legPlace)).toEqual([2, 1]);
  });

  it('works without a course, a finish or any split', () => {
    expect(compareSplits(own(null, [31, 10_000]), []).finish).toBeNull();
    expect(compareSplits(own(50_000), [run(40)]).finish).toEqual({
      legMs: 50_000,
      legPlace: 2,
      legLossMs: 10_000,
    });
  });
});
