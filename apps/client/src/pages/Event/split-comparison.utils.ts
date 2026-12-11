import { formatSecondsToTime } from '@/lib/date';
import { getLegTime } from './split-results.utils';

/** Start pseudo-code used as the origin of the first leg. */
export const START_CODE = 'S';
/** Finish pseudo-code used as the target of the finish leg. */
export const FINISH_CODE = 'F';

export interface ComparableRunner {
  id: string;
  firstname: string;
  lastname: string;
  time?: number | undefined;
  splits: readonly { controlCode: string; time: number }[];
}

/**
 * What a split cell measures: the leg ending at split `index`, the cumulative
 * time at split `index`, the finish leg (last control to finish) or the
 * finish time itself.
 */
export type SplitMeasure =
  | { kind: 'leg'; index: number }
  | { kind: 'cumulative'; index: number }
  | { kind: 'final' }
  | { kind: 'finish' };

export interface FavoriteComparison {
  id: string;
  name: string;
  /** Hovered runner minus favourite: positive is a loss, negative a lead. */
  diff: number;
}

/** "+0:12" for a loss, "−0:05" for a lead, "0:00" when equal. */
export function formatTimeDiff(seconds: number): string {
  if (seconds === 0) return formatSecondsToTime(0);
  return `${seconds > 0 ? '+' : '−'}${formatSecondsToTime(Math.abs(seconds))}`;
}

const isTime = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const legFrom = (runner: ComparableRunner, index: number) =>
  index === 0 ? START_CODE : runner.splits[index - 1]?.controlCode;

/** Final leg time from the last recorded control to the finish. */
export function getFinalLegTime(runner: ComparableRunner): number | null {
  const last = runner.splits.at(-1)?.time;
  return isTime(last) && last > 0 && isTime(runner.time) && runner.time > 0
    ? runner.time - last
    : null;
}

/** The time a cell shows for a runner, or null when it is not available. */
export function getMeasureTime(
  runner: ComparableRunner,
  measure: SplitMeasure
): number | null {
  if (measure.kind === 'final') return getFinalLegTime(runner);
  if (measure.kind === 'finish') {
    return isTime(runner.time) && runner.time > 0 ? runner.time : null;
  }
  if (measure.kind === 'cumulative') {
    const time = runner.splits[measure.index]?.time;
    return isTime(time) && time > 0 ? time : null;
  }
  const time = getLegTime(runner.splits, measure.index);
  return isTime(time) && time > 0 ? time : null;
}

/**
 * The same measure in another runner's splits, matched by course rather than
 * by column: a leg needs the same pair of controls (wherever it lies in the
 * other runner's sequence), a cumulative time the same controls up to and
 * including this one, and the finish leg the same last control.
 */
export function getMatchingTime(
  reference: ComparableRunner,
  other: ComparableRunner,
  measure: SplitMeasure
): number | null {
  // Finish times of one class are always comparable.
  if (measure.kind === 'finish') return getMeasureTime(other, measure);
  if (measure.kind === 'final') {
    const code = reference.splits.at(-1)?.controlCode;
    return code !== undefined && other.splits.at(-1)?.controlCode === code
      ? getFinalLegTime(other)
      : null;
  }

  const { index } = measure;
  const to = reference.splits[index]?.controlCode;
  if (to === undefined) return null;

  if (measure.kind === 'cumulative') {
    for (let i = 0; i <= index; i += 1) {
      if (other.splits[i]?.controlCode !== reference.splits[i]?.controlCode) {
        return null;
      }
    }
    return getMeasureTime(other, measure);
  }

  const from = legFrom(reference, index);
  for (let i = 0; i < other.splits.length; i += 1) {
    if (other.splits[i]?.controlCode === to && legFrom(other, i) === from) {
      return getMeasureTime(other, { kind: 'leg', index: i });
    }
  }
  return null;
}

/**
 * Loss or lead of `reference` against each favourite that ran the same
 * measure, closest first. The reference runner itself is skipped.
 */
export function compareWithFavorites(
  reference: ComparableRunner,
  favorites: readonly ComparableRunner[],
  measure: SplitMeasure,
  limit = 8
): FavoriteComparison[] {
  const own = getMeasureTime(reference, measure);
  if (own === null) return [];

  return favorites
    .filter(favorite => favorite.id !== reference.id)
    .flatMap(favorite => {
      const time = getMatchingTime(reference, favorite, measure);
      return time === null
        ? []
        : [
            {
              id: favorite.id,
              name: `${favorite.lastname} ${favorite.firstname}`.trim(),
              diff: own - time,
            },
          ];
    })
    .sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff))
    .slice(0, limit);
}

/**
 * Gap between the best and the second-best time, used for "ahead of the next"
 * on the fastest leg or the leader. Null when nobody else has a time.
 */
export function getLeadOverNext(times: readonly number[]): number | null {
  const sorted = [...times].filter(isTime).sort((a, b) => a - b);
  return sorted.length > 1 ? sorted[1]! - sorted[0]! : null;
}
