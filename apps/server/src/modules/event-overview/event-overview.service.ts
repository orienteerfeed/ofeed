import { sourceCapabilities, startListBlock } from '@repo/event-core';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { NotFoundError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import {
  availablePaymentMethodsForEvent,
  type PublicPaymentMethodEvent,
} from '../event/event-payment-methods.service.js';
import { deviceConnections } from '../live-status/live-status.service.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { loadStartListOrigin, NOT_DRAWN_STATUSES } from '../start-list/start-list.model.js';
import {
  hasReceivedCompetitionData,
  loadSourceConnection,
} from './event-source-connection.service.js';

/** Checklist and dates of the event management (docs/specs/event-overview.md). */

export const EVENT_TASKS = [
  'DETAILS',
  'DATA_SOURCE',
  'CONNECTION',
  'ORIS_SYNC',
  'CLASSES',
  'ENTRY_WINDOW',
  'PAYMENT_METHODS',
  'PUBLISH',
  'TEAM',
  'COURSES',
  'ENTRY_ORDERS',
  'START_LIST',
  'OUTSTANDING_PAYMENTS',
  'FIRST_TRANSFER',
  'DEVICES',
  'OFFICIAL_RESULTS',
] as const;
export type EventTaskKey = (typeof EVENT_TASKS)[number];

export const EVENT_TASK_PHASES = ['SETUP', 'BEFORE_EVENT', 'AFTER_EVENT'] as const;
export type EventTaskPhase = (typeof EVENT_TASK_PHASES)[number];

export const EVENT_MILESTONES = ['ENTRIES_OPEN', 'ENTRIES_CLOSE', 'EVENT_START'] as const;
export type EventMilestoneKey = (typeof EVENT_MILESTONES)[number];

export interface EventTask {
  key: EventTaskKey;
  phase: EventTaskPhase;
  done: boolean;
  /** The event can run without it. */
  optional: boolean;
  /** Recommended deadline; not taken from the competition rules. */
  dueAt: Date | null;
  /** Finished part of `total`, for tasks that consist of records. */
  completed: number | null;
  total: number | null;
  /** Another application makes it, so it cannot be done in OFeed. */
  external: boolean;
  /**
   * Waits for data from the event's data source (timing software, ORIS). Not
   * a failure while nothing has arrived; never overdue.
   */
  awaitingExternal: boolean;
}

export interface EventMilestone {
  key: EventMilestoneKey;
  at: Date;
}

export interface EventOverview {
  eventId: string;
  generatedAt: Date;
  timezone: string;
  tasks: EventTask[];
  milestones: EventMilestone[];
}

const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
/** The device check is due just before the first start... */
const DEVICE_CHECK_DUE_MS = 30 * MINUTE_MS;
/** ...and an earlier one says nothing about the race. */
const DEVICE_CHECK_FROM_MS = 120 * MINUTE_MS;
const OPEN_ORDER: Prisma.EntryWhereInput = { status: { in: ['RECEIVED', 'APPROVED'] } };

const daysFrom = (date: Date, days: number): Date => new Date(date.getTime() + days * DAY_MS);
const earlier = (a: Date, b: Date): Date => (a < b ? a : b);

/**
 * Needs `event.read`. Tasks about orders and payments are left out without the
 * matching read permission. Holds counts only, no personal data.
 */
export async function getEventOverview(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  now: Date = new Date(),
): Promise<EventOverview> {
  const access = await requireEventPermission(db, auth, eventId, 'event.read');
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      date: true,
      timezone: true,
      organizer: true,
      location: true,
      countryId: true,
      dataSource: true,
      defaultStartMode: true,
      published: true,
      entriesOpenAt: true,
      entriesCloseAt: true,
      resultsOfficialAt: true,
      resultsOfficialManuallySetAt: true,
      ofeedPaymentAvailable: true,
      bankAccountIban: true,
      bankAccountName: true,
      paymentMethods: {
        orderBy: { position: 'asc' },
        select: {
          type: true,
          enabled: true,
          position: true,
          displayName: true,
          paymentLinkTemplate: true,
        },
      },
      classes: {
        where: { status: { notIn: ['INVALIDATED', 'INVALIDATEDNOFEE'] } },
        select: {
          fee: true,
          startMode: true,
          courseId: true,
          _count: { select: { courseVariants: true } },
        },
      },
      _count: { select: { members: true } },
    },
  });
  if (!event) throw new NotFoundError('Event not found');

  const canReadOrders = access.permissions.has('entries.read');
  const canReadPayments = access.permissions.has('payments.read');
  const drawnClasses = event.classes.filter(
    (item) => (item.startMode ?? event.defaultStartMode) === 'StartList',
  );
  // Members of relay teams start by their leg, not from the start list.
  const starters: Prisma.CompetitorWhereInput = {
    teamId: null,
    status: { notIn: [...NOT_DRAWN_STATUSES] },
    class: {
      eventId,
      status: { notIn: ['INVALIDATED', 'INVALIDATEDNOFEE'] },
      OR: [
        { startMode: 'StartList' },
        ...(event.defaultStartMode === 'StartList' ? [{ startMode: null }] : []),
      ],
    },
  };
  const paidOrders: Prisma.EntryWhereInput = {
    eventId,
    status: { notIn: ['REJECTED', 'CANCELLED'] },
    totalAmount: { gt: 0 },
  };
  const [starterCount, startersWithTime, origin, orders, openOrders, payable, paid, devices] =
    await Promise.all([
      db.competitor.count({ where: starters }),
      db.competitor.count({ where: { ...starters, startTime: { not: null } } }),
      loadStartListOrigin(db, eventId),
      canReadOrders ? db.entry.count({ where: { eventId } }) : 0,
      canReadOrders ? db.entry.count({ where: { eventId, ...OPEN_ORDER } }) : 0,
      canReadPayments ? db.entry.count({ where: paidOrders }) : 0,
      canReadPayments ? db.entry.count({ where: { ...paidOrders, paid: true } }) : 0,
      deviceConnections(db, eventId, now),
    ]);

  // External timing software brings its own courses; entries may come from it too.
  const capabilities = sourceCapabilities(event.dataSource);
  const ownData = capabilities.ownsEntries;
  const evaluatesCourses = capabilities.ownsCourses;
  const connection = capabilities.connection
    ? await loadSourceConnection(db, { id: event.id, dataSource: event.dataSource }, now)
    : null;
  const hasWindow = event.entriesOpenAt !== null || event.entriesCloseAt !== null;
  const setupDue = earlier(event.entriesOpenAt ?? daysFrom(event.date, -14), event.date);
  const withCourse = event.classes.filter(
    (item) => item.courseId !== null || item._count.courseVariants > 0,
  ).length;

  const tasks: EventTask[] = [];
  const add = (
    key: EventTaskKey,
    phase: EventTaskPhase,
    done: boolean,
    dueAt: Date | null,
    extra: {
      optional?: boolean;
      completed?: number;
      total?: number;
      external?: boolean;
      awaitingExternal?: boolean;
    } = {},
  ) =>
    tasks.push({
      key,
      phase,
      done,
      dueAt,
      optional: extra.optional ?? false,
      completed: extra.completed ?? null,
      total: extra.total ?? null,
      external: extra.external ?? false,
      awaitingExternal: extra.awaitingExternal ?? false,
    });

  add(
    'DETAILS',
    'SETUP',
    Boolean(event.organizer?.trim() && event.location?.trim() && event.countryId),
    setupDue,
  );
  add('DATA_SOURCE', 'SETUP', event.dataSource !== null, setupDue, { optional: true });
  if (connection && capabilities.externallyManaged) {
    // Timing software signs in with the event password (MeOS also with its binding).
    const configured =
      connection.credentialsConfigured &&
      (connection.connection !== 'MEOS' || connection.meosBindingConfigured);
    // Other IOF XML software may upload by hand instead.
    add('CONNECTION', 'SETUP', configured, setupDue, {
      optional: capabilities.manualCompetitionUpload,
    });
  }
  if (connection?.connection === 'ORIS') {
    add('ORIS_SYNC', 'SETUP', connection.lastSyncAt !== null, setupDue);
  }
  const hasClasses = event.classes.length > 0;
  add('CLASSES', 'SETUP', hasClasses, setupDue, {
    awaitingExternal: !hasClasses && capabilities.connection !== null,
  });
  if (ownData || hasWindow) {
    add(
      'ENTRY_WINDOW',
      'SETUP',
      event.entriesOpenAt !== null && event.entriesCloseAt !== null,
      setupDue,
      { optional: !hasWindow },
    );
  }
  if (hasWindow && event.classes.some((item) => item.fee?.gt(0))) {
    const methods = availablePaymentMethodsForEvent(event as PublicPaymentMethodEvent);
    add('PAYMENT_METHODS', 'SETUP', methods.length > 0, setupDue);
  }
  add('PUBLISH', 'SETUP', event.published, setupDue);
  add('TEAM', 'BEFORE_EVENT', event._count.members > 1, daysFrom(event.date, -7), {
    optional: true,
  });
  if (evaluatesCourses && event.classes.length > 0) {
    add('COURSES', 'BEFORE_EVENT', withCourse === event.classes.length, daysFrom(event.date, -3), {
      completed: withCourse,
      total: event.classes.length,
    });
  }
  if (orders > 0) {
    const due = event.entriesCloseAt ? daysFrom(event.entriesCloseAt, 1) : event.date;
    add('ENTRY_ORDERS', 'BEFORE_EVENT', openOrders === 0, earlier(due, event.date), {
      completed: orders - openOrders,
      total: orders,
    });
  }
  if (drawnClasses.length > 0) {
    const block = startListBlock({
      source: event.dataSource,
      hasStartTimes: startersWithTime > 0,
      ...origin,
    });
    const external = block === 'EXTERNAL_SOURCE' || block === 'EXTERNAL_START_LIST';
    add(
      'START_LIST',
      'BEFORE_EVENT',
      origin.publishedByOfeed || (starterCount > 0 && startersWithTime === starterCount),
      daysFrom(event.date, -2),
      { completed: startersWithTime, total: starterCount, external },
    );
  }
  if (payable > 0) {
    add('OUTSTANDING_PAYMENTS', 'BEFORE_EVENT', paid === payable, event.date, {
      completed: paid,
      total: payable,
    });
  }
  if (connection && capabilities.externallyManaged) {
    // Timing software often sends its first list only shortly before the event.
    const received = hasReceivedCompetitionData(connection);
    add('FIRST_TRANSFER', 'BEFORE_EVENT', received, null, { awaitingExternal: !received });
  }
  const checkFrom = new Date(event.date.getTime() - DEVICE_CHECK_FROM_MS);
  // Devices are switched off after the race: then it counts that they did report.
  const communicating = devices.filter((device) =>
    now < event.date
      ? device.status === 'online'
      : device.lastSeenAt !== null && device.lastSeenAt >= checkFrom,
  ).length;
  add(
    'DEVICES',
    'BEFORE_EVENT',
    devices.length > 0 && now >= checkFrom && communicating === devices.length,
    new Date(event.date.getTime() - DEVICE_CHECK_DUE_MS),
    { optional: devices.length === 0, completed: communicating, total: devices.length },
  );
  add(
    'OFFICIAL_RESULTS',
    'AFTER_EVENT',
    event.resultsOfficialAt !== null || event.resultsOfficialManuallySetAt !== null,
    daysFrom(event.date, 1),
  );

  const milestones: EventMilestone[] = [
    ...(event.entriesOpenAt ? [{ key: 'ENTRIES_OPEN' as const, at: event.entriesOpenAt }] : []),
    ...(event.entriesCloseAt ? [{ key: 'ENTRIES_CLOSE' as const, at: event.entriesCloseAt }] : []),
    { key: 'EVENT_START' as const, at: event.date },
  ];

  return {
    eventId: event.id,
    generatedAt: now,
    timezone: event.timezone,
    tasks,
    milestones: milestones.sort((a, b) => a.at.getTime() - b.at.getTime()),
  };
}
