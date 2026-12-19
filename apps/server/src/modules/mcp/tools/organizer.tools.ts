import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '../../../generated/prisma/client.js';
import { getEventOverview } from '../../event-overview/event-overview.service.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { writeAudit } from '../../organizer/audit.js';
import { staffEventWhere } from '../../organizer/event-filters.js';
import {
  PROPOSAL_TTL_MS,
  canonicalJson,
  payloadHash,
} from '../../operation-proposal/operation-proposal.service.js';
import { McpToolError, defineTool, notFound } from '../mcp-tool.js';
import { eventIdSchema, eventUrl, iso, limitSchema } from './common.js';

/**
 * Fields a connector may change on an event (R3). Everything else (dates,
 * entry windows, fees, publication, payments, members) is intentionally absent;
 * unknown keys are rejected so no mass assignment is possible.
 */
export const eventUpdateChangesSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    organizer: z.string().trim().max(255).nullable(),
    location: z.string().trim().max(255).nullable(),
    latitude: z.number().min(-90).max(90).nullable(),
    longitude: z.number().min(-180).max(180).nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one field to change');

export type EventUpdateChanges = z.infer<typeof eventUpdateChangesSchema>;
const EDITABLE = ['name', 'organizer', 'location', 'latitude', 'longitude'] as const;

export const listMyEvents = defineTool({
  name: 'list_my_events',
  title: 'List my organized events',
  description: 'Events where the user is the author or a team member, including unpublished ones.',
  risk: 'R1',
  category: 'read',
  scopes: ['organizer:read'],
  weight: 1,
  input: z.object({
    period: z.enum(['upcoming', 'past', 'all']).default('upcoming'),
    limit: limitSchema(50, 20),
  }),
  output: z.object({
    events: z.array(
      z.object({
        eventId: z.string(),
        name: z.string(),
        date: z.string(),
        published: z.boolean(),
        role: z.string(),
        url: z.string(),
      }),
    ),
  }),
  async handler(ctx, input) {
    const userId = ctx.principal.userId;
    const dateFilter: Prisma.EventWhereInput =
      input.period === 'upcoming'
        ? { date: { gte: new Date(ctx.now.getTime() - 86_400_000) } }
        : input.period === 'past'
          ? { date: { lt: ctx.now } }
          : {};
    const rows = await ctx.db.event.findMany({
      where: { AND: [staffEventWhere(userId), dateFilter] },
      orderBy: [{ date: input.period === 'past' ? 'desc' : 'asc' }, { id: 'asc' }],
      take: input.limit,
      select: {
        id: true,
        name: true,
        date: true,
        published: true,
        authorId: true,
        members: {
          where: { userId },
          select: { roles: { select: { role: true } } },
          take: 1,
        },
      },
    });
    return {
      events: rows.map((row) => ({
        eventId: row.id,
        name: row.name,
        date: row.date.toISOString(),
        published: row.published,
        role:
          row.authorId === userId
            ? 'AUTHOR'
            : row.members[0]?.roles.map((entry) => entry.role).join(',') || 'MEMBER',
        url: eventUrl(row.id),
      })),
    };
  },
});

