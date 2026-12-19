import { z } from 'zod';
import env from '../../../config/env.js';
import {
  resolveClassVisibility,
  resolveEventVisibility,
  type ClassVisibility,
  type EventVisibility,
} from '../../visibility/event-visibility.policy.js';
import { notFound, type McpToolContext } from '../mcp-tool.js';

export const eventIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid event id')
  .describe('OFeed event id');

export const classIdSchema = z.number().int().positive().max(2_147_483_647).describe('Class id');
export const competitorIdSchema = z
  .number()
  .int()
  .positive()
  .max(2_147_483_647)
  .describe('Competitor id');

export const limitSchema = (max: number, fallback: number) =>
  z.number().int().min(1).max(max).default(fallback).describe(`Page size (1-${max})`);

export const cursorSchema = z
  .string()
  .max(64)
  .regex(/^\d+$/)
  .optional()
  .describe('Opaque cursor from a previous page');

export const eventUrl = (eventId: string) =>
  `${env.CLIENT_APP_URL.replace(/\/$/, '')}/events/${encodeURIComponent(eventId)}`;

export const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);

/**
 * Visibility for the calling connector. Staff access is only used when the
 * user granted `organizer:read`; otherwise a staff member sees what the public sees.
 */
export function eventVisibility(ctx: McpToolContext, eventId: string): Promise<EventVisibility> {
  return resolveEventVisibility(ctx.db, ctx.auth, eventId, {
    allowStaffAccess: ctx.hasScope('organizer:read'),
    now: ctx.now,
  });
}

export async function loadClassWithVisibility(
  ctx: McpToolContext,
  eventId: string,
  classId: number,
): Promise<{
  visibility: EventVisibility;
  cls: {
    id: number;
    name: string;
    resultListMode: string | null;
    courseId: number | null;
    length: number | null;
    climb: number | null;
  };
  classVisibility: ClassVisibility;
}> {
  const visibility = await eventVisibility(ctx, eventId);
  const cls = await ctx.db.class.findFirst({
    where: { id: classId, eventId },
    select: {
      id: true,
      name: true,
      resultListMode: true,
      courseId: true,
      length: true,
      climb: true,
    },
  });
  if (!cls) throw notFound('Class');
  const map = await resolveClassVisibility(ctx.db, visibility, [cls], ctx.now);
  return { visibility, cls, classVisibility: map.get(cls.id)! };
}

export const fullName = (row: { firstname: string; lastname: string }) =>
  `${row.firstname} ${row.lastname}`.trim();

export const decodeCursor = (cursor: string | undefined) => (cursor ? Number(cursor) : 0);
export const nextCursor = (offset: number, pageSize: number, returned: number, total: number) =>
  offset + returned < total && returned === pageSize ? String(offset + returned) : null;

export const DATA_NOTICE =
  'Data come from OFeed and the timing systems of the organizer; results may be provisional until marked official.';
