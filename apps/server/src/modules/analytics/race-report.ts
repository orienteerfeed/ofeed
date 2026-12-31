/**
 * Race report view of one competitor, derived from the shared engine in
 * `race-analytics.ts`. Pure: access decisions happen before this is called.
 */
import type { RaceReport } from '@repo/shared';

import {
  MIN_REFERENCE_SAMPLE,
  analyzePerformance,
  buildLegReferences,
  inRunOrder,
  legsOf,
  type AnalyticsCompetitor,
} from './race-analytics.js';

export type RaceReportAnalysis = Pick<
  RaceReport,
  | 'summary'
  | 'legs'
  | 'topLossLegs'
  | 'strongestLegs'
  | 'progressionReason'
  | 'insights'
  | 'completeness'
>;

export const EMPTY_ANALYSIS: RaceReportAnalysis = {
  summary: {
    totalEstimatedLoss: null,
    timeWithoutLosses: null,
    performanceIndex: null,
    theoreticalBest: null,
    lossReason: null,
    adjustedTimeReason: null,
  },
  legs: [],
  topLossLegs: [],
  strongestLegs: [],
  progressionReason: null,
  insights: [],
  completeness: null,
};

const HIGHLIGHTS = 3;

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

/** `position` is the official final position; it closes the progression. */
export function analyzeRaceReport(
  competitor: AnalyticsCompetitor,
  field: readonly AnalyticsCompetitor[],
  result: { position: number | null; rankedCount: number | null },
): RaceReportAnalysis {
  const references = buildLegReferences(field);
  const performance = analyzePerformance(competitor, references);
  const ownLegs = legsOf(competitor);
  const forked = hasCourseVariants(field);
  const total = performance.totalEstimatedLoss;

  const legs: RaceReport['legs'] = performance.legs.map((leg, offset) => {
    const reference = references.get(ownLegs[offset]!.key);
    const finish = leg.to === 'F';
    const position = finish ? result.position : forked ? null : leg.position;
    return {
      index: leg.index,
      from: leg.from,
      to: leg.to,
      duration: leg.duration,
      cumulative: ownLegs[offset]!.cumulative,
      legRank: leg.legRank,
      legRankCount: reference?.durations.length ?? 0,
      best: leg.best,
      median: leg.median,
      sampleSize: leg.sampleSize,
      behindBest: leg.behindBest,
      estimatedLoss: leg.estimatedLoss,
      lossShare:
        total !== null && total > 0 && leg.estimatedLoss !== null
          ? Math.round((leg.estimatedLoss / total) * 100)
          : null,
      position,
      positionCount:
        position === null
          ? null
          : finish
          ? result.rankedCount
          : reference?.cumulatives.length ?? null,
    };
  });

  const complete = legs.every((leg) => leg.duration !== null);
  const sampled = legs.every((leg) => leg.sampleSize >= MIN_REFERENCE_SAMPLE);
  const lossReason = total !== null ? null : complete ? 'INSUFFICIENT_SAMPLE' : 'INCOMPLETE_SPLITS';
  const adjustedTimeReason =
    performance.timeWithoutLosses !== null
      ? null
      : competitor.status !== 'OK'
      ? 'NOT_CLASSIFIED'
      : lossReason ?? 'INCOMPLETE_SPLITS';

  const topLosses = legs
    .filter((leg) => (leg.estimatedLoss ?? 0) > 0)
    .sort((a, b) => b.estimatedLoss! - a.estimatedLoss! || a.index - b.index)
    .slice(0, HIGHLIGHTS);

  const index = performance.performanceIndex;
  const strongestLegs =
    index === null
      ? []
      : legs
          .flatMap((leg) =>
            leg.duration !== null && leg.best && leg.sampleSize >= MIN_REFERENCE_SAMPLE
              ? [
                  {
                    index: leg.index,
                    percentFaster: Math.round((1 - leg.duration / leg.best / index) * 100),
                  },
                ]
              : [],
          )
          .filter((leg) => leg.percentFaster > 0)
          .sort((a, b) => b.percentFaster - a.percentFaster || a.index - b.index)
          .slice(0, HIGHLIGHTS);

  return {
    summary: {
      totalEstimatedLoss: total,
      timeWithoutLosses: performance.timeWithoutLosses,
      performanceIndex: index,
      // A best time from one or two runners would mostly repeat the competitor's own.
      theoreticalBest: sampled ? performance.theoreticalBest : null,
      lossReason,
      adjustedTimeReason,
    },
    legs,
    topLossLegs: topLosses.map((leg) => leg.index),
    strongestLegs,
    progressionReason: forked ? 'FORKED_COURSE' : null,
    insights: buildInsights(legs, total, topLosses, strongestLegs),
    completeness: performance.completeness,
  };
}

function buildInsights(
  legs: RaceReport['legs'],
  total: number | null,
  topLosses: RaceReport['legs'],
  strongestLegs: RaceReport['strongestLegs'],
): RaceReport['insights'] {
  const insight = (
    code: RaceReport['insights'][number]['code'],
    values: Partial<Omit<RaceReport['insights'][number], 'code'>> = {},
  ) => ({ code, percent: null, count: null, places: null, control: null, ...values });
  const insights: RaceReport['insights'] = [];

  if (total === 0) insights.push(insight('NO_TIME_LOSS'));
  // With only two losing legs the share would always be 100 %.
  if (
    total !== null &&
    total > 0 &&
    legs.filter((leg) => (leg.estimatedLoss ?? 0) > 0).length > 2
  ) {
    const share = topLosses.slice(0, 2).reduce((sum, leg) => sum + leg.estimatedLoss!, 0) / total;
    insights.push(insight('TOP_LOSSES_SHARE', { count: 2, percent: Math.round(share * 100) }));
  }

  const strongest = strongestLegs[0];
  if (strongest) {
    const leg = legs.find((entry) => entry.index === strongest.index)!;
    insights.push(insight('STRONGEST_LEG', { control: leg.to, percent: strongest.percentFaster }));
  }

  // Change over the final third, only between positions covering the whole ranked field.
  const finish = legs.at(-1);
  const from = legs[Math.ceil((legs.length * 2) / 3) - 1];
  if (
    finish?.position != null &&
    from &&
    from !== finish &&
    from.position !== null &&
    from.positionCount === finish.positionCount
  ) {
    const places = from.position - finish.position;
    if (places !== 0) {
      insights.push(
        insight(places > 0 ? 'POSITIONS_GAINED' : 'POSITIONS_LOST', {
          places: Math.abs(places),
          control: from.to,
        }),
      );
    }
  }
  return insights;
}
