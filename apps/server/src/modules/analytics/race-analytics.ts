/**
 * Deterministic race analytics for published split data (brief §11).
 *
 * Times are whole seconds as stored (`Competitor.time`, `Split.time` elapsed
 * from the start). Legs are identified by the control pair they connect plus
 * the occurrence of that pair on the competitor's own course, so forked
 * variants are only compared where they share a physical leg and repeated
 * controls (butterfly loops) are never merged. Reference values (best,
 * median) use classified finishers (status OK) only.
 *
 * Everything here is an estimate derived from timing data: a slow leg does not
 * prove a navigation mistake.
 */

export interface AnalyticsSplit {
  controlCode: number;
  time: number | null;
}

export interface AnalyticsCompetitor {
  id: number;
  name: string;
  status: string;
  time: number | null;
  splits: readonly AnalyticsSplit[];
}

export interface Leg {
  key: string;
  from: string;
  to: string;
  /** 1-based position on this competitor's course. */
  index: number;
  /** Which visit of the end control this is on this competitor's course, e.g. `33#2`. */
  visit: string;
  /** Elapsed time at the end of the leg, seconds. */
  cumulative: number | null;
  /** Duration of the leg, seconds; null when a punch or time is missing. */
  duration: number | null;
}

const START = 'S';
const FINISH = 'F';

/**
 * Splits arrive in storage order, which differs from the order of the run when
 * radio punches are delivered late. Timed splits are sorted by time. A split
 * without time (missing or wrong-order punch of a card readout) keeps its
 * position, so that its neighbours are not joined into a leg nobody ran.
 */
export function inRunOrder(splits: readonly AnalyticsSplit[]): AnalyticsSplit[] {
  const timed = splits
    .filter((split): split is AnalyticsSplit & { time: number } => split.time !== null)
    .sort((a, b) => a.time - b.time);
  let next = 0;
  return splits.map((split) => (split.time === null ? split : timed[next++]!));
}

export function legsOf(competitor: AnalyticsCompetitor): Leg[] {
  const points: Array<{ code: string; time: number | null }> = [
    { code: START, time: 0 },
    ...inRunOrder(competitor.splits).map((split) => ({
      code: String(split.controlCode),
      time: split.time,
    })),
    { code: FINISH, time: competitor.time },
  ];
  const occurrences = new Map<string, number>();
  const visits = new Map<string, number>();
  const legs: Leg[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const from = points[i - 1]!;
    const to = points[i]!;
    const pair = `${from.code}>${to.code}`;
    const occurrence = (occurrences.get(pair) ?? 0) + 1;
    occurrences.set(pair, occurrence);
    const visit = (visits.get(to.code) ?? 0) + 1;
    visits.set(to.code, visit);
    const duration =
      from.time !== null && to.time !== null && to.time > from.time ? to.time - from.time : null;
    legs.push({
      key: `${pair}#${occurrence}`,
      from: from.code,
      to: to.code,
      index: i,
      visit: `${to.code}#${visit}`,
      cumulative: to.time,
      duration,
    });
  }
  return legs;
}

function isSubsequence(part: readonly number[], whole: readonly number[]): boolean {
  let next = 0;
  for (const code of whole) {
    if (next < part.length && part[next] === code) next += 1;
  }
  return next === part.length;
}

/**
 * Whether classified competitors ran different control sequences (forks, loops
 * in another order). A shorter sequence that only lacks controls is incomplete
 * data, not a variant.
 */
export function hasCourseVariants(competitors: readonly AnalyticsCompetitor[]): boolean {
  const sequences = competitors
    .filter((competitor) => competitor.status === 'OK')
    .map((competitor) => inRunOrder(competitor.splits).map((split) => split.controlCode));
  const longest = sequences.reduce<number[]>(
    (result, sequence) => (sequence.length > result.length ? sequence : result),
    [],
  );
  return sequences.some((sequence) => !isSubsequence(sequence, longest));
}

