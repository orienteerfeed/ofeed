/**
 * Shared course legs across classes (docs/specs/cross-class-duel.md).
 *
 * Unlike `legsOf`, which keys a leg by its occurrence within one class, a leg
 * here is verified against the control sequence of the competitor's course, so
 * that the same physical segment can be matched between different courses.
 * Nothing is assumed: what cannot be verified has no leg or no time.
 */
import type {
  CrossClassCell,
  CrossClassCellReason,
  CrossClassDuel,
  CrossClassIssue,
  CrossClassLeg,
  CrossClassPair,
  CrossClassPointKind,
  CrossClassSource,
  CrossClassTotal,
} from '@repo/shared';

import { inRunOrder, rankOf, type AnalyticsSplit } from './race-analytics.js';
import { controlCodeOf, numericCode, type ControlAliases } from '../course/control-codes.js';

export interface CoursePathControl {
  code: string;
  type: string;
  randomOrder: boolean;
}

export interface CrossClassRunInput {
  status: string;
  time: number | null;
  splits: readonly AnalyticsSplit[];
  /** Courses the competitor may have run, controls in course order. */
  courses: ReadonlyArray<readonly CoursePathControl[]>;
  /** Control count of the class; only used without any course. */
  controlsCount: number | null;
  startName: string | null;
  aliases?: ControlAliases;
}

export interface RunLeg {
  key: string;
  number: number;
  from: string;
  to: string;
  fromKind: CrossClassPointKind;
  toKind: CrossClassPointKind;
  duration: number | null;
  /** Recorded splits the leg was read from; tells variants apart. */
  trace: string;
}

export interface LegRun {
  source: CrossClassSource;
  legs: RunLeg[];
  /** Occurrences of every leg on the course, timed or not. */
  totals: ReadonlyMap<string, number>;
  /** Equal signatures mean identical courses. */
  signature: string;
  /** Legs of the course, including those variants disagree on. */
  courseLegs: number;
}

export type RunResult = { run: LegRun; issue: null } | { run: null; issue: CrossClassIssue };

interface PathPoint {
  kind: CrossClassPointKind;
  code: string;
  id: string;
  number: number;
  /** Compulsory passages since the previous punch point. */
  via: string[];
}

interface Path {
  points: PathPoint[];
  controls: number[];
}

/** Punch points of a course; null when the order of the run is not fixed. */
function coursePath(course: readonly CoursePathControl[], startName: string | null): Path | null {
  const points: PathPoint[] = [];
  const controls: number[] = [];
  let via: string[] = [];
  for (const row of course) {
    if (row.type === 'CROSSING_POINT' || row.type === 'END_OF_MARKED_ROUTE') {
      via.push(`X:${row.code}`);
      continue;
    }
    if (row.type === 'START') {
      const suffix = startName ? `@${startName}` : '';
      points.push({ kind: 'START', code: row.code, id: `S:${row.code}${suffix}`, number: 0, via });
    } else if (row.type === 'FINISH') {
      points.push({
        kind: 'FINISH',
        code: row.code,
        id: `F:${row.code}`,
        number: controls.length + 1,
        via,
      });
    } else {
      const code = numericCode(row.code);
      if (code === null || row.randomOrder) return null;
      controls.push(code);
      points.push({
        kind: 'CONTROL',
        code: String(code),
        id: `C:${code}`,
        number: controls.length,
        via,
      });
    }
    via = [];
  }
  return controls.length > 0 ? { points, controls } : null;
}

/** Positions of `needle` in `haystack`, matched from the left or from the right. */
function embed(needle: readonly number[], haystack: readonly number[], reverse: boolean) {
  const positions = new Array<number>(needle.length);
  let at = reverse ? haystack.length - 1 : 0;
  const step = reverse ? -1 : 1;
  for (let n = 0; n < needle.length; n += 1) {
    const i = reverse ? needle.length - 1 - n : n;
    while (at >= 0 && at < haystack.length && haystack[at] !== needle[i]) at += step;
    if (at < 0 || at >= haystack.length) return null;
    positions[i] = at;
    at += step;
  }
  return positions;
}

