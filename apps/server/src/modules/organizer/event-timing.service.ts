import { z } from 'zod';
import {
  getRuleset,
  resolveTimingPrecision,
  TIMING_PRECISION_MS,
  TIMING_PRECISIONS,
  UnknownRulesetError,
  type Ruleset,
  type TimingPrecision,
} from '@repo/event-core';
import { setEventTimingPrecisionInputSchema } from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ValidationError } from '../../exceptions/index.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { requireEventPermission } from './access.service.js';
import { writeAudit } from './audit.js';

export interface EventTimingSettings {
  eventId: string;
  precision: TimingPrecision;
  precisionMs: number;
  allowedPrecisions: TimingPrecision[];
  rulesetId: string | null;
  rulesetVersion: string | null;
}

function parse<T extends z.ZodType>(schema: T, input: unknown, label: string): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const detail = result.error.issues
    .map((issue) => `${issue.path.map(String).join('.') || label}: ${issue.message}`)
    .join('; ');
  throw new ValidationError(`Invalid ${label}: ${detail}`);
}

/** The persisted ruleset of the event, or `null` when the event has none (no federation rules). */
function eventRuleset(rulesetId: string | null, rulesetVersion: string | null): Ruleset | null {
  if (!rulesetId || !rulesetVersion) return null;
  try {
    return getRuleset(rulesetId, rulesetVersion);
  } catch (error) {
    if (error instanceof UnknownRulesetError) {
      throw new ValidationError(
        `The event uses ruleset ${rulesetId} ${rulesetVersion}, which this server does not know.`,
      );
    }
    throw error;
  }
}

/**
 * Throws a ValidationError when the event's ruleset does not allow the
 * precision. Events without a ruleset accept every precision.
 */
export function assertTimingPrecisionAllowed(
  event: { rulesetId: string | null; rulesetVersion: string | null },
  precision: TimingPrecision,
): void {
  const ruleset = eventRuleset(event.rulesetId, event.rulesetVersion);
  if (!ruleset) return;
  const { violation } = resolveTimingPrecision(ruleset, precision);
  if (violation) throw new ValidationError(violation.message);
}

function settingsOf(event: {
  id: string;
  timingPrecision: TimingPrecision;
  rulesetId: string | null;
  rulesetVersion: string | null;
}): EventTimingSettings {
  const ruleset = eventRuleset(event.rulesetId, event.rulesetVersion);
  return {
    eventId: event.id,
    precision: event.timingPrecision,
    precisionMs: TIMING_PRECISION_MS[event.timingPrecision],
    allowedPrecisions: ruleset ? [...ruleset.timing.allowedPrecisions] : [...TIMING_PRECISIONS],
    rulesetId: event.rulesetId,
    rulesetVersion: event.rulesetVersion,
  };
}

const timingSelect = {
  id: true,
  timingPrecision: true,
  rulesetId: true,
  rulesetVersion: true,
} as const;

export async function getEventTimingSettings(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<EventTimingSettings> {
  await requireEventPermission(db, auth, eventId, 'event.read');
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: timingSelect });
  return settingsOf(event);
}

/**
 * Sets whether official times are computed in whole seconds, tenths or
 * hundredths. Raw evidence keeps millisecond resolution, so changing the
 * precision re-derives results without losing data.
 */
export async function setEventTimingPrecision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<EventTimingSettings> {
  const data = parse(setEventTimingPrecisionInputSchema, input, 'timing precision');
  const access = await requireEventPermission(db, auth, data.eventId, 'event.update');
  return db.$transaction(async (tx) => {
    const event = await tx.event.findUniqueOrThrow({
      where: { id: data.eventId },
      select: timingSelect,
    });
    assertTimingPrecisionAllowed(event, data.precision);
    if (event.timingPrecision === data.precision) return settingsOf(event);
    const updated = await tx.event.update({
      where: { id: data.eventId },
      data: { timingPrecision: data.precision },
      select: timingSelect,
    });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId: data.eventId,
      organizationId: access.organizationId,
      action: 'event.timing.precision',
      targetType: 'event',
      targetId: data.eventId,
      details: { from: event.timingPrecision, to: data.precision },
    });
    return settingsOf(updated);
  });
}