/** Visits of each control on one competitor's recorded course. */
function controlVisits(legs: readonly Leg[]): Map<string, number> {
  const visits = new Map<string, number>();
  for (const leg of legs) visits.set(leg.to, (visits.get(leg.to) ?? 0) + 1);
  return visits;
}

/**
 * Elapsed times of classified competitors per control visit, whatever control
 * came before it, so that one missing split does not remove a competitor from
 * the ranking at later controls. A competitor with fewer visits of a repeated
 * control than the others is left out there: the visit cannot be identified.
 */
function rankingsByVisit(competitors: readonly AnalyticsCompetitor[]) {
  const fields = competitors
    .filter((competitor) => competitor.status === 'OK')
    .map((competitor) => ({ id: competitor.id, legs: legsOf(competitor) }));
  const required = new Map<string, number>();
  for (const { legs } of fields) {
    for (const [control, count] of controlVisits(legs)) {
      required.set(control, Math.max(required.get(control) ?? 0, count));
    }
  }
  const times = new Map<string, Array<{ competitorId: number; cumulative: number }>>();
  for (const { id, legs } of fields) {
    const own = controlVisits(legs);
    for (const leg of legs) {
      if (leg.cumulative === null || own.get(leg.to) !== required.get(leg.to)) continue;
      const list = times.get(leg.visit) ?? [];
      list.push({ competitorId: id, cumulative: leg.cumulative });
      times.set(leg.visit, list);
    }
  }
  return { required, times };
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1]! + sorted[middle]!) / 2 : sorted[middle]!;
}

export interface LegReference {
  key: string;
  from: string;
  to: string;
  best: number | null;
  median: number | null;
  /** Classified finishers with a time on this leg. */
  sampleSize: number;
  /** All competitors who ran this leg with a valid time (for ranks). */
  durations: ReadonlyArray<{ competitorId: number; duration: number }>;
  cumulatives: ReadonlyArray<{ competitorId: number; cumulative: number }>;
  /** Rankings per control visit, shared by all references; null on course variants. */
  rankings: ReturnType<typeof rankingsByVisit> | null;
}

export function buildLegReferences(competitors: readonly AnalyticsCompetitor[]) {
  const map = new Map<
    string,
    {
      from: string;
      to: string;
      reference: number[];
      durations: Array<{ competitorId: number; duration: number }>;
      cumulatives: Array<{ competitorId: number; cumulative: number }>;
    }
  >();
  // On forks and reordered loops only competitors sharing the leg are comparable.
  const rankings = hasCourseVariants(competitors) ? null : rankingsByVisit(competitors);
  for (const competitor of competitors) {
    const classified = competitor.status === 'OK';
    for (const leg of legsOf(competitor)) {
      const entry = map.get(leg.key) ?? {
        from: leg.from,
        to: leg.to,
        reference: [],
        durations: [],
        cumulatives: [],
      };
      if (leg.duration !== null) {
        entry.durations.push({ competitorId: competitor.id, duration: leg.duration });
        if (classified) entry.reference.push(leg.duration);
      }
      if (leg.cumulative !== null && classified) {
        entry.cumulatives.push({ competitorId: competitor.id, cumulative: leg.cumulative });
      }
      map.set(leg.key, entry);
    }
  }
  const references = new Map<string, LegReference>();
  for (const [key, entry] of map) {
    references.set(key, {
      key,
      from: entry.from,
      to: entry.to,
      best: entry.reference.length > 0 ? Math.min(...entry.reference) : null,
      median: median(entry.reference),
      sampleSize: entry.reference.length,
      durations: entry.durations,
      cumulatives: entry.cumulatives,
      rankings,
    });
  }
  return references;
}

/** Standard competition ranking (1, 2, 2, 4) of `value` within `values` (lower is better). */
export function rankOf(value: number, values: readonly number[]): number {
  return values.filter((other) => other < value).length + 1;
}

/**
 * Elapsed times a competitor is ranked against at the end of one of their legs.
 * Empty when their visit of a repeated control cannot be identified.
 */