export const getEventConfiguration = defineTool({
  name: 'get_event_configuration',
  title: 'Get event configuration',
  description:
    'Configuration of an event the user manages: publication, entry window, timing, split publication, start mode, payments readiness and class count.',
  risk: 'R1',
  category: 'read',
  scopes: ['organizer:read'],
  weight: 2,
  input: z.object({ eventId: eventIdSchema }),
  output: z.object({
    eventId: z.string(),
    name: z.string(),
    organizer: z.string().nullable(),
    location: z.string().nullable(),
    latitude: z.number().nullable(),
    longitude: z.number().nullable(),
    date: z.string(),
    timezone: z.string(),
    published: z.boolean(),
    discipline: z.string(),
    defaultStartMode: z.string(),
    timingPrecision: z.string(),
    splitPublicationMode: z.string(),
    splitPublicationAt: z.string().nullable(),
    entriesOpenAt: z.string().nullable(),
    entriesCloseAt: z.string().nullable(),
    lateEntrySurchargePercent: z.number().nullable(),
    currency: z.string(),
    classes: z.number(),
    managementMode: z.string(),
    dataSource: z.string().nullable(),
    version: z.string(),
  }),
  async handler(ctx, input) {
    await requireEventPermission(ctx.db, ctx.auth, input.eventId, 'event.read');
    const event = await ctx.db.event.findUnique({
      where: { id: input.eventId },
      select: {
        id: true,
        name: true,
        organizer: true,
        location: true,
        latitude: true,
        longitude: true,
        date: true,
        timezone: true,
        published: true,
        discipline: true,
        defaultStartMode: true,
        timingPrecision: true,
        splitPublicationMode: true,
        splitPublicationAt: true,
        entriesOpenAt: true,
        entriesCloseAt: true,
        lateEntryFeePercent: true,
        managementMode: true,
        dataSource: true,
        updatedAt: true,
        currency: { select: { iso4217Alpha3: true } },
        _count: { select: { classes: true } },
      },
    });
    if (!event) throw notFound('Event');
    return {
      eventId: event.id,
      name: event.name,
      organizer: event.organizer,
      location: event.location,
      latitude: event.latitude,
      longitude: event.longitude,
      date: event.date.toISOString(),
      timezone: event.timezone,
      published: event.published,
      discipline: event.discipline,
      defaultStartMode: event.defaultStartMode,
      timingPrecision: event.timingPrecision,
      splitPublicationMode: event.splitPublicationMode,
      splitPublicationAt: iso(event.splitPublicationAt),
      entriesOpenAt: iso(event.entriesOpenAt),
      entriesCloseAt: iso(event.entriesCloseAt),
      lateEntrySurchargePercent: event.lateEntryFeePercent?.toNumber() ?? null,
      currency: event.currency.iso4217Alpha3,
      classes: event._count.classes,
      managementMode: event.managementMode,
      dataSource: event.dataSource ? String(event.dataSource) : null,
      version: event.updatedAt.toISOString(),
    };
  },
});

export const getEventReadiness = defineTool({
  name: 'get_event_readiness',
  title: 'Get event readiness',
  description:
    'Preparation checklist of an event the user manages: setup tasks, their progress and recommended deadlines, and key milestones.',
  risk: 'R1',
  category: 'read',
  scopes: ['organizer:read'],
  weight: 4,
  input: z.object({ eventId: eventIdSchema }),
  output: z.object({
    tasks: z.array(
      z.object({
        key: z.string(),
        phase: z.string(),
        done: z.boolean(),
        optional: z.boolean(),
        dueAt: z.string().nullable(),
        completed: z.number().nullable(),
        total: z.number().nullable(),
        external: z.boolean(),
        awaitingExternal: z.boolean(),
        overdue: z.boolean(),
      }),
    ),
    milestones: z.array(z.object({ key: z.string(), at: z.string() })),
  }),
  async handler(ctx, input) {
    const overview = await getEventOverview(ctx.db, ctx.auth, input.eventId, ctx.now);
    return {
      tasks: overview.tasks.map((task) => ({
        key: task.key,
        phase: task.phase,
        done: task.done,
        optional: task.optional,
        dueAt: iso(task.dueAt),
        completed: task.completed,
        total: task.total,
        external: task.external,
        awaitingExternal: task.awaitingExternal,
        overdue:
          !task.done && !task.awaitingExternal && task.dueAt !== null && task.dueAt < ctx.now,
      })),
      milestones: overview.milestones.map((milestone) => ({
        key: milestone.key,
        at: milestone.at.toISOString(),
      })),
    };
  },
});

