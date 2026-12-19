import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import { computeEventStatusSummary } from '../../event/event.status.service.js';
import { resolveClassVisibility } from '../../visibility/event-visibility.policy.js';
import { McpToolError, defineTool } from '../mcp-tool.js';
import {
  DATA_NOTICE,
  classIdSchema,
  cursorSchema,
  decodeCursor,
  eventIdSchema,
  eventUrl,
  eventVisibility,
  fullName,
  iso,
  limitSchema,
  loadClassWithVisibility,
  nextCursor,
} from './common.js';

const DAY = 86_400_000;

const eventSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  date: z.string(),
  timezone: z.string(),
  location: z.string().nullable(),
  organizer: z.string().nullable(),
  country: z.string().nullable(),
  sport: z.string(),
  discipline: z.string(),
  lifecycle: z.string(),
  entries: z.string(),
  results: z.string(),
  url: z.string(),
});

const eventSelect = {
  id: true,
  name: true,
  date: true,
  timezone: true,
  location: true,
  organizer: true,
  published: true,
  discipline: true,
  entriesOpenAt: true,
  entriesCloseAt: true,
  resultsOfficialAt: true,
  resultsOfficialManuallySetAt: true,
  externalSource: true,
  externalEventId: true,
  country: { select: { countryCode: true } },
  sport: { select: { name: true } },
} satisfies Prisma.EventSelect;

type EventRow = Prisma.EventGetPayload<{ select: typeof eventSelect }>;

function summarize(row: EventRow, now: Date) {
  const status = computeEventStatusSummary({
    id: row.id,
    published: row.published,
    date: row.date,
    timezone: row.timezone,
    entriesOpenAt: row.entriesOpenAt,
    entriesCloseAt: row.entriesCloseAt,
    resultsOfficialAt: row.resultsOfficialAt,
    resultsOfficialManuallySetAt: row.resultsOfficialManuallySetAt,
    externalSource: row.externalSource,
    externalEventId: row.externalEventId,
    hasResultData: false,
    now,
  } as Parameters<typeof computeEventStatusSummary>[0]);
  return {
    id: row.id,
    name: row.name,
    date: row.date.toISOString(),
    timezone: row.timezone,
    location: row.location,
    organizer: row.organizer,
    country: row.country?.countryCode ?? null,
    sport: row.sport.name,
    discipline: row.discipline,
    lifecycle: status.lifecycle,
    entries: status.entries,
    results: status.results === 'NONE' && status.lifecycle === 'DONE' ? 'UNKNOWN' : status.results,
    url: eventUrl(row.id),
  };
}

