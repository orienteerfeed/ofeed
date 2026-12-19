import {
  canPublishLiveResults,
  detectDataSources,
  EVENT_DATA_SOURCES,
  planDataSourceChange,
  suggestDataSource,
  type EventDataSource,
} from '@repo/event-core';
import { setEventDataSourceInputSchema } from '@repo/shared';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { loadDataSourceEvidence } from '../event/data-source.guard.js';
import { requireEventPermission } from './access.service.js';
import { writeAudit } from './audit.js';

export interface EventDataSourceSettings {
  eventId: string;
  source: EventDataSource | null;
  /** Systems whose data the event already holds. */
  detected: EventDataSource[];
  /** Recommended source when none is set and the data come from one system. */
  suggested: EventDataSource | null;
  /** Whether the event is linked to an ORIS event (needed for source ORIS). */
  orisLinked: boolean;
  /**
   * Sources the event may switch to now. Data from another system lock the
   * others; deleting all event data unlocks them again.
   */
  allowed: EventDataSource[];
}

const select = { id: true, dataSource: true, externalSource: true, externalEventId: true } as const;

async function settingsOf(
  db: AppPrismaClient | Prisma.TransactionClient,
  event: {
    id: string;
    dataSource: EventDataSource | null;
    externalSource: string | null;
    externalEventId: string | null;
  },
): Promise<EventDataSourceSettings> {
  const evidence = await loadDataSourceEvidence(db, event.id);
  const orisLinked = event.externalSource === 'ORIS' && Boolean(event.externalEventId);
  return {
    eventId: event.id,
    source: event.dataSource,
    detected: detectDataSources(evidence),
    suggested: event.dataSource ? null : suggestDataSource(evidence),
    orisLinked,
    allowed: EVENT_DATA_SOURCES.filter(
      (source) =>
        (source !== 'ORIS' || orisLinked) && planDataSourceChange(source, evidence).allowed,
    ),
  };
}

export async function getEventDataSourceSettings(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<EventDataSourceSettings> {
  await requireEventPermission(db, auth, eventId, 'event.read');
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select });
  return settingsOf(db, event);
}

/** Who changes the source, for the audit record. */
export interface DataSourceActor {
  userId: number;
  organizationId: string | null;
}

/**
 * Sets the source inside the caller's transaction, which must hold the event
 * row lock (or have created the event). Refused with `409
 * DATA_SOURCE_LOCKED` when the event already holds data the new source could
 * not keep in sync; source ORIS needs an ORIS-linked event. Writes the audit
 * record. Authorization is the caller's job.
 */
export async function applyEventDataSource(
  tx: Prisma.TransactionClient,
  actor: DataSourceActor,
  eventId: string,
  source: EventDataSource | null,
): Promise<EventDataSourceSettings> {
  const event = await tx.event.findUniqueOrThrow({ where: { id: eventId }, select });
  if (event.dataSource === source) return settingsOf(tx, event);
  if (source === 'ORIS' && !(event.externalSource === 'ORIS' && event.externalEventId)) {
    throw new ValidationError(
      'Link the event to an ORIS event before choosing ORIS as its data source.',
    );
  }
  const change = planDataSourceChange(source, await loadDataSourceEvidence(tx, eventId));
  if ('sources' in change) {
    throw new ConflictError(
      `The event already holds data from ${change.sources.join(', ')}, which the new data ` +
        'source could not keep in sync without duplicates. Delete all event data to change it.',
      'DATA_SOURCE_LOCKED',
    );
  }
  const updated = await tx.event.update({
    where: { id: eventId },
    data: { dataSource: source },
    select,
  });
  // The timing software publishes its own results; do not keep an unused API key.
  if (!canPublishLiveResults(source)) {
    await tx.eventIntegration.deleteMany({ where: { eventId } });
  }
  await writeAudit(tx, {
    actorId: actor.userId,
    eventId,
    organizationId: actor.organizationId,
    action: 'event.data_source',
    targetType: 'event',
    targetId: eventId,
    details: { from: event.dataSource, to: source },
  });
  return settingsOf(tx, updated);
}

/**
 * Sets the system of record (ADR 0022); needs `event.integrations.manage`.
 * See `applyEventDataSource` for the rules.
 */
export async function setEventDataSource(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<EventDataSourceSettings> {
  const parsed = setEventDataSourceInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      `Invalid data source: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`,
    );
  }
  const { eventId, source } = parsed.data;
  const access = await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  return db.$transaction(async (tx) => {
    // Row lock: imports check the source inside their own transactions.
    await tx.$queryRaw`SELECT id FROM Event WHERE id = ${eventId} FOR UPDATE`;
    return applyEventDataSource(
      tx,
      { userId: access.userId, organizationId: access.organizationId },
      eventId,
      source,
    );
  });
}