export const getEventPublicationStatus = defineTool({
  name: 'get_event_publication_status',
  title: 'Get event publication status',
  description:
    'What the public can see of an event the user manages: event, start list revisions, results and split publication per class.',
  risk: 'R1',
  category: 'read',
  scopes: ['organizer:read'],
  weight: 2,
  input: z.object({ eventId: eventIdSchema }),
  output: z.object({
    eventPublished: z.boolean(),
    startList: z.object({
      latestRevision: z.number().nullable(),
      latestStatus: z.string().nullable(),
      publishedAt: z.string().nullable(),
    }),
    splitPublicationMode: z.string(),
    splitPublicationAt: z.string().nullable(),
    resultsOfficialAt: z.string().nullable(),
    classesHidingRanks: z.array(z.string()),
  }),
  async handler(ctx, input) {
    await requireEventPermission(ctx.db, ctx.auth, input.eventId, 'event.read');
    const event = await ctx.db.event.findUnique({
      where: { id: input.eventId },
      select: {
        published: true,
        splitPublicationMode: true,
        splitPublicationAt: true,
        resultsOfficialAt: true,
        resultsOfficialManuallySetAt: true,
        startListRevisions: {
          orderBy: { revision: 'desc' },
          take: 1,
          select: { revision: true, status: true, publishedAt: true },
        },
        classes: {
          where: { resultListMode: { in: ['Unordered', 'UnorderedNoTimes'] } },
          select: { name: true },
          take: 200,
        },
      },
    });
    if (!event) throw notFound('Event');
    const revision = event.startListRevisions[0];
    return {
      eventPublished: event.published,
      startList: {
        latestRevision: revision?.revision ?? null,
        latestStatus: revision?.status ?? null,
        publishedAt: iso(revision?.publishedAt),
      },
      splitPublicationMode: event.splitPublicationMode,
      splitPublicationAt: iso(event.splitPublicationAt),
      resultsOfficialAt: iso(event.resultsOfficialAt ?? event.resultsOfficialManuallySetAt),
      classesHidingRanks: event.classes.map((cls) => cls.name),
    };
  },
});

const changeSchema = z.object({
  field: z.string(),
  from: z.union([z.string(), z.number(), z.null()]),
  to: z.union([z.string(), z.number(), z.null()]),
});

export const previewEventUpdate = defineTool({
  name: 'preview_event_update',
  title: 'Preview event update',
  description:
    'Shows exactly what would change for descriptive event fields (name, organizer, location, coordinates) and returns a previewId valid for 15 minutes. Nothing changes until apply_event_update. Show the diff to the user first.',
  risk: 'R3',
  category: 'read',
  scopes: ['organizer:read', 'events:write'],
  feature: 'organizerWrites',
  weight: 3,
  input: z.object({ eventId: eventIdSchema, changes: eventUpdateChangesSchema }),
  output: z.object({
    previewId: z.string().nullable(),
    changes: z.array(changeSchema),
    expiresAt: z.string().nullable(),
    version: z.string(),
  }),
  async handler(ctx, input) {
    await requireEventPermission(ctx.db, ctx.auth, input.eventId, 'event.update');
    const event = await ctx.db.event.findUnique({
      where: { id: input.eventId },
      select: {
        name: true,
        organizer: true,
        location: true,
        latitude: true,
        longitude: true,
        updatedAt: true,
      },
    });
    if (!event) throw notFound('Event');
    const changes = EDITABLE.filter((field) => field in input.changes)
      .map((field) => ({ field, from: event[field], to: input.changes[field] ?? null }))
      .filter((change) => change.from !== change.to);
    const version = event.updatedAt.toISOString();
    if (changes.length === 0) return { previewId: null, changes: [], expiresAt: null, version };
    const payload = { eventId: input.eventId, changes: input.changes } as Prisma.InputJsonValue;
    const proposal = await ctx.db.mcpOperationProposal.create({
      data: {
        id: randomUUID(),
        kind: 'EVENT_UPDATE',
        userId: ctx.principal.userId,
        clientRowId: ctx.principal.clientRowId,
        grantId: ctx.principal.grantId,
        eventId: input.eventId,
        targetType: 'Event',
        targetId: input.eventId,
        payload,
        payloadHash: payloadHash(payload),
        resourceVersion: version,
        idempotencyKey: `preview:${randomUUID()}`,
        expiresAt: new Date(ctx.now.getTime() + PROPOSAL_TTL_MS),
      },
    });
    return {
      previewId: proposal.id,
      changes,
      expiresAt: proposal.expiresAt.toISOString(),
      version,
    };
  },
});