export const searchEvents = defineTool({
  name: 'search_events',
  title: 'Search events',
  description:
    'Search published orienteering events by name, date range, country, sport, discipline or status (upcoming, live, recent, open_for_entries). Returns summaries with links; use get_event for details.',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 1,
  input: z.object({
    query: z
      .string()
      .trim()
      .max(100)
      .optional()
      .describe('Text in the event name, organizer or location'),
    from: z.string().date().optional().describe('Earliest event date (YYYY-MM-DD)'),
    to: z
      .string()
      .date()
      .optional()
      .describe('Latest event date (YYYY-MM-DD); range at most 366 days'),
    country: z
      .string()
      .trim()
      .length(2)
      .toUpperCase()
      .optional()
      .describe('ISO 3166-1 alpha-2 country code'),
    sport: z.string().trim().max(50).optional(),
    discipline: z
      .enum([
        'SPRINT',
        'MIDDLE',
        'LONG',
        'ULTRALONG',
        'NIGHT',
        'KNOCKOUT_SPRINT',
        'RELAY',
        'SPRINT_RELAY',
        'TEAMS',
        'OTHER',
      ])
      .optional(),
    status: z.enum(['upcoming', 'live', 'recent', 'open_for_entries']).optional(),
    limit: limitSchema(50, 20),
    cursor: cursorSchema,
  }),
  output: z.object({ events: z.array(eventSummarySchema), nextCursor: z.string().nullable() }),
  async handler(ctx, input) {
    const now = ctx.now;
    const where: Prisma.EventWhereInput = { published: true, demo: false };
    const and: Prisma.EventWhereInput[] = [];
    const from = input.from ? new Date(`${input.from}T00:00:00Z`) : null;
    const to = input.to ? new Date(`${input.to}T23:59:59Z`) : null;
    if (
      from &&
      to &&
      (to.getTime() < from.getTime() || to.getTime() - from.getTime() > 366 * DAY)
    ) {
      throw new McpToolError(
        'INVALID_INPUT',
        'The date range must be ascending and at most 366 days.',
      );
    }
    if (from) and.push({ date: { gte: from } });
    if (to) and.push({ date: { lte: to } });
    if (input.query) {
      and.push({
        OR: [
          { name: { contains: input.query } },
          { organizer: { contains: input.query } },
          { location: { contains: input.query } },
        ],
      });
    }
    if (input.country) and.push({ countryId: input.country });
    if (input.sport) and.push({ sport: { name: input.sport } });
    if (input.discipline) and.push({ discipline: input.discipline });
    switch (input.status) {
      case 'upcoming':
        and.push({ date: { gte: new Date(now.getTime() - DAY / 2) } });
        break;
      case 'live':
        and.push({
          date: { gte: new Date(now.getTime() - DAY), lte: new Date(now.getTime() + DAY / 2) },
        });
        break;
      case 'recent':
        and.push({ date: { gte: new Date(now.getTime() - 30 * DAY), lte: now } });
        break;
      case 'open_for_entries':
        and.push({
          OR: [{ entriesOpenAt: null }, { entriesOpenAt: { lte: now } }],
        });
        and.push({
          OR: [
            { entriesCloseAt: { gte: now } },
            { entriesCloseAt: null, entriesOpenAt: { lte: now } },
          ],
        });
        break;
      default:
        break;
    }
    if (and.length > 0) where.AND = and;
    const offset = decodeCursor(input.cursor);
    const ascending = input.status !== 'recent';
    const rows = await ctx.db.event.findMany({
      where,
      select: eventSelect,
      orderBy: [{ date: ascending ? 'asc' : 'desc' }, { id: 'asc' }],
      skip: offset,
      take: input.limit + 1,
    });
    const page = rows.slice(0, input.limit);
    let events = page.map((row) => summarize(row, now));
    if (input.status === 'live') events = events.filter((event) => event.lifecycle === 'LIVE');
    if (input.status === 'open_for_entries')
      events = events.filter((event) => event.entries === 'OPEN');
    return {
      events,
      nextCursor: rows.length > input.limit ? String(offset + input.limit) : null,
    };
  },
});

export const getEvent = defineTool({
  name: 'get_event',
  title: 'Get event',
  description:
    'Event details: date, place, organizer, status, entry deadlines, classes summary and links. Unpublished events are only visible to their staff with the organizer:read permission.',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 1,
  input: z.object({ eventId: eventIdSchema }),
  output: eventSummarySchema.extend({
    published: z.boolean(),
    entriesOpenAt: z.string().nullable(),
    entriesCloseAt: z.string().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    classCount: z.number(),
    currency: z.string(),
    officialResultsAt: z.string().nullable(),
    notice: z.string(),
  }),
  async handler(ctx, input) {
    await eventVisibility(ctx, input.eventId);
    const row = await ctx.db.event.findUnique({
      where: { id: input.eventId },
      select: {
        ...eventSelect,
        latitude: true,
        longitude: true,
        currency: { select: { iso4217Alpha3: true } },
        _count: { select: { classes: true } },
      },
    });
    if (!row) throw new McpToolError('NOT_FOUND', 'Resource not found or not accessible');
    return {
      ...summarize(row, ctx.now),
      published: row.published,
      entriesOpenAt: iso(row.entriesOpenAt),
      entriesCloseAt: iso(row.entriesCloseAt),
      latitude: row.latitude,
      longitude: row.longitude,
      classCount: row._count.classes,
      currency: row.currency.iso4217Alpha3,
      officialResultsAt: iso(row.resultsOfficialAt ?? row.resultsOfficialManuallySetAt),
      notice: DATA_NOTICE,
    };
  },
});

