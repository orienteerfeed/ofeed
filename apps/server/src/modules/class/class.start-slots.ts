import type { EventDataSource } from '@repo/event-core';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { requiresStartSlot } from './class.capacity.js';

/**
 * What tells whether a class already has its start list. Select the event
 * part with {@link START_LIST_EVENT_SELECT}.
 */
export interface StartListPresence {
  effectiveStartMode: string;
  event: {
    dataSource?: EventDataSource | null;
    /** A published or locked start list of OFeed. */
    startListRevisions?: readonly unknown[];
  };
  vacancyCount: number;
  /** Competitors of the class with a start time. */
  timedCount: number;
}

export const START_LIST_EVENT_SELECT = {
  dataSource: true,
  startListRevisions: {
    where: { status: { in: ['PUBLISHED', 'LOCKED'] } },
    select: { id: true },
    take: 1,
  },
} satisfies Prisma.EventSelect;

const DRAWN_BY_OFEED: ReadonlySet<EventDataSource | null> = new Set(['OFEED', 'ORIS'] as const);

/**
 * Whether OFeed still has to draw the start list of the class, so entries take
 * no start time and only the class limit counts (ADR 0029). OFeed draws events
 * with the source OFeed or ORIS (see `startListBlock`). Otherwise the start list
 * comes from another system: without it nobody can be entered.
 */
export function isStartListPending(presence: StartListPresence): boolean {
  return (
    requiresStartSlot(presence.effectiveStartMode) &&
    DRAWN_BY_OFEED.has(presence.event.dataSource ?? null) &&
    (presence.event.startListRevisions ?? []).length === 0 &&
    presence.vacancyCount === 0 &&
    presence.timedCount === 0
  );
}

/** {@link isStartListPending} for one class that is not loaded yet. */
export async function loadStartListPending(
  db: AppPrismaClient | Prisma.TransactionClient,
  classId: number,
  effectiveStartMode: string,
): Promise<boolean> {
  if (!requiresStartSlot(effectiveStartMode)) return false;
  const row = await db.class.findUnique({
    where: { id: classId },
    select: {
      event: { select: START_LIST_EVENT_SELECT },
      competitors: { where: { startTime: { not: null } }, select: { id: true }, take: 1 },
      _count: { select: { startSlotVacancies: true } },
    },
  });
  return (
    row !== null &&
    isStartListPending({
      effectiveStartMode,
      event: row.event,
      vacancyCount: row._count.startSlotVacancies,
      timedCount: row.competitors.length,
    })
  );
}
