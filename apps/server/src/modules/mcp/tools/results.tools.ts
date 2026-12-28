import { z } from 'zod';
import { inRunOrder, rankOf } from '../../analytics/race-analytics.js';
import type { ClassVisibility } from '../../visibility/event-visibility.policy.js';
import { McpToolError, defineTool, notFound } from '../mcp-tool.js';
import {
  DATA_NOTICE,
  classIdSchema,
  competitorIdSchema,
  cursorSchema,
  decodeCursor,
  eventIdSchema,
  fullName,
  iso,
  limitSchema,
  loadClassWithVisibility,
} from './common.js';

const STATUS_ORDER: Record<string, number> = {
  OK: 0,
  Active: 1,
  Finished: 2,
  Inactive: 3,
  NotCompeting: 4,
  OverTime: 5,
  Disqualified: 6,
  MissingPunch: 7,
  DidNotFinish: 8,
  DidNotStart: 9,
};

export interface ResultRow {
  id: number;
  firstname: string;
  lastname: string;
  status: string;
  time: number | null;
  organisation: { name: string } | null;
}

/**
 * Applies the class result mode: ranks and time behind only in Default mode,
 * final times hidden in UnorderedNoTimes, alphabetical order for unordered lists.
 */
export function presentResults(rows: readonly ResultRow[], visibility: ClassVisibility) {
  const winningTimes = rows
    .filter((row) => row.status === 'OK' && row.time !== null)
    .map((row) => row.time!);
  const best = winningTimes.length > 0 ? Math.min(...winningTimes) : null;
  const sorted = [...rows].sort((a, b) => {
    const status = (STATUS_ORDER[a.status] ?? 10) - (STATUS_ORDER[b.status] ?? 10);
    if (status !== 0) return status;
    if (visibility.showRanks && a.status === 'OK' && a.time !== null && b.time !== null) {
      if (a.time !== b.time) return a.time - b.time;
    }
    return (
      a.lastname.localeCompare(b.lastname) || a.firstname.localeCompare(b.firstname) || a.id - b.id
    );
  });
  return sorted.map((row) => {
    const ranked = row.status === 'OK' && row.time !== null;
    return {
      competitorId: row.id,
      name: fullName(row),
      club: row.organisation?.name ?? null,
      status: row.status,
      rank: visibility.showRanks && ranked ? rankOf(row.time!, winningTimes) : null,
      timeSeconds: visibility.showTimes ? row.time : null,
      behindSeconds: visibility.showRanks && ranked && best !== null ? row.time! - best : null,
    };
  });
}

const resultSchema = z.object({
  competitorId: z.number(),
  name: z.string(),
  club: z.string().nullable(),
  status: z.string(),
  rank: z.number().nullable(),
  timeSeconds: z.number().nullable(),
  behindSeconds: z.number().nullable(),
});

const presentationSchema = z.object({
  resultMode: z.string(),
  ranksShown: z.boolean(),
  timesShown: z.boolean(),
  splitsAvailable: z.boolean(),
  splitsReason: z.string(),
});

const presentation = (visibility: ClassVisibility) => ({
  resultMode: visibility.resultMode,
  ranksShown: visibility.showRanks,
  timesShown: visibility.showTimes,
  splitsAvailable: visibility.splitsVisible,
  splitsReason: visibility.splitsReason,
});

export const getClassResults = defineTool({
  name: 'get_class_results',
  title: 'Get class results',
  description:
    'Results of one class. Respects how the organizer publishes the class: unordered classes have no ranks, and some hide times entirely. Times are in seconds.',
  risk: 'R0',
  category: 'read',
  scopes: ['results:read'],
  weight: 2,
  input: z.object({
    eventId: eventIdSchema,
    classId: classIdSchema,
    limit: limitSchema(500, 200),
    cursor: cursorSchema,
  }),
  output: z.object({
    className: z.string(),
    presentation: presentationSchema,
    results: z.array(resultSchema),
    nextCursor: z.string().nullable(),
    notice: z.string(),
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
      take: 5000,
      select: {
        id: true,
        firstname: true,
        lastname: true,
        status: true,
        time: true,
        organisation: { select: { name: true } },
      },
    });
    // Ranking needs the full class; the page is cut after ordering.
    const presented = presentResults(rows, classVisibility);
    const offset = decodeCursor(input.cursor);
    const page = presented.slice(offset, offset + input.limit);
    return {
      className: cls.name,
      presentation: presentation(classVisibility),
      results: page,
      nextCursor: offset + page.length < presented.length ? String(offset + page.length) : null,
      notice: DATA_NOTICE,
    };
  },
});

export const getCompetitorResult = defineTool({
  name: 'get_competitor_result',
  title: 'Get competitor result',
  description:
    'Result of one competitor, with split times when the organizer has published them for the class. Times are seconds from the start.',
  risk: 'R0',
  category: 'read',
  scopes: ['results:read'],
  weight: 2,
  input: z.object({ eventId: eventIdSchema, competitorId: competitorIdSchema }),
  output: z.object({
    className: z.string(),
    classId: z.number(),
    presentation: presentationSchema,
    result: resultSchema.extend({ startTime: z.string().nullable() }),
    splits: z
      .array(z.object({ controlCode: z.number(), timeSeconds: z.number().nullable() }))
      .nullable(),
  }),
  async handler(ctx, input) {
    const competitor = await ctx.db.competitor.findFirst({
      where: { id: input.competitorId, class: { eventId: input.eventId } },
      select: { id: true, classId: true },
    });
    if (!competitor) throw notFound('Competitor');
    const { visibility, cls, classVisibility } = await loadClassWithVisibility(
      ctx,
      input.eventId,
      competitor.classId,
    );
    if (!visibility.canReadResults) {
      throw new McpToolError('NOT_PUBLISHED', 'Results of this event are not published.');
    }
    const rows = await ctx.db.competitor.findMany({
      where: { classId: cls.id },
      take: 5000,
      select: {
        id: true,
        firstname: true,
        lastname: true,
        status: true,
        time: true,
        startTime: true,
        organisation: { select: { name: true } },
      },
    });
    const presented = presentResults(rows, classVisibility);
    const result = presented.find((row) => row.competitorId === competitor.id);
    if (!result) throw notFound('Competitor');
    const splits = classVisibility.splitsVisible
      ? await ctx.db.split.findMany({
          where: { competitorId: competitor.id },
          orderBy: { id: 'asc' },
          select: { controlCode: true, time: true },
        })
      : null;
    return {
      className: cls.name,
      classId: cls.id,
      presentation: presentation(classVisibility),
      result: {
        ...result,
        startTime: iso(rows.find((row) => row.id === competitor.id)?.startTime),
      },
      splits:
        splits &&
        inRunOrder(splits).map((split) => ({
          controlCode: split.controlCode,
          timeSeconds: split.time,
        })),
    };
  },
});

export const resultsTools = [getClassResults, getCompetitorResult];