/** Split index of every course control; null where it is absent or ambiguous. */
function assign(controls: readonly number[], recorded: readonly number[]) {
  const early = embed(controls, recorded, false);
  if (early) {
    const late = embed(controls, recorded, true)!;
    return { splitOf: early.map((at, i) => (at === late[i] ? at : null)) };
  }
  const first = embed(recorded, controls, false);
  if (!first) return null;
  const last = embed(recorded, controls, true)!;
  const splitOf = new Array<number | null>(controls.length).fill(null);
  first.forEach((position, split) => {
    if (position === last[split]) splitOf[position] = split;
  });
  return { splitOf };
}

function buildRun(
  path: Path,
  source: CrossClassSource,
  splitOf: ReadonlyArray<number | null>,
  times: ReadonlyArray<number | null>,
  finish: number | null,
): LegRun {
  const at = (point: PathPoint) => {
    if (point.kind === 'START') return { time: 0, trace: 'S' };
    if (point.kind === 'FINISH') return { time: finish, trace: 'F' };
    const split = splitOf[point.number - 1] ?? null;
    return { time: split === null ? null : (times[split] ?? null), trace: String(split) };
  };
  const legs: RunLeg[] = [];
  const totals = new Map<string, number>();
  for (let i = 1; i < path.points.length; i += 1) {
    const from = path.points[i - 1]!;
    const to = path.points[i]!;
    const key = [from.id, ...to.via, to.id].join('>');
    totals.set(key, (totals.get(key) ?? 0) + 1);
    const start = at(from);
    const end = at(to);
    legs.push({
      key,
      number: to.number,
      from: from.code,
      to: to.code,
      fromKind: from.kind,
      toKind: to.kind,
      duration:
        start.time !== null && end.time !== null && end.time > start.time
          ? end.time - start.time
          : null,
      trace: `${key}|${start.trace}|${end.trace}`,
    });
  }
  const signature = legs.map((leg) => leg.key).join(',');
  return { source, legs, totals, signature, courseLegs: legs.length };
}

/** Keeps only the legs on which all fitting course variants agree. */
function agreedRun(runs: readonly LegRun[]): LegRun {
  const [first, ...others] = runs as [LegRun, ...LegRun[]];
  if (others.every((run) => run.signature === first.signature)) return first;
  const traces = others.map((run) => new Set(run.legs.map((leg) => leg.trace)));
  const legs = first.legs.filter((leg) => traces.every((set) => set.has(leg.trace)));
  const totals = new Map<string, number>();
  for (const run of runs) {
    for (const [key, count] of run.totals) totals.set(key, Math.max(count, totals.get(key) ?? 0));
  }
  const signature = legs.map((leg) => leg.trace).join(',');
  const courseLegs = Math.max(...runs.map((run) => run.courseLegs));
  return { source: first.source, legs, totals, signature, courseLegs };
}

export function resolveRun(input: CrossClassRunInput): RunResult {
  const fail = (issue: CrossClassIssue): RunResult => ({ run: null, issue });
  const ordered = inRunOrder(input.splits);
  if (!ordered.some((split) => split.time !== null)) return fail('NO_SPLITS');
  const recorded = ordered.map((split) => controlCodeOf(input.aliases, split.controlCode));
  const times = ordered.map((split) => split.time);
  const finish = input.status === 'OK' ? input.time : null;
  // A course row without controls (length and climb only) says nothing about the legs.
  const courses = input.courses.filter((course) => course.some((row) => row.type === 'CONTROL'));

  if (courses.length === 0) {
    // Without a course only a complete card record proves that splits are neighbours.
    if (input.status !== 'OK' || input.controlsCount !== recorded.length) {
      return fail('NO_COURSE_DATA');
    }
    const points = recorded.map((code, index): PathPoint => ({
      kind: 'CONTROL',
      code: String(code),
      id: `C:${code}`,
      number: index + 1,
      via: [],
    }));
    const splitOf = recorded.map((_, index) => index);
    return {
      run: buildRun({ points, controls: recorded }, 'RECORDED_SEQUENCE', splitOf, times, null),
      issue: null,
    };
  }

  const paths = courses
    .map((course) => coursePath(course, input.startName))
    .filter((path): path is Path => path !== null);
  if (paths.length === 0) return fail('UNSUPPORTED_COURSE');
  const fits = paths.flatMap((path) => {
    const assigned = assign(path.controls, recorded);
    return assigned ? [{ path, ...assigned }] : [];
  });
  if (fits.length === 0) return fail('COURSE_MISMATCH');
  // A variant covered completely does not rule out one the splits cover only in
  // part: radio data of the longer variant look the same.
  const runs = fits.map((fit) => buildRun(fit.path, 'COURSE', fit.splitOf, times, finish));
  return { run: agreedRun(runs), issue: null };
}