export const applyEventUpdate = defineTool({
  name: 'apply_event_update',
  title: 'Apply event update',
  description:
    'Applies a change previewed with preview_event_update by the same connection. Rejected when the event changed since the preview or the preview expired.',
  risk: 'R3',
  category: 'write',
  scopes: ['organizer:read', 'events:write'],
  feature: 'organizerWrites',
  weight: 5,
  input: z.object({ previewId: z.string().uuid() }),
  output: z.object({ eventId: z.string(), applied: z.array(z.string()), version: z.string() }),
  async handler(ctx, input) {
    const proposal = await ctx.db.mcpOperationProposal.findFirst({
      where: {
        id: input.previewId,
        userId: ctx.principal.userId,
        grantId: ctx.principal.grantId,
        kind: 'EVENT_UPDATE',
      },
    });
    if (!proposal) throw notFound('Preview');
    if (proposal.status !== 'PENDING') {
      throw new McpToolError('CONFLICT', 'This preview was already used or is no longer valid.');
    }
    if (proposal.expiresAt <= ctx.now) {
      throw new McpToolError('CONFLICT', 'The preview expired. Create a new preview.');
    }
    // Permission is re-checked at apply time; a role removed since the preview blocks the change.
    await requireEventPermission(ctx.db, ctx.auth, proposal.eventId, 'event.update');
    const parsedPayload = z
      .object({ eventId: z.string(), changes: eventUpdateChangesSchema })
      .parse(proposal.payload);
    if (canonicalJson(parsedPayload.eventId) !== canonicalJson(proposal.eventId))
      throw notFound('Preview');
    const changes = parsedPayload.changes;
    const fields = EDITABLE.filter((field) => field in changes);
    const result = await ctx.db.$transaction(async (tx) => {
      const claimed = await tx.mcpOperationProposal.updateMany({
        where: { id: proposal.id, status: 'PENDING' },
        data: { status: 'EXECUTED', decidedAt: ctx.now, executedAt: ctx.now },
      });
      if (claimed.count !== 1) {
        throw new McpToolError('CONFLICT', 'This preview was already used or is no longer valid.');
      }
      const updated = await tx.event.updateMany({
        where: { id: proposal.eventId, updatedAt: new Date(proposal.resourceVersion ?? 0) },
        data: Object.fromEntries(fields.map((field) => [field, changes[field] ?? null])),
      });
      if (updated.count !== 1) {
        throw new McpToolError(
          'CONFLICT',
          'The event changed since the preview. Read the configuration again and create a new preview.',
        );
      }
      await writeAudit(tx, {
        actorId: ctx.principal.userId,
        eventId: proposal.eventId,
        action: 'mcp.event.update',
        targetType: 'Event',
        targetId: proposal.eventId,
        details: {
          fields,
          clientRowId: ctx.principal.clientRowId,
          grantId: ctx.principal.grantId,
          proposalId: proposal.id,
        },
        correlationId: ctx.correlationId,
      });
      return tx.event.findUniqueOrThrow({
        where: { id: proposal.eventId },
        select: { updatedAt: true },
      });
    });
    return { eventId: proposal.eventId, applied: fields, version: result.updatedAt.toISOString() };
  },
});

export const organizerTools = [
  listMyEvents,
  getEventConfiguration,
  getEventReadiness,
  getEventPublicationStatus,
  previewEventUpdate,
  applyEventUpdate,
];
