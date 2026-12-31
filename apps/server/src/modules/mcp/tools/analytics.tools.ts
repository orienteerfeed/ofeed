import { CROSS_CLASS_DUEL_MAX_COMPETITORS, crossClassDuelSchema } from '@repo/shared';
import { z } from 'zod';
import {
  ANALYTICS_METHODOLOGY,
  analyzePerformance,
  buildLegReferences,
  classStatistics,
  compareLegs,
  type AnalyticsCompetitor,
} from '../../analytics/race-analytics.js';
import { loadCrossClassDuel } from '../../split/cross-class-duel.service.js';
import { AuthzError } from '../../../utils/authz.js';
import type { ClassVisibility } from '../../visibility/event-visibility.policy.js';
import { McpToolError, defineTool, notFound, type McpToolContext } from '../mcp-tool.js';
import {
  classIdSchema,
  competitorIdSchema,
  eventIdSchema,
  fullName,
  loadClassWithVisibility,
} from './common.js';

const MAX_CLASS_SIZE = 1500;

const methodologySchema = z.object({
  units: z.string(),
  legIdentity: z.string(),
  reference: z.string(),
  estimatedLoss: z.string(),
  limitations: z.array(z.string()),
});

function refusal(visibility: ClassVisibility): McpToolError {
  const reason =
    visibility.splitsReason === 'HIDDEN_BY_RESULT_MODE' || !visibility.showRanks
      ? 'The organizer publishes this class without ranking, so split analysis is not available.'
      : visibility.splitsReason === 'WAITING_FOR_LAST_START' ||
          visibility.splitsReason === 'WAITING_FOR_SCHEDULED'
        ? 'Split times of this class are not published yet.'
        : 'Split times of this class are not published.';
  return new McpToolError('NOT_PUBLISHED', reason, { splitsReason: visibility.splitsReason });
}

/** Loads a class with splits only after the visibility policy allowed analytics. */
async function loadAnalyticsClass(ctx: McpToolContext, eventId: string, classId: number) {
  const { visibility, cls, classVisibility } = await loadClassWithVisibility(ctx, eventId, classId);
  if (!visibility.canReadResults || !classVisibility.analyticsAllowed)
    throw refusal(classVisibility);
  const rows = await ctx.db.competitor.findMany({
    where: { classId: cls.id },
    take: MAX_CLASS_SIZE,
    select: {
      id: true,
      firstname: true,
      lastname: true,
      status: true,
      time: true,
      splits: { orderBy: { id: 'asc' }, select: { controlCode: true, time: true } },
    },
  });
  const competitors: AnalyticsCompetitor[] = rows.map((row) => ({
    id: row.id,
    name: fullName(row),
    status: row.status,
    time: row.time,
    splits: row.splits,
  }));
  return { cls, competitors, references: buildLegReferences(competitors) };
}

async function classOfCompetitor(ctx: McpToolContext, eventId: string, competitorId: number) {
  const row = await ctx.db.competitor.findFirst({
    where: { id: competitorId, class: { eventId } },
    select: { classId: true },
  });
  if (!row) throw notFound('Competitor');
  return row.classId;
}

const legSchema = z.object({
  index: z.number(),
  from: z.string(),
  to: z.string(),
  duration: z.number().nullable(),
  legRank: z.number().nullable(),
  best: z.number().nullable(),
  median: z.number().nullable(),
  behindBest: z.number().nullable(),
  estimatedLoss: z.number().nullable(),
  position: z.number().nullable(),
  sampleSize: z.number(),
});