export interface CourseLegs {
  totals: ReadonlyMap<string, number>;
  /** Null when the class has several course variants. */
  signature: string | null;
}

/** Leg keys of a class's courses with their occurrence counts, without any timing data. */
export function courseLegKeys(
  courses: ReadonlyArray<readonly CoursePathControl[]>,
  startName: string | null,
): CourseLegs | null {
  const runs = courses.flatMap((course) => {
    const path = coursePath(course, startName);
    return path ? [buildRun(path, 'COURSE', [], [], null)] : [];
  });
  if (runs.length === 0) return null;
  const totals = new Map<string, number>();
  for (const run of runs) {
    for (const [key, count] of run.totals) totals.set(key, Math.max(count, totals.get(key) ?? 0));
  }
  const signatures = new Set(runs.map((run) => run.signature));
  return { totals, signature: signatures.size === 1 ? runs[0]!.signature : null };
}

type Match = { leg: RunLeg; reason: null } | { leg: null; reason: CrossClassCellReason };

function matchLeg(reference: LegRun, other: LegRun, leg: RunLeg): Match {
  const mine = reference.totals.get(leg.key) ?? 0;
  const theirs = other.totals.get(leg.key) ?? 0;
  if (theirs === 0) return { leg: null, reason: 'NOT_ON_COURSE' };
  const candidates = other.legs.filter((candidate) => candidate.key === leg.key);
  if (mine === 1 && theirs === 1) {
    return candidates[0] ? { leg: candidates[0], reason: null } : { leg: null, reason: 'NO_TIME' };
  }
  if (reference.signature !== other.signature) return { leg: null, reason: 'AMBIGUOUS_REPEAT' };
  const occurrence = reference.legs.filter((item) => item.key === leg.key).indexOf(leg);
  return candidates[occurrence]
    ? { leg: candidates[occurrence], reason: null }
    : { leg: null, reason: 'AMBIGUOUS_REPEAT' };
}

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const ratio = (diff: number, baseline: number) => (baseline > 0 ? diff / baseline : null);

export const CROSS_CLASS_METHODOLOGY = {
  legIdentity:
    'A shared leg joins the same two consecutive controls in the same direction, verified against the course of each competitor. Repeated legs are matched only between identical courses.',
  differences:
    'Seconds, competitor minus baseline: negative means faster. Totals cover only the stated shared legs and are not results or finish times.',
};

export interface CrossClassSelection {
  id: number;
  result: RunResult;
}

