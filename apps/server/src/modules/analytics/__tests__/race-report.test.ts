import { describe, expect, it } from 'vitest';

import { hasCourseVariants, legsOf, type AnalyticsCompetitor } from '../race-analytics.js';
import { analyzeRaceReport } from '../race-report.js';

const runner = (
  id: number,
  times: Array<number | null>,
  time: number | null,
  status = 'OK',
  codes: number[] = [31, 32, 33],
): AnalyticsCompetitor => ({
  id,
  name: `R${id}`,
  status,
  time,
  splits: times.map((value, index) => ({ controlCode: codes[index]!, time: value })),
});

const field = [
  runner(1, [60, 120, 180], 240),
  runner(2, [66, 132, 198], 264),
  runner(3, [62, 180, 242], 302),
  runner(4, [70, 140, 210], 280),
];

describe('race report analysis', () => {
  it('highlights the largest losses with their share and builds insights', () => {
    const report = analyzeRaceReport(field[2]!, field, { position: 4, rankedCount: 4 });
    expect(report.topLossLegs[0]).toBe(2);
    expect(report.legs[1]!.lossShare).toBeGreaterThan(90);
    expect(report.summary.timeWithoutLosses).toBe(302 - report.summary.totalEstimatedLoss!);
    expect(report.strongestLegs.length).toBeGreaterThan(0);
    expect(report.insights.map((insight) => insight.code)).toContain('STRONGEST_LEG');
    expect(report.legs.at(-1)).toMatchObject({ position: 4, positionCount: 4 });
  });

  it('reports positions gained over the final part of the race', () => {
    const climber = runner(5, [90, 180, 200], 250);
    const report = analyzeRaceReport(climber, [...field, climber], {
      position: 2,
      rankedCount: 5,
    });
    expect(report.insights).toContainEqual(
      expect.objectContaining({ code: 'POSITIONS_GAINED', control: '33' }),
    );
  });

  it('keeps totals unavailable with a reason instead of zero', () => {
    const incomplete = runner(3, [62, null, 242], 302, 'MissingPunch');
    const report = analyzeRaceReport(incomplete, field, { position: null, rankedCount: 4 });
    expect(report.summary).toMatchObject({
      totalEstimatedLoss: null,
      timeWithoutLosses: null,
      lossReason: 'INCOMPLETE_SPLITS',
      adjustedTimeReason: 'NOT_CLASSIFIED',
    });
    expect(report.legs.every((leg) => leg.lossShare === null && leg.position === null)).toBe(true);
  });

  it('needs a sufficient sample for losses and theoretical best', () => {
    const report = analyzeRaceReport(field[0]!, field.slice(0, 2), {
      position: 1,
      rankedCount: 2,
    });
    expect(report.summary).toMatchObject({
      totalEstimatedLoss: null,
      theoreticalBest: null,
      lossReason: 'INSUFFICIENT_SAMPLE',
    });
    expect(report.strongestLegs).toEqual([]);
    expect(report.insights).toEqual([]);
  });

  it('withholds intermediate positions on forked courses but not for missing controls', () => {
    const forked = [...field, runner(6, [61, 121, 181], 241, 'OK', [31, 41, 33])];
    expect(hasCourseVariants(forked)).toBe(true);
    const report = analyzeRaceReport(forked[0]!, forked, { position: 1, rankedCount: 5 });
    expect(report.progressionReason).toBe('FORKED_COURSE');
    expect(report.legs.slice(0, -1).map((leg) => leg.position)).toEqual([null, null, null]);
    expect(report.legs.at(-1)!.position).toBe(1);

    expect(hasCourseVariants([...field, runner(7, [60, 180], 240, 'OK', [31, 33])])).toBe(false);
  });

  it('keeps a competitor with a missing split in the ranking at later controls', () => {
    const lost = runner(5, [50, 170], 230, 'OK', [31, 33]);
    const all = [...field, lost];
    const last = (entry: AnalyticsCompetitor) =>
      analyzeRaceReport(entry, all, { position: 1, rankedCount: 5 }).legs.at(-2)!;
    expect(last(lost)).toMatchObject({ to: '33', position: 1, positionCount: 5 });
    expect(last(field[0]!)).toMatchObject({ to: '33', position: 2, positionCount: 5 });
  });

  it('does not rank a repeated control for a competitor missing one of its visits', () => {
    const loop = (id: number, times: number[], codes: number[]) =>
      runner(id, times, 400, 'OK', codes);
    const all = [
      loop(1, [60, 120, 180], [31, 32, 31]),
      loop(2, [66, 132, 198], [31, 32, 31]),
      loop(3, [125, 185], [32, 31]),
    ];
    const report = analyzeRaceReport(all[2]!, all, { position: 3, rankedCount: 3 });
    expect(report.legs[1]).toMatchObject({ to: '31', position: null });
  });

  it('ranks a repeated control by each runner’s own visit, whatever the input order', () => {
    const lap = (id: number, times: number[], codes: number[]) =>
      runner(id, times, 500, 'OK', codes);
    // Lacks the first loop, so its leg 32>33 ends at what looks like the first visit.
    const incomplete = lap(1, [200, 260], [32, 33]);
    const complete = [
      lap(2, [60, 120, 190, 250], [31, 33, 32, 33]),
      lap(3, [66, 132, 210, 280], [31, 33, 32, 33]),
    ];
    for (const all of [
      [incomplete, ...complete],
      [...complete, incomplete],
    ]) {
      const report = analyzeRaceReport(complete[0]!, all, { position: 1, rankedCount: 3 });
      expect(report.legs[3]).toMatchObject({ to: '33', position: 1, positionCount: 2 });
    }
  });

  it('treats a zero-length leg as invalid timing, not as a best time', () => {
    expect(legsOf(runner(1, [60, 60, 180], 240))[1]!.duration).toBeNull();
  });
});
