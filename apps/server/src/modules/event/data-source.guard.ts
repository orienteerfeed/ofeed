import {
  DataSourceMismatchError,
  assertChannelAllowed,
  checkExternalIdWrite,
  type ChannelOrigin,
  externalIdWriteMessage,
  normalizeExternalId,
  type DataChannel,
  type DataSourceEvidence,
  type EventDataSource,
} from '@repo/event-core';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

/** IOF XML payloads that write classes, competitors or results. */
export const IOF_DATA_PAYLOADS = ['StartList', 'ResultList'] as const;

/**
 * Refuses an import channel that is not the event's data source (ADR 0022)
 * with `409 DATA_SOURCE_MISMATCH`, and a manual upload to a source whose data
 * arrive only from its software with `409 DATA_SOURCE_INTEGRATION_ONLY`.
 * Unknown events pass: the caller reports them in its own way.
 */
export async function requireDataChannel(
  db: Db,
  eventId: string,
  channel: DataChannel,
  origin: ChannelOrigin,
): Promise<void> {
  const event = await db.event.findUnique({ where: { id: eventId }, select: { dataSource: true } });
  assertDataChannel(event?.dataSource ?? null, channel, origin);
}

/** Synchronous variant for callers that already loaded `Event.dataSource`. */
export function assertDataChannel(
  source: EventDataSource | null | undefined,
  channel: DataChannel,
  origin: ChannelOrigin,
): void {
  try {
    assertChannelAllowed(source ?? null, channel, origin);
  } catch (error) {
    if (error instanceof DataSourceMismatchError) {
      throw new ConflictError(error.message, error.code);
    }
    throw error;
  }
}

/**
 * Who sends an upload, from how the request was authenticated (ADR 0022,
 * amendment 2026-12-19). The event password is the credential of the timing
 * software; a JWT belongs to a signed-in person. Headers, the IOF `creator`
 * or the user agent are never trusted for this.
 */
export function channelOriginOf(auth: { type?: string | null } | null | undefined): ChannelOrigin {
  return auth?.type === 'eventBasic' ? 'INTEGRATION' : 'USER';
}

/** What the event already holds from each import channel. */
export async function loadDataSourceEvidence(db: Db, eventId: string): Promise<DataSourceEvidence> {
  const [orisLinks, iof, meosUploads] = await Promise.all([
    db.externalRecordLink.count({
      where: { eventId, provider: 'ORIS', entityType: { in: ['CLASS', 'COMPETITOR'] } },
    }),
    db.eventImportState.findMany({
      where: { eventId, sourceType: 'IOF_XML', payloadType: { in: [...IOF_DATA_PAYLOADS] } },
      select: { creator: true },
    }),
    db.eventImportState.count({ where: { eventId, sourceType: 'MEOS' } }),
  ]);
  return {
    orisLinks,
    iofUploads: iof.length,
    iofCreators: iof.flatMap((row) => (row.creator ? [row.creator] : [])),
    meosUploads,
  };
}

/**
 * Refuses a manual (REST/GraphQL) `Competitor.externalId` write that would
 * break the event's id namespace (ADR 0022) with `409
 * EXTERNAL_ID_NOT_ALLOWED` or `409 EXTERNAL_ID_TAKEN`. Imports set the
 * value themselves and do not call this. `competitorId` is null for a new
 * competitor.
 */
export async function assertCompetitorExternalIdWrite(
  db: Db,
  eventId: string,
  competitorId: number | null,
  next: unknown,
): Promise<void> {
  const value = typeof next === 'string' ? normalizeExternalId(next) : null;
  if (value === null) return;
  const [event, current, other] = await Promise.all([
    db.event.findUnique({ where: { id: eventId }, select: { dataSource: true } }),
    competitorId === null
      ? null
      : db.competitor.findUnique({ where: { id: competitorId }, select: { externalId: true } }),
    db.competitor.findFirst({
      where: {
        class: { eventId },
        externalId: value,
        ...(competitorId === null ? {} : { NOT: { id: competitorId } }),
      },
      select: { id: true },
    }),
  ]);
  const source = event?.dataSource ?? null;
  const refusal = checkExternalIdWrite({
    source,
    next: value,
    current: current?.externalId ?? null,
    takenByOther: other !== null,
  });
  if (refusal && source) {
    throw new ConflictError(externalIdWriteMessage(refusal, source, value), refusal);
  }
}