export function rankingField(
  legs: readonly Leg[],
  leg: Leg,
  reference: LegReference | undefined,
): number[] {
  if (!reference) return [];
  const { rankings } = reference;
  if (!rankings) return reference.cumulatives.map((entry) => entry.cumulative);
  const own = controlVisits(legs).get(leg.to) ?? 0;
  if (own < (rankings.required.get(leg.to) ?? 0)) return [];
  return (rankings.times.get(leg.visit) ?? []).map((entry) => entry.cumulative);
}

export interface LegAnalysis {
  index: number;
  from: string;
  to: string;
  duration: number | null;
  legRank: number | null;
  best: number | null;
  median: number | null;
  behindBest: number | null;
  /** Estimated loss against the competitor's own expected pace; an estimate, never a proven mistake. */
  estimatedLoss: number | null;
  /** Position by elapsed time at the end of this leg among classified finishers. */
  position: number | null;
  sampleSize: number;
}

export interface RacePerformance {
  competitorId: number;
  status: string;
  time: number | null;
  legs: LegAnalysis[];
  /** Median of duration / best over complete legs; 1.0 = best on every leg. */
  performanceIndex: number | null;
  totalEstimatedLoss: number | null;
  /** Sum of the best time on every leg of this competitor's course. */
  theoreticalBest: number | null;
  /** Hypothetical time without estimated losses; null when legs are incomplete. */
  timeWithoutLosses: number | null;
  completeness: {
    legs: number;
    legsWithTime: number;
    missingPunches: number;
    classified: boolean;
  };
}

/** Minimum classified sample on a leg before a reference is used for loss estimates. */
export const MIN_REFERENCE_SAMPLE = 3;

export function analyzePerformance(
  competitor: AnalyticsCompetitor,
  references: ReadonlyMap<string, LegReference>,
): RacePerformance {
  const legs = legsOf(competitor);
  const ratios: number[] = [];
  for (const leg of legs) {
    const reference = references.get(leg.key);
    if (leg.duration !== null && reference?.best && reference.sampleSize >= MIN_REFERENCE_SAMPLE) {
      ratios.push(leg.duration / reference.best);
    }
  }
  const performanceIndex = median(ratios);
  const analyses: LegAnalysis[] = legs.map((leg) => {
    const reference = references.get(leg.key);
    const durations = reference?.durations.map((entry) => entry.duration) ?? [];
    const field = rankingField(legs, leg, reference);
    const usable =
      reference && reference.best !== null && reference.sampleSize >= MIN_REFERENCE_SAMPLE;
    const expected =
      usable && performanceIndex !== null ? reference.best! * performanceIndex : null;
    return {
      index: leg.index,
      from: leg.from,
      to: leg.to,
      duration: leg.duration,
      legRank: leg.duration === null ? null : rankOf(leg.duration, durations),
      best: reference?.best ?? null,
      median: reference?.median ?? null,
      behindBest:
        leg.duration !== null && reference?.best != null ? leg.duration - reference.best : null,
      estimatedLoss:
        leg.duration !== null && expected !== null
          ? Math.max(0, Math.round(leg.duration - expected))
          : null,
      position:
        leg.cumulative !== null && competitor.status === 'OK' && field.length > 0
          ? rankOf(leg.cumulative, field)
          : null,
      sampleSize: reference?.sampleSize ?? 0,
    };
  });
  const complete = analyses.every((leg) => leg.duration !== null);
  const losses = analyses.map((leg) => leg.estimatedLoss);
  const totalEstimatedLoss =
    complete && losses.every((loss) => loss !== null)
      ? losses.reduce<number>((sum, loss) => sum + (loss ?? 0), 0)
      : null;
  const bests = analyses.map((leg) => leg.best);
  const theoreticalBest = bests.every((best) => best !== null)
    ? bests.reduce<number>((sum, best) => sum + (best ?? 0), 0)
    : null;
  return {
    competitorId: competitor.id,
    status: competitor.status,
    time: competitor.time,
    legs: analyses,
    performanceIndex: performanceIndex === null ? null : Math.round(performanceIndex * 1000) / 1000,
    totalEstimatedLoss,
    theoreticalBest,
    timeWithoutLosses:
      totalEstimatedLoss !== null && competitor.time !== null && competitor.status === 'OK'
        ? competitor.time - totalEstimatedLoss
        : null,
    completeness: {
      legs: analyses.length,
      legsWithTime: analyses.filter((leg) => leg.duration !== null).length,
      missingPunches: competitor.splits.filter((split) => split.time === null).length,
      classified: competitor.status === 'OK',
    },
  };
}