/** Compares runs over the reference competitor's legs; `selection[0]` is the reference. */
export function compareAcrossClasses(
  selection: readonly CrossClassSelection[],
): Pick<CrossClassDuel, 'legs' | 'group' | 'pairwise' | 'coverage'> {
  const [reference, ...others] = selection;
  const base = reference?.result.run;
  const empty = {
    legs: [],
    group: null,
    pairwise: [],
    coverage: { referenceLegs: 0, referenceTimedLegs: 0, ambiguousLegs: 0 },
  };
  if (!reference || !base) return empty;

  let ambiguousLegs = 0;
  const legs: CrossClassLeg[] = [];
  for (const leg of base.legs) {
    const matches = others.map(({ result }): Match => {
      return result.run ? matchLeg(base, result.run, leg) : { leg: null, reason: 'NOT_COMPARABLE' };
    });
    if (!matches.some((match) => match.leg)) {
      if (matches.some((match) => match.reason === 'AMBIGUOUS_REPEAT')) ambiguousLegs += 1;
      continue;
    }
    const entries = [
      {
        id: reference.id,
        duration: leg.duration,
        reason: leg.duration === null ? ('NO_TIME' as const) : null,
      },
      ...matches.map((match, index) => ({
        id: others[index]!.id,
        duration: match.leg?.duration ?? null,
        reason: match.leg
          ? match.leg.duration === null
            ? ('NO_TIME' as const)
            : null
          : match.reason,
      })),
    ];
    const valid = entries.flatMap((entry) => (entry.duration === null ? [] : [entry.duration]));
    const fastest = valid.length >= 2 ? Math.min(...valid) : null;
    const cells: CrossClassCell[] = entries.map(({ id, duration, reason }) => {
      const toReference =
        duration !== null && leg.duration !== null ? duration - leg.duration : null;
      const toFastest = duration !== null && fastest !== null ? duration - fastest : null;
      return {
        competitorId: id,
        duration,
        reason,
        rank: duration !== null && fastest !== null ? rankOf(duration, valid) : null,
        diffToReference: toReference,
        ratioToReference: toReference === null ? null : ratio(toReference, leg.duration!),
        diffToFastest: toFastest,
        ratioToFastest: toFastest === null ? null : ratio(toFastest, fastest!),
        largestLoss: false,
        cumulativeDiff: null,
      };
    });
    legs.push({
      number: leg.number,
      from: leg.from,
      to: leg.to,
      fromKind: leg.fromKind,
      toKind: leg.toKind,
      sharedByAll: valid.length === selection.length,
      cells,
    });
  }

  selection.forEach((_, column) => {
    const ratios = legs.flatMap((leg) => leg.cells[column]!.ratioToFastest ?? []);
    const max = Math.max(...ratios);
    if (ratios.length < 2 || max <= 0 || max === Math.min(...ratios)) return;
    for (const leg of legs) {
      const cell = leg.cells[column]!;
      cell.largestLoss = cell.ratioToFastest === max;
    }
  });

  const common = selection.length >= 2 ? legs.filter((leg) => leg.sharedByAll) : [];
  let group: { legCount: number; totals: CrossClassTotal[] } | null = null;
  if (common.length > 0) {
    const totalOf = (column: number) => sum(common.map((leg) => leg.cells[column]!.duration!));
    const referenceTotal = totalOf(0);
    group = {
      legCount: common.length,
      totals: selection.map(({ id }, column) => {
        const total = totalOf(column);
        return {
          competitorId: id,
          totalSeconds: total,
          diffSeconds: total - referenceTotal,
          diffRatio: ratio(total - referenceTotal, referenceTotal),
          fastestLegs: common.filter((leg) => leg.cells[column]!.rank === 1).length,
        };
      }),
    };
    selection.forEach((_, column) => {
      let running = 0;
      for (const leg of common) {
        running += leg.cells[column]!.diffToReference!;
        leg.cells[column]!.cumulativeDiff = running;
      }
    });
  }

  const pairwise: CrossClassPair[] = others.map(({ id }, index) => {
    const both = legs.flatMap((leg) => {
      const mine = leg.cells[0]!.duration;
      const theirs = leg.cells[index + 1]!.duration;
      return mine !== null && theirs !== null ? [{ mine, theirs }] : [];
    });
    const referenceSeconds = sum(both.map((pair) => pair.mine));
    const competitorSeconds = sum(both.map((pair) => pair.theirs));
    return {
      competitorId: id,
      legCount: both.length,
      referenceSeconds,
      competitorSeconds,
      diffSeconds: competitorSeconds - referenceSeconds,
      diffRatio: ratio(competitorSeconds - referenceSeconds, referenceSeconds),
      won: both.filter((pair) => pair.theirs < pair.mine).length,
      lost: both.filter((pair) => pair.theirs > pair.mine).length,
      tied: both.filter((pair) => pair.theirs === pair.mine).length,
    };
  });

  return {
    legs,
    group,
    pairwise,
    coverage: {
      referenceLegs: base.courseLegs,
      referenceTimedLegs: base.legs.filter((leg) => leg.duration !== null).length,
      ambiguousLegs,
    },
  };
}
