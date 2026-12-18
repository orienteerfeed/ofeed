import { describe, expect, it } from 'vitest';
import {
  compareWithFavorites,
  formatTimeDiff,
  getFinalLegTime,
  getLeadOverNext,
  getMatchingTime,
  getMeasureTime,
  type ComparableRunner,
} from '../../../src/pages/Event/split-comparison.utils';

const runner = (
  id: string,
  splits: Array<[string, number]>,
  time?: number
): ComparableRunner => ({
  id,
  firstname: 'Jan',
  lastname: `Runner${id}`,
  time,
  splits: splits.map(([controlCode, t]) => ({ controlCode, time: t })),
});

const me = runner(
  '1',
  [
    ['31', 60],
    ['32', 150],
    ['33', 200],
  ],
  260
);

describe('formatTimeDiff', () => {
  it('signs losses and leads', () => {
    expect(formatTimeDiff(12)).toBe('+0:12');
    expect(formatTimeDiff(-65)).toBe('−1:05');
    expect(formatTimeDiff(0)).toBe('0:00');
  });
});

describe('getMeasureTime', () => {
  it('reads leg, cumulative and finish-leg times', () => {
    expect(getMeasureTime(me, { kind: 'leg', index: 1 })).toBe(90);
    expect(getMeasureTime(me, { kind: 'cumulative', index: 1 })).toBe(150);
    expect(getMeasureTime(me, { kind: 'final' })).toBe(60);
    expect(getFinalLegTime(runner('x', [['31', 60]]))).toBeNull();
  });
});

describe('getMatchingTime', () => {
  it('matches a leg by its pair of controls, not by column', () => {
    const forked = runner('2', [
      ['34', 50],
      ['32', 120],
      ['33', 180],
    ]);
    // 32 -> 33 is run by both, at the same index.
    expect(getMatchingTime(me, forked, { kind: 'leg', index: 2 })).toBe(60);
    // 31 -> 32 is not run by the forked runner (34 -> 32 instead).
    expect(getMatchingTime(me, forked, { kind: 'leg', index: 1 })).toBeNull();
    // Cumulative needs the same controls from the start.
    expect(
      getMatchingTime(me, forked, { kind: 'cumulative', index: 2 })
    ).toBeNull();
  });

  it('finds the same leg at a different index', () => {
    const shifted = runner('3', [
      ['40', 30],
      ['32', 100],
      ['33', 160],
    ]);
    const reference = runner('4', [
      ['32', 70],
      ['33', 125],
    ]);
    expect(getMatchingTime(reference, shifted, { kind: 'leg', index: 1 })).toBe(
      60
    );
  });

  it('requires the same last control for the finish leg', () => {
    const other = runner(
      '5',
      [
        ['31', 70],
        ['32', 160],
        ['33', 215],
      ],
      265
    );
    expect(getMatchingTime(me, other, { kind: 'final' })).toBe(50);
    const otherEnd = runner('6', [['34', 100]], 150);
    expect(getMatchingTime(me, otherEnd, { kind: 'final' })).toBeNull();
  });
});

describe('compareWithFavorites', () => {
  it('returns loss or lead against favourites, closest first, without self', () => {
    const faster = runner('7', [
      ['31', 50],
      ['32', 130],
      ['33', 175],
    ]);
    const slower = runner('8', [
      ['31', 90],
      ['32', 200],
      ['33', 260],
    ]);
    const result = compareWithFavorites(me, [me, slower, faster], {
      kind: 'cumulative',
      index: 2,
    });
    expect(result).toEqual([
      { id: '7', name: 'Runner7 Jan', diff: 25 },
      { id: '8', name: 'Runner8 Jan', diff: -60 },
    ]);
  });

  it('is empty when the hovered runner has no time', () => {
    const missing = runner('9', [['31', 60]]);
    expect(compareWithFavorites(missing, [me], { kind: 'final' })).toEqual([]);
  });
});

describe('finish measure', () => {
  it('compares finish times regardless of the last control', () => {
    const other = runner('10', [['34', 100]], 250);
    expect(getMeasureTime(me, { kind: 'finish' })).toBe(260);
    expect(getMatchingTime(me, other, { kind: 'finish' })).toBe(250);
    expect(compareWithFavorites(me, [other], { kind: 'finish' })).toEqual([
      { id: '10', name: 'Runner10 Jan', diff: 10 },
    ]);
  });
});

describe('getLeadOverNext', () => {
  it('returns the gap between the best two times', () => {
    expect(getLeadOverNext([90, 60, 75])).toBe(15);
    expect(getLeadOverNext([60])).toBeNull();
  });
});