export const listEventClasses = defineTool({
  name: 'list_event_classes',
  title: 'List event classes',
  description:
    'Classes (categories) of an event with course length, climb, controls, start mode, number of competitors and how results are presented.',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 1,
  input: z.object({ eventId: eventIdSchema }),
  output: z.object({
    classes: z.array(
      z.object({
        id: z.number(),
        name: z.string(),
        lengthMeters: z.number().nullable(),
        climbMeters: z.number().nullable(),
        controls: z.number().nullable(),
        startMode: z.string().nullable(),
        competitors: z.number(),
        capacity: z.number().nullable(),
        resultMode: z.string(),
        splitsAvailable: z.boolean(),
      }),
    ),
  }),
  async handler(ctx, input) {
    const visibility = await eventVisibility(ctx, input.eventId);
    const classes = await ctx.db.class.findMany({
      where: { eventId: input.eventId },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      take: 500,
      select: {
        id: true,
        name: true,
        length: true,
        climb: true,
        controlsCount: true,
        startMode: true,
        maxNumberOfCompetitors: true,
        resultListMode: true,
        _count: { select: { competitors: true } },
      },
    });
    const perClass = await resolveClassVisibility(ctx.db, visibility, classes, ctx.now);
    return {
      classes: classes.map((cls) => ({
        id: cls.id,
        name: cls.name,
        lengthMeters: cls.length,
        climbMeters: cls.climb,
        controls: cls.controlsCount,
        startMode: cls.startMode,
        competitors: cls._count.competitors,
        capacity: cls.maxNumberOfCompetitors,
        resultMode: perClass.get(cls.id)?.resultMode ?? 'Default',
        splitsAvailable: perClass.get(cls.id)?.splitsVisible ?? false,
      })),
    };
  },
});

export const getClassStartList = defineTool({
  name: 'get_class_start_list',
  title: 'Get class start list',
  description:
    'Published start list of one class: start time, bib, name and club. Not available before the start list is published.',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 2,
  input: z.object({
    eventId: eventIdSchema,
    classId: classIdSchema,
    limit: limitSchema(500, 200),
    cursor: cursorSchema,
  }),
  output: z.object({
    className: z.string(),
    entries: z.array(
      z.object({
        competitorId: z.number(),
        name: z.string(),
        club: z.string().nullable(),
        bib: z.number().nullable(),
        startTime: z.string().nullable(),
      }),
    ),
    nextCursor: z.string().nullable(),
  }),
  async handler(ctx, input) {
    const { visibility, cls } = await loadClassWithVisibility(ctx, input.eventId, input.classId);
    if (!visibility.canReadStartList) {
      throw new McpToolError('NOT_PUBLISHED', 'The start list of this event is not published yet.');
    }
    const offset = decodeCursor(input.cursor);
    const where = { classId: cls.id };
    const [total, rows] = await Promise.all([
      ctx.db.competitor.count({ where }),
      ctx.db.competitor.findMany({
        where,
        orderBy: [{ startTime: 'asc' }, { lastname: 'asc' }, { id: 'asc' }],
        skip: offset,
        take: input.limit,
        select: {
          id: true,
          firstname: true,
          lastname: true,
          bibNumber: true,
          startTime: true,
          organisation: { select: { name: true } },
        },
      }),
    ]);
    return {
      className: cls.name,
      entries: rows.map((row) => ({
        competitorId: row.id,
        name: fullName(row),
        club: row.organisation?.name ?? null,
        bib: row.bibNumber,
        startTime: iso(row.startTime),
      })),
      nextCursor: nextCursor(offset, input.limit, rows.length, total),
    };
  },
});

export const discoveryTools = [searchEvents, getEvent, listEventClasses, getClassStartList];