export const analyzeRacePerformance = defineTool({
  name: 'analyze_race_performance',
  title: 'Analyze race performance',
  description:
    'Leg-by-leg analysis of one competitor: leg ranks, time behind the best, estimated time losses, position progression and theoretical best time. Only for classes with published split times. Losses are estimates, not proven mistakes.',
  risk: 'R0',
  category: 'analytics',
  scopes: ['analytics:read'],
  feature: 'analytics',
  weight: 5,
  input: z.object({ eventId: eventIdSchema, competitorId: competitorIdSchema }),
  output: z.object({
    className: z.string(),
    competitor: z.object({ id: z.number(), name: z.string(), status: z.string() }),
    timeSeconds: z.number().nullable(),
    performanceIndex: z.number().nullable(),
    totalEstimatedLoss: z.number().nullable(),
    theoreticalBest: z.number().nullable(),
    timeWithoutLosses: z.number().nullable(),
    legs: z.array(legSchema),
    completeness: z.object({
      legs: z.number(),
      legsWithTime: z.number(),
      missingPunches: z.number(),
      classified: z.boolean(),
    }),
    methodology: methodologySchema,
  }),
  async handler(ctx, input) {
    const classId = await classOfCompetitor(ctx, input.eventId, input.competitorId);
    const { cls, competitors, references } = await loadAnalyticsClass(ctx, input.eventId, classId);
    const competitor = competitors.find((entry) => entry.id === input.competitorId);
    if (!competitor) throw notFound('Competitor');
    const performance = analyzePerformance(competitor, references);
    return {
      className: cls.name,
      competitor: { id: competitor.id, name: competitor.name, status: competitor.status },
      timeSeconds: performance.time,
      performanceIndex: performance.performanceIndex,
      totalEstimatedLoss: performance.totalEstimatedLoss,
      theoreticalBest: performance.theoreticalBest,
      timeWithoutLosses: performance.timeWithoutLosses,
      legs: performance.legs,
      completeness: performance.completeness,
      methodology: {
        ...ANALYTICS_METHODOLOGY,
        limitations: [...ANALYTICS_METHODOLOGY.limitations],
      },
    };
  },
});

export const compareCompetitors = defineTool({
  name: 'compare_competitors',
  title: 'Compare competitors',
  description:
    'Compares 2-10 competitors of the same class on the legs they all ran (forked courses are compared only on shared legs). Only for classes with published split times.',
  risk: 'R0',
  category: 'analytics',
  scopes: ['analytics:read'],
  feature: 'analytics',
  weight: 5,
  complexity: (input: { competitorIds: number[] }) => Math.max(0, input.competitorIds.length - 2),
  input: z.object({
    eventId: eventIdSchema,
    competitorIds: z.array(competitorIdSchema).min(2).max(10),
  }),
  output: z.object({
    className: z.string(),
    competitors: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        status: z.string(),
        timeSeconds: z.number().nullable(),
        totalEstimatedLoss: z.number().nullable(),
      }),
    ),
    legs: z.array(
      z.object({
        from: z.string(),
        to: z.string(),
        durations: z.array(z.object({ competitorId: z.number(), duration: z.number().nullable() })),
        fastestCompetitorId: z.number().nullable(),
      }),
    ),
    legsNotComparable: z.number(),
    methodology: methodologySchema,
  }),
  async handler(ctx, input) {
    const ids = [...new Set(input.competitorIds)];
    if (ids.length < 2)
      throw new McpToolError('INVALID_INPUT', 'Provide at least two different competitors.');
    const classId = await classOfCompetitor(ctx, input.eventId, ids[0]!);
    const { cls, competitors, references } = await loadAnalyticsClass(ctx, input.eventId, classId);
    const selected = ids.map((id) => competitors.find((entry) => entry.id === id));
    if (selected.some((entry) => !entry)) {
      throw new McpToolError(
        'INVALID_INPUT',
        'All competitors must be in the same class of this event.',
      );
    }
    const list = selected as AnalyticsCompetitor[];
    const comparison = compareLegs(list);
    return {
      className: cls.name,
      competitors: list.map((entry) => ({
        id: entry.id,
        name: entry.name,
        status: entry.status,
        timeSeconds: entry.time,
        totalEstimatedLoss: analyzePerformance(entry, references).totalEstimatedLoss,
      })),
      legs: comparison.common.map((leg) => ({
        from: leg.from,
        to: leg.to,
        durations: leg.durations,
        fastestCompetitorId: leg.fastestCompetitorId,
      })),
      legsNotComparable: comparison.notComparable,
      methodology: {
        ...ANALYTICS_METHODOLOGY,
        limitations: [...ANALYTICS_METHODOLOGY.limitations],
      },
    };
  },
});

