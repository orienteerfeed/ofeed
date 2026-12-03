import { describe, expect, it } from 'vitest';
import { buildSplitDuel } from '@/pages/Event/split-duel.utils';

function runner(
  times: Array<number | null>,
  time: number,
  codes = ['31', '32', '31']
) {
  return {
    status: 'OK',
    time,
    splits: times.map((time, index) => ({ controlCode: codes[index]!, time })),
  };
}

describe('split duel', () => {
  it('compares leg durations, ties and the largest proportional loss', () => {
    const legs = buildSplitDuel([
      runner([60, 120, 180], 240),
      runner([60, 150, 225], 285),
      runner([66, 126, 186], 246),
    ]);

    expect(legs.map(leg => leg.controlCode)).toEqual(['31', '32', '31', null]);
    expect(legs[0]?.cells.map(cell => cell.loss)).toEqual([0, 0, 0.1]);
    expect(legs[1]?.cells[1]).toEqual({
      time: 90,
      rank: 3,
      cumulativeTime: 150,
      cumulativeRank: 3,
      loss: 0.5,
      largestLoss: true,
    });
    expect(legs[2]?.cells[1]).toEqual({
      time: 75,
      rank: 3,
      cumulativeTime: 225,
      cumulativeRank: 3,
      loss: 0.25,
      largestLoss: false,
    });
    expect(legs[3]?.cells.map(cell => cell.time)).toEqual([60, 60, 60]);
    expect(legs[3]?.cells.map(cell => cell.rank)).toEqual([1, 1, 1]);
    expect(legs[3]?.cells.map(cell => cell.cumulativeTime)).toEqual([
      240, 285, 246,
    ]);
    expect(legs[3]?.cells.map(cell => cell.cumulativeRank)).toEqual([1, 3, 2]);
  });

  it('leaves missing or mismatched legs unranked and ignores partial finishes', () => {
    const legs = buildSplitDuel(
      [
        runner([10, 20, 30], 40),
        runner([10, 20, 30], 40, ['31', '39', '31']),
        runner([10, null], 40),
      ],
      ['31', '32', '31']
    );

    expect(legs[1]?.cells.map(cell => cell.time)).toEqual([10, null, null]);
    expect(legs[2]?.cells.map(cell => cell.loss)).toEqual([null, null, null]);
    expect(legs[2]?.cells[1]).toMatchObject({
      time: null,
      rank: undefined,
      cumulativeTime: 30,
      cumulativeRank: 1,
    });
    expect(legs[3]?.cells.map(cell => cell.time)).toEqual([10, 10, null]);
  });

  it('keeps a uniformly slower runner neutral for unusual losses', () => {
    const legs = buildSplitDuel([
      runner([10, 20, 30], 40),
      runner([20, 40, 60], 80),
    ]);
    expect(
      legs.every(leg => leg.cells[1]?.loss === 1 && !leg.cells[1]?.largestLoss)
    ).toBe(true);
  });
});
