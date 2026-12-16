import type { ReadoutSplit } from './readout-result.js';

/** Place and time lost of one leg against the OK results of the class. */
export interface LegStanding {
  /** Place by the leg time; null without a comparable leg time. */
  legPlace: number | null;
  /** Time lost to the best leg of the class (0 for the best). */
  legLossMs: number | null;
}

export interface SplitStanding extends LegStanding {
  /** Place by the time from the start to this control. */
  place: number | null;
}

export interface ClassRun {
  /** Official time in whole seconds. */
  time: number;
  /** Cumulative control times in whole seconds, in course order. */
  splits: ReadonlyArray<{ controlCode: number; time: number | null }>;
}

export interface SplitStandings {
  splits: SplitStanding[];
  /** Last control to the finish. */
  finish: (LegStanding & { legMs: number }) | null;
  /** Sum of the time lost on all legs; null when a leg has no loss. */
  lossToBestSplitsMs: number | null;
}

const seconds = (ms: number | null): number | null => (ms === null ? null : Math.floor(ms / 1000));

const placeOf = (own: number, others: number[]): number =>
  1 + others.filter((other) => other < own).length;

function legStanding(own: number | null, others: number[]): LegStanding {
  if (own === null) return { legPlace: null, legLossMs: null };
  return {
    legPlace: placeOf(own, others),
    legLossMs: (own - Math.min(own, ...others)) * 1000,
  };
}

/** Leg `index` (from the previous control, or the start) in whole seconds. */
function legTime(
  times: ReadonlyArray<{ time: number | null } | undefined>,
  index: number,
): number | null {
  const end = times[index]?.time ?? null;
  const start = index === 0 ? 0 : (times[index - 1]?.time ?? null);
  return end === null || start === null || end < start ? null : end - start;
}

/**
 * Compares a run with the OK results of its class, as the split receipts of
 * QuickEvent and MeOS do. Whole seconds are used throughout, so the printed
 * legs add up to the printed split times. Runs on another course variant are
 * compared only where the controls are the same.
 */
export function compareSplits(
  own: {
    splits: ReadonlyArray<Pick<ReadoutSplit, 'controlCode' | 'cumulativeMs'>>;
    officialTimeMs: number | null;
  },
  runs: readonly ClassRun[],
): SplitStandings {
  const ownTimes = own.splits.map((split) => ({
    controlCode: split.controlCode,
    time: seconds(split.cumulativeMs),
  }));
  /** Controls each run shares with the own course from the start on. */
  const shared = runs.map((run) => {
    const differs = ownTimes.findIndex(
      (split, index) => run.splits[index]?.controlCode !== split.controlCode,
    );
    return differs === -1 ? ownTimes.length : differs;
  });

  const splits = ownTimes.map((split, index): SplitStanding => {
    const legs: number[] = [];
    const cumulative: number[] = [];
    runs.forEach((run, runIndex) => {
      const sameLeg =
        run.splits[index]?.controlCode === split.controlCode &&
        (index === 0 || run.splits[index - 1]?.controlCode === ownTimes[index - 1]?.controlCode);
      const leg = sameLeg ? legTime(run.splits, index) : null;
      if (leg !== null) legs.push(leg);
      const time = run.splits[index]?.time ?? null;
      if (time !== null && (shared[runIndex] ?? 0) > index) cumulative.push(time);
    });
    return {
      ...legStanding(legTime(ownTimes, index), legs),
      place: split.time === null ? null : placeOf(split.time, cumulative),
    };
  });

  const total = seconds(own.officialTimeMs);
  const finishLeg = (
    times: ReadonlyArray<{ controlCode: number; time: number | null }>,
    time: number | null,
  ): number | null => legTime([...times, { time }], times.length);
  const ownFinish = finishLeg(ownTimes, total);
  const finishLegs = runs
    .filter((run) => run.splits.at(-1)?.controlCode === ownTimes.at(-1)?.controlCode)
    .map((run) => finishLeg(run.splits, run.time))
    .filter((leg): leg is number => leg !== null);
  const finish =
    ownFinish === null ? null : { legMs: ownFinish * 1000, ...legStanding(ownFinish, finishLegs) };

  const losses = [...splits.map((split) => split.legLossMs), finish?.legLossMs ?? null];
  return {
    splits,
    finish,
    lossToBestSplitsMs: losses.some((loss) => loss === null)
      ? null
      : losses.reduce<number>((sum, loss) => sum + (loss ?? 0), 0),
  };
}
