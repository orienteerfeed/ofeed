import { sourceCapabilities, type EventDataSource, type SourceConnection } from '@repo/event-core';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { NotFoundError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { IOF_DATA_PAYLOADS } from '../event/data-source.guard.js';
import { requireEventPermission } from '../organizer/access.service.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

/** One document type the event received through its channel. */
export interface ReceivedPayload {
  sourceType: string;
  payloadType: string;
  lastSuccessfulImportAt: Date | null;
  successCount: number;
}

/**
 * What OFeed knows about the way competition data reach the event
 * (docs/specs/event-creation-wizard.md). Evidence only: an instruction that
 * was read or copied is not a connection, and no data before the event is not
 * a failure. Counts and timestamps, no personal data and no result values.
 */
export interface EventSourceConnection {
  eventId: string;
  source: EventDataSource | null;
  connection: SourceConnection | null;
  /** The event password the timing software signs in with exists and has not expired. */
  credentialsConfigured: boolean;
  credentialsExpireAt: Date | null;
  /** MeOS needs a competition binding besides the password. */
  meosBindingConfigured: boolean;
  received: ReceivedPayload[];
  lastReceivedAt: Date | null;
  lastPayloadType: string | null;
  /** Last applied ORIS synchronization. */
  lastSyncAt: Date | null;
  classes: number;
  competitors: number;
  competitorsWithResult: number;
}

/** Import states that belong to the source's channel; all of them for an unconfigured event. */
function receivedWhere(
  eventId: string,
  source: EventDataSource | null,
): Prisma.EventImportStateWhereInput | null {
  const base = { eventId, lastSuccessfulImportAt: { not: null } };
  switch (sourceCapabilities(source).connection) {
    case 'QUICKEVENT':
    case 'IOF_XML':
      return { ...base, sourceType: 'IOF_XML' };
    case 'MEOS':
      return { ...base, sourceType: 'MEOS' };
    case 'ORIS':
      return null;
    default:
      return source === null ? base : null;
  }
}

/** Shared by the connection status and the checklist; no authorization. */
export async function loadSourceConnection(
  db: Db,
  event: { id: string; dataSource: EventDataSource | null },
  now: Date,
): Promise<EventSourceConnection> {
  const where = receivedWhere(event.id, event.dataSource);
  const [password, binding, received, syncRun, classes, competitors, competitorsWithResult] =
    await Promise.all([
      db.eventPassword.findUnique({
        where: { eventId: event.id },
        select: { expiresAt: true },
      }),
      db.eventMeosBinding.findUnique({ where: { eventId: event.id }, select: { id: true } }),
      where
        ? db.eventImportState.findMany({
            where,
            select: {
              sourceType: true,
              payloadType: true,
              lastSuccessfulImportAt: true,
              successCount: true,
            },
            orderBy: { lastSuccessfulImportAt: 'desc' },
          })
        : [],
      event.dataSource === 'ORIS'
        ? db.externalSyncRun.findFirst({
            where: { eventId: event.id, provider: 'ORIS', status: 'APPLIED' },
            orderBy: { startedAt: 'desc' },
            select: { finishedAt: true, startedAt: true },
          })
        : null,
      db.class.count({ where: { eventId: event.id } }),
      db.competitor.count({ where: { class: { eventId: event.id } } }),
      db.competitor.count({ where: { class: { eventId: event.id }, finishTime: { not: null } } }),
    ]);
  const latest = received[0] ?? null;
  return {
    eventId: event.id,
    source: event.dataSource,
    connection: sourceCapabilities(event.dataSource).connection,
    credentialsConfigured: password !== null && password.expiresAt > now,
    credentialsExpireAt: password?.expiresAt ?? null,
    meosBindingConfigured: binding !== null,
    received: received.map((row) => ({ ...row, sourceType: String(row.sourceType) })),
    lastReceivedAt: latest?.lastSuccessfulImportAt ?? null,
    lastPayloadType: latest?.payloadType ?? null,
    lastSyncAt: syncRun ? (syncRun.finishedAt ?? syncRun.startedAt) : null,
    classes,
    competitors,
    competitorsWithResult,
  };
}

/** Whether the event has received competition data through its channel. */
export function hasReceivedCompetitionData(connection: EventSourceConnection): boolean {
  if (connection.connection === 'MEOS') return connection.received.length > 0;
  return connection.received.some((row) =>
    (IOF_DATA_PAYLOADS as readonly string[]).includes(row.payloadType),
  );
}

/** Needs `event.read`; the event password itself is never returned. */
export async function getEventSourceConnection(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  now: Date = new Date(),
): Promise<EventSourceConnection> {
  await requireEventPermission(db, auth, eventId, 'event.read');
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { id: true, dataSource: true },
  });
  if (!event) throw new NotFoundError('Event not found');
  return loadSourceConnection(db, event, now);
}