export const compareAcrossClassesTool = defineTool({
  name: 'compare_across_classes',
  title: 'Compare competitors across classes',
  description:
    'Compares a reference competitor with up to 7 competitors of any class of the same event on the course legs they really share. Only for classes with published split times. Totals cover shared legs only and are not results.',
  risk: 'R0',
  category: 'analytics',
  scopes: ['analytics:read'],
  feature: 'analytics',
  weight: 5,
  complexity: (input: { competitorIds: number[] }) => Math.max(0, input.competitorIds.length - 1),
  input: z.object({
    eventId: eventIdSchema,
    referenceCompetitorId: competitorIdSchema,
    competitorIds: z
      .array(competitorIdSchema)
      .min(1)
      .max(CROSS_CLASS_DUEL_MAX_COMPETITORS - 1),
  }),
  output: crossClassDuelSchema,
  async handler(ctx, input) {
    try {
      return await loadCrossClassDuel(ctx.db, ctx.auth, input, {
        allowStaffAccess: ctx.hasScope('organizer:read'),
        now: ctx.now,
      });
    } catch (error) {
      if (error instanceof AuthzError) throw notFound('Competitor');
      throw error;
    }
  },
});

export const compareSplitTimes = defineTool({
  name: 'compare_split_times',
  title: 'Compare split times in a class',
  description:
    'Per-leg overview of a class: best and median leg time, number of classified times and the fastest competitor on each leg. Only for classes with published split times.',
  risk: 'R0',
  category: 'analytics',
  scopes: ['analytics:read'],
  feature: 'analytics',
  weight: 4,
  input: z.object({ eventId: eventIdSchema, classId: classIdSchema }),
  output: z.object({
    className: z.string(),
    legs: z.array(
      z.object({
        from: z.string(),
        to: z.string(),
        best: z.number().nullable(),
        median: z.number().nullable(),
        sampleSize: z.number(),
        fastest: z.array(z.object({ competitorId: z.number(), name: z.string() })),
      }),
    ),
    methodology: methodologySchema,
  }),
  async handler(ctx, input) {
    const { cls, competitors, references } = await loadAnalyticsClass(
      ctx,
      input.eventId,
      input.classId,
    );
    const names = new Map(competitors.map((entry) => [entry.id, entry.name]));
    const classified = new Set(
      competitors.filter((entry) => entry.status === 'OK').map((entry) => entry.id),
    );
    return {
      className: cls.name,
      legs: [...references.values()].slice(0, 200).map((reference) => ({
        from: reference.from,
        to: reference.to,
        best: reference.best,
        median: reference.median,
        sampleSize: reference.sampleSize,
        fastest: reference.durations
          .filter(
            (entry) => classified.has(entry.competitorId) && entry.duration === reference.best,
          )
          .slice(0, 3)
          .map((entry) => ({
            competitorId: entry.competitorId,
            name: names.get(entry.competitorId) ?? '',
          })),
      })),
      methodology: {
        ...ANALYTICS_METHODOLOGY,
        limitations: [...ANALYTICS_METHODOLOGY.limitations],
      },
    };
  },
});

export const getClassStatistics = defineTool({
  name: 'get_class_statistics',
  title: 'Get class statistics',
  description:
    'Starters, finishers and status counts of a class; winning, median and mean time when the class publishes times.',
  risk: 'R0',
  category: 'analytics',
  scopes: ['results:read'],
  weight: 2,
  input: z.object({ eventId: eventIdSchema, classId: classIdSchema }),
  output: z.object({
    className: z.string(),
    resultMode: z.string(),
    starters: z.number(),
    classified: z.number(),
    statusCounts: z.record(z.string(), z.number()),
    winningTime: z.number().nullable(),
    medianTime: z.number().nullable(),
    meanTime: z.number().nullable(),
  }),
  async handler(ctx, input) {
    const { visibility, cls, classVisibility } = await loadClassWithVisibility(
      ctx,
      input.eventId,
      input.classId,
    );
    if (!visibility.canReadResults) {
      throw new McpToolError('NOT_PUBLISHED', 'Results of this event are not published.');
    }
    const rows = await ctx.db.competitor.findMany({
      where: { classId: cls.id },
      take: MAX_CLASS_SIZE,
      select: { status: true, time: true },
    });
    // A winning time is a ranking statement; unordered classes expose no aggregate times.
    const includeTimes = classVisibility.showTimes && classVisibility.showRanks;
    return {
      className: cls.name,
      resultMode: classVisibility.resultMode,
      ...classStatistics(rows, includeTimes),
    };
  },
});

export const analyticsTools = [
  analyzeRacePerformance,
  compareCompetitors,
  compareAcrossClassesTool,
  compareSplitTimes,
  getClassStatistics,
];