export interface LegComparison {
  key: string;
  from: string;
  to: string;
  durations: Array<{ competitorId: number; duration: number | null }>;
  fastestCompetitorId: number | null;
}

/** Compares legs that every listed competitor ran (same physical leg and occurrence). */
export function compareLegs(competitors: readonly AnalyticsCompetitor[]): {
  common: LegComparison[];
  notComparable: number;
} {
  const perCompetitor = competitors.map((competitor) => ({
    id: competitor.id,
    legs: new Map(legsOf(competitor).map((leg) => [leg.key, leg])),
  }));
  if (perCompetitor.length === 0) return { common: [], notComparable: 0 };
  const firstLegs = legsOf(competitors[0]!);
  const common: LegComparison[] = [];
  let notComparable = 0;
  for (const leg of firstLegs) {
    if (!perCompetitor.every((entry) => entry.legs.has(leg.key))) {
      notComparable += 1;
      continue;
    }
    const durations = perCompetitor.map((entry) => ({
      competitorId: entry.id,
      duration: entry.legs.get(leg.key)?.duration ?? null,
    }));
    const valid = durations.filter((entry) => entry.duration !== null) as Array<{
      competitorId: number;
      duration: number;
    }>;
    const fastest =
      valid.length === durations.length && valid.length > 0
        ? valid.reduce((best, entry) => (entry.duration < best.duration ? entry : best))
        : null;
    common.push({
      key: leg.key,
      from: leg.from,
      to: leg.to,
      durations,
      fastestCompetitorId: fastest?.competitorId ?? null,
    });
  }
  return { common, notComparable };
}

export interface ClassStatistics {
  starters: number;
  classified: number;
  statusCounts: Record<string, number>;
  winningTime: number | null;
  medianTime: number | null;
  meanTime: number | null;
}

/** Uses final results only (no splits); times omitted when the result mode hides them. */
export function classStatistics(
  results: ReadonlyArray<{ status: string; time: number | null }>,
  includeTimes: boolean,
): ClassStatistics {
  const statusCounts: Record<string, number> = {};
  for (const result of results)
    statusCounts[result.status] = (statusCounts[result.status] ?? 0) + 1;
  const times = results
    .filter((result) => result.status === 'OK' && result.time !== null)
    .map((result) => result.time!);
  const notStarted = new Set(['DidNotStart', 'DidNotEnter', 'Inactive', 'NotCompeting']);
  return {
    starters: results.filter((result) => !notStarted.has(result.status)).length,
    classified: times.length,
    statusCounts,
    winningTime: includeTimes && times.length > 0 ? Math.min(...times) : null,
    medianTime: includeTimes ? median(times) : null,
    meanTime:
      includeTimes && times.length > 0
        ? Math.round(times.reduce((sum, value) => sum + value, 0) / times.length)
        : null,
  };
}

export const ANALYTICS_METHODOLOGY = {
  units: 'seconds',
  legIdentity:
    'A leg is the pair of controls it connects plus its occurrence on the course; forked variants are compared only on shared legs.',
  reference: 'Best and median leg times use classified finishers (status OK) only.',
  estimatedLoss:
    "Estimated loss = leg time minus (leg best x the competitor's median ratio to the best). Requires at least 3 classified times on the leg.",
  limitations: [
    'Estimated losses come from timing data only and do not prove a navigation mistake.',
    'Missing punches or times make the affected legs and totals incomplete.',
    'Mass-start and relay legs include interaction effects (following, waiting) that timing data cannot separate.',
  ],
} as const;
