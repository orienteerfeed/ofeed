import { requiresStartSlot } from '../class/class.capacity.js';
import { loadStartListPending } from '../class/class.start-slots.js';
import type { CreateTransaction } from '../idempotency/create-idempotency.js';
import {
  eventPunchTransaction,
  lockPunchEvent,
  isPunchWriteConflict,
  publishPunchChanges,
  supersedeCompetitorPunches,
} from '../punch/punch-write.js';
import { reconcileEventPunches } from '../punch/punch.service.js';
import { ConflictError, DatabaseError, ValidationError } from '../../exceptions/index.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { Prisma, type Event as PrismaEvent } from '../../generated/prisma/client.js';
import type { Origin, ProtocolType, ResultStatus, Sex } from '../../generated/prisma/enums.js';
import {
  WINNER_UPDATED,
  publishClassesUpdated,
  pubsub as defaultPubsub,
} from '../../lib/pubsub.js';
import { isRelayDiscipline } from '../../utils/relay.js';
import prisma from '../../utils/context.js';
import { decodeBase64, decrypt } from '../../lib/crypto/encryption.js';
import { createShortCompetitorHash } from '../../utils/hashUtils.js';
import {
  isAuthzError,
  requireEventOwnerOrAdmin,
  type AuthzAuthContext,
} from '../../utils/authz.js';
import {
  publishUpdatedCompetitor,
  publishUpdatedCompetitors,
} from '../../utils/subscriptionUtils.js';
import {
  flattenOrganisation,
  organisationSelect,
  upsertOrganisation,
} from './organisation.helpers.js';
import {
  deleteMatchingStartSlotVacancy,
  restoreStartSlotVacancy,
} from '../start-slot-vacancy/start-slot-vacancy.service.js';
import { resolveEffectiveStartMode } from '@repo/shared';
import {
  eventSlugMaxLength,
  eventSlugMinLength,
  eventSlugPattern,
  eventGeneratedIdSlugPattern,
  reservedEventSlugs,
  type EventFilter,
  type EventsInput,
} from './event.schema.js';
import type {
  StatusChangeInput,
  StoreCompetitorInput,
  UpdateCompetitorInput,
} from '../competitor/competitor.schema.js';
import { ownedEventWhere } from '../organizer/ownership.js';
import { assertStartTimeUnlocked } from '../start-list/start-list.lock.js';
import { assertCompetitorExternalIdWrite } from './data-source.guard.js';

export type EventFindUniqueSelection = Omit<Prisma.EventFindUniqueArgs, 'where'>;
export type EventFindManySelection = Omit<Prisma.EventFindManyArgs, 'where'>;

export type EventConnectionNode =
  | Prisma.EventGetPayload<{
      include: {
        sport: true;
        country: true;
        classes: true;
      };
    }>
  | Record<string, unknown>;

export type EventConnection = {
  edges: Array<{
    node: EventConnectionNode;
    cursor: string;
  }>;
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
};

export type WinnerNotification = {
  eventId: string;
  classId: number;
  className: string;
  classSex: Sex;
  name: string;
};

export type EventVisibilityUpdateResult = {
  message: string;
  event: PrismaEvent | null;
};

export type EventSlugAvailabilityReason =
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'INVALID_FORMAT'
  | 'RESERVED'
  | 'TAKEN';

export type EventSlugAvailability = {
  slug: string;
  available: boolean;
  reason: EventSlugAvailabilityReason | null;
};

export type WinnerUpdatedPayload = {
  winnerUpdated: WinnerNotification;
};

type ProtocolChange = {
  type: ProtocolType;
  previousValue: string | null;
  newValue: string;
};

type UpdateCompetitorData = Omit<UpdateCompetitorInput, 'eventId' | 'competitorId' | 'origin'> &
  Record<string, unknown>;

type StoreCompetitorData = Omit<StoreCompetitorInput, 'eventId' | 'origin'> &
  Record<string, unknown>;

type OrganisationSummary = {
  name?: string | null;
  shortName?: string | null;
};

type OrganisationBackedRecord = Record<string, unknown> & {
  organisation?: OrganisationSummary | null;
};

function toIntegerId(id: string | number): number {
  return typeof id === 'number' ? id : parseInt(id, 10);
}

function flattenOrganisationRecord(
  record: OrganisationBackedRecord | null | undefined,
): (Record<string, unknown> & { organisation: string | null; shortName: string | null }) | null {
  if (!record) return null;
  const { organisation, ...rest } = record;
  return {
    ...rest,
    organisation: organisation?.name ?? null,
    shortName: organisation?.shortName ?? null,
  };
}

export function findEventById(
  prisma: AppPrismaClient,
  id: string,
  query: EventFindUniqueSelection = {},
) {
  return prisma.event
    .findUnique({
      ...query,
      where: { id },
    })
    .then((event) => {
      if (event) {
        return event;
      }

      return prisma.event.findUnique({
        ...query,
        where: { slug: id },
      });
    });
}

export function normalizeEventSlug(slug: string): string {
  return slug
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function getEventSlugValidationReason(slug: string): EventSlugAvailabilityReason | null {
  if (slug.length < eventSlugMinLength) {
    return 'TOO_SHORT';
  }

  if (slug.length > eventSlugMaxLength) {
    return 'TOO_LONG';
  }

  if (!eventSlugPattern.test(slug)) {
    return 'INVALID_FORMAT';
  }

  if (eventGeneratedIdSlugPattern.test(slug)) {
    return 'RESERVED';
  }

  if (reservedEventSlugs.has(slug)) {
    return 'RESERVED';
  }

  return null;
}

export async function getEventSlugAvailability(
  prisma: AppPrismaClient,
  rawSlug: string,
  currentEventId?: string,
): Promise<EventSlugAvailability> {
  const slug = normalizeEventSlug(rawSlug);
  const validationReason = getEventSlugValidationReason(slug);

  if (validationReason) {
    return {
      slug,
      available: false,
      reason: validationReason,
    };
  }

  const existingEvent = await prisma.event.findFirst({
    where: {
      OR: [{ slug, ...(currentEventId ? { id: { not: currentEventId } } : {}) }, { id: slug }],
    },
    select: { id: true },
  });

  return {
    slug,
    available: !existingEvent,
    reason: existingEvent ? 'TAKEN' : null,
  };
}

export async function updateEventSlug(
  prisma: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
  rawSlug: string | null | undefined,
) {
  await requireEventOwnerOrAdmin(prisma, auth, eventId);

  if (!rawSlug) {
    return prisma.event.update({
      where: { id: eventId },
      data: { slug: null, updatedAt: new Date() },
    });
  }

  const availability = await getEventSlugAvailability(prisma, rawSlug, eventId);

  if (!availability.available) {
    throw new ValidationError(`Event slug is not available: ${availability.reason}`);
  }

  return prisma.event.update({
    where: { id: eventId },
    data: { slug: availability.slug, updatedAt: new Date() },
  });
}

export function findEventsBySport(
  prisma: AppPrismaClient,
  sportId: number,
  query: EventFindManySelection = {},
) {
  return prisma.event.findMany({
    ...query,
    where: { sportId },
  });
}

export function findEventsByUser(
  prisma: AppPrismaClient,
  userId: number,
  query: EventFindManySelection = {},
) {
  return prisma.event.findMany({
    ...query,
    where: ownedEventWhere(userId),
  });
}

export function searchPublishedEvents(prisma: AppPrismaClient, query: string) {
  return prisma.$queryRaw<PrismaEvent[]>`
    SELECT * FROM Event
    WHERE published = true
      AND MATCH(name, location, organizer) AGAINST(${query} IN BOOLEAN MODE);
  `;
}

function getErrorMessage(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (
    error &&
    typeof error === 'object' &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }

  return undefined;
}

export async function updateEventVisibility(
  prisma: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
  published: boolean,
): Promise<EventVisibilityUpdateResult> {
  try {
    await requireEventOwnerOrAdmin(prisma, auth, eventId);

    const event = await prisma.event.update({
      where: { id: eventId },
      data: { published, updatedAt: new Date() },
    });

    return {
      message: `Event visibility updated to ${published ? 'Public' : 'Private'}`,
      event,
    };
  } catch (error) {
    if (isAuthzError(error)) {
      throw error;
    }

    console.error('Error updating event visibility:', error);
    throw new Error(getErrorMessage(error) || 'Failed to update event visibility.');
  }
}

export function subscribeWinnerUpdated(
  eventId: string,
  pubsub: typeof defaultPubsub = defaultPubsub,
) {
  return pubsub.asyncIterableIterator(
    WINNER_UPDATED(eventId),
  ) as AsyncIterable<WinnerUpdatedPayload>;
}

export async function findEventsConnection(
  prisma: AppPrismaClient,
  input: EventsInput = {},
): Promise<EventConnection> {
  const normalizedInput: EventsInput = input ?? {};
  const filter = normalizedInput.filter ?? 'ALL';
  const sportId = normalizedInput.sportId ?? undefined;
  const search = normalizedInput.search ?? undefined;
  const first =
    typeof normalizedInput.first === 'number' && normalizedInput.first > 0
      ? normalizedInput.first
      : 12;
  const after =
    typeof normalizedInput.after === 'string' && normalizedInput.after.length > 0
      ? normalizedInput.after
      : undefined;

  const useMockData = process.env.USE_MOCK_EVENTS === 'true' || false;

  if (useMockData) {
    return generateMockEvents(first, after, filter);
  }

  const where: Prisma.EventWhereInput = {
    published: true,
  };

  if (sportId) {
    where.sportId = sportId;
  }

  if (search) {
    where.OR = [
      { name: { contains: search } },
      { location: { contains: search } },
      { organizer: { contains: search } },
    ];
  }

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const thirtyDaysAgo = new Date(now);
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  switch (filter) {
    case 'TODAY':
      where.date = {
        gte: todayStart,
        lte: todayEnd,
      };
      break;
    case 'UPCOMING':
      where.date = {
        gt: now,
      };
      break;
    case 'RECENT':
      where.date = {
        lt: now,
        gte: thirtyDaysAgo,
      };
      break;
  }

  let cursorClause: Pick<Prisma.EventFindManyArgs, 'cursor' | 'skip'> = {};
  if (after) {
    if (after.startsWith('cursor-')) {
      parseInt(after.split('-')[1]);
    } else {
      cursorClause = {
        cursor: { id: after },
        skip: 1,
      };
    }
  }

  try {
    const orderBy: Prisma.EventOrderByWithRelationInput[] =
      filter === 'UPCOMING' || filter === 'TODAY'
        ? [{ date: 'asc' }, { id: 'asc' }]
        : [{ date: 'desc' }, { id: 'desc' }];

    const events = await prisma.event.findMany({
      where,
      take: first + 1,
      ...cursorClause,
      orderBy,
      include: {
        sport: true,
        country: true,
        classes: true,
      },
    });

    const hasNextPage = events.length > first;
    if (hasNextPage) {
      events.pop();
    }

    const edges = events.map((event) => ({
      node: event,
      cursor: event.id,
    }));

    return {
      edges,
      pageInfo: {
        hasNextPage,
        hasPreviousPage: false,
        startCursor: edges.length > 0 ? edges[0].cursor : null,
        endCursor: edges.length > 0 ? edges[edges.length - 1].cursor : null,
      },
    };
  } catch (error) {
    console.error('Error fetching events:', error);
    throw new Error('Failed to fetch events');
  }
}

function generateMockEvents(first: number, after: string | undefined, filter: EventFilter) {
  const mockEvents: EventConnectionNode[] = [];
  const now = new Date();

  for (let i = 1; i <= 100; i++) {
    const eventDate = new Date(now);

    if (filter === 'TODAY') {
      eventDate.setDate(now.getDate());
    } else if (filter === 'UPCOMING') {
      eventDate.setDate(now.getDate() + Math.floor(Math.random() * 30) + 1);
    } else if (filter === 'RECENT') {
      eventDate.setDate(now.getDate() - Math.floor(Math.random() * 30));
    } else {
      eventDate.setDate(now.getDate() + Math.floor(Math.random() * 60) - 30);
    }

    mockEvents.push({
      id: `mock-event-${i}`,
      name: `Mock Event ${i} - ${['World Cup', 'Championship', 'Local Race', 'Training'][i % 4]}`,
      organizer: `Organizer ${(i % 10) + 1}`,
      date: eventDate.getTime().toString(),
      location: `Location ${(i % 20) + 1}, City`,
      countryId: ['CZ', 'SK', 'DE', 'PL', 'AT'][i % 5],
      sportId: 1,
      timezone: 'Europe/Prague',
      zeroTime: '09:00:00',
      discipline: 'MIDDLE',
      createdAt: new Date(now.getTime() - (100 - i) * 24 * 60 * 60 * 1000).getTime().toString(),
      updatedAt: new Date(now.getTime() - (100 - i) * 24 * 60 * 60 * 1000).getTime().toString(),
      sport: {
        id: 1,
        name: 'Orienteering',
      },
      classes: [
        { id: i * 10 + 1, name: 'H21E' },
        { id: i * 10 + 2, name: 'D21E' },
        { id: i * 10 + 3, name: 'H35' },
      ],
    });
  }

  mockEvents.sort((left, right) => {
    const leftDate = typeof left.date === 'string' ? parseInt(left.date) : 0;
    const rightDate = typeof right.date === 'string' ? parseInt(right.date) : 0;
    return leftDate - rightDate;
  });

  let startIndex = 0;
  if (after) {
    startIndex = mockEvents.findIndex((event) => event.id === after);
    if (startIndex === -1) {
      startIndex = 0;
    } else {
      startIndex += 1;
    }
  }

  const endIndex = Math.min(startIndex + first, mockEvents.length);
  const paginatedEvents = mockEvents.slice(startIndex, endIndex);

  const edges = paginatedEvents.map((event) => ({
    node: event,
    cursor: event.id as string,
  }));

  return {
    edges,
    pageInfo: {
      hasNextPage: endIndex < mockEvents.length,
      hasPreviousPage: startIndex > 0,
      startCursor: edges.length > 0 ? edges[0].cursor : null,
      endCursor: edges.length > 0 ? edges[edges.length - 1].cursor : null,
    },
  };
}

export const changeCompetitorStatus = async (
  eventId: string,
  competitorId: number,
  origin: StatusChangeInput['origin'],
  status: StatusChangeInput['status'],
  userId: number,
  transaction?: CreateTransaction,
) => {
  const operation = (tx: Prisma.TransactionClient) =>
    changeCompetitorStatusInTransaction(tx, eventId, competitorId, origin, status, userId);
  const result = transaction
    ? await operation(transaction.tx)
    : await eventPunchTransaction(prisma, eventId, operation);
  if (transaction) transaction.afterCommit.push(() => publishPunchChanges(eventId, result.changes));
  else await publishPunchChanges(eventId, result.changes);
  return result.message;
};

const changeCompetitorStatusInTransaction = async (
  prisma: Prisma.TransactionClient,
  eventId: string,
  competitorId: number,
  origin: StatusChangeInput['origin'],
  status: StatusChangeInput['status'],
  userId: number,
) => {
  let dbResponseCompetitor;
  try {
    dbResponseCompetitor = await prisma.competitor.findFirst({
      where: { id: competitorId, class: { eventId } },
      select: {
        id: true,
        classId: true,
        status: true,
        lateStart: true,
        card: true,
      },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error(err);
    throw new DatabaseError(`An error occurred: ` + getErrorMessage(err));
  }

  if (!dbResponseCompetitor) {
    throw new ValidationError(`Competitor with ID ${competitorId} does not exist in the database`);
  }

  // Initialize competitorStatus to the provided status, and lateStart to false.
  // These variables will be adjusted based on the origin and other conditions later.
  let competitorStatus: ResultStatus = status === 'LateStart' ? 'Active' : status;
  let lateStart = false;
  if (origin === 'START') {
    //TODO: implement logic, to check if is it possible to make status change, what if the competitor has status NotCompeting??
    // It is forbidden to change the status of the runner after they have finished.
    if (!['Inactive', 'DidNotStart', 'Active'].includes(dbResponseCompetitor.status)) {
      throw new ValidationError(`Could not change status of runner that has already finished`);
    }
    // If the new status is 'LateStart', update the status to 'Active' and set lateStart to true.
    if (status === 'LateStart') {
      competitorStatus = 'Active';
      lateStart = true;
    }
  }
  try {
    await prisma.competitor.update({
      where: { id: competitorId },
      data: { status: competitorStatus, lateStart: lateStart },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error('Failed to update competitor:', err);
    throw new DatabaseError('Error updating competitor');
  }

  const changes: ProtocolChange[] = [];

  if (dbResponseCompetitor.status !== competitorStatus) {
    changes.push({
      type: 'status_change',
      previousValue: dbResponseCompetitor.status,
      newValue: competitorStatus,
    });
  }

  if (dbResponseCompetitor.lateStart !== lateStart) {
    changes.push({
      type: 'late_start_change',
      previousValue: String(dbResponseCompetitor.lateStart),
      newValue: String(lateStart),
    });
  }

  // Add records to protocol only when the persisted values actually changed.
  if (changes.length > 0) {
    try {
      await prisma.protocol.createMany({
        data: changes.map((change) => ({
          eventId: eventId,
          competitorId: competitorId,
          origin: origin as Origin,
          type: change.type,
          previousValue: change.previousValue,
          newValue: change.newValue,
          authorId: userId,
        })),
      });
    } catch (err) {
      if (isPunchWriteConflict(err)) throw err;
      console.error('Failed to update competitor:', err);
      throw new DatabaseError('Error creating protocol record');
    }
  }

  return {
    message: `Competitor's status has been successfully changed to ${competitorStatus}`,
    changes: new Map([[competitorId, dbResponseCompetitor.classId]]),
  };
};

/**
 * Retrieves the event details and decrypts the event password if it exists and is not expired.
 *
 * @param {string} eventId - The ID of the event.
 * @returns {string|undefined} The decrypted event password if found and not expired, otherwise undefined.
 * @throws {ValidationError} If the event is not found or the user does not have permissions.
 * @throws {Error} If Prisma query fails or decryption encounters an error.
 */
export const getDecryptedEventPassword = async (eventId: string) => {
  try {
    // Fetch the event based on eventId
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: {
        id: true,
      },
    });

    // Validate if the event exists and the current user has permission
    if (!event) {
      throw new ValidationError('Event not found or you don’t have the permissions.');
    }

    // Fetch the event password if available
    const eventPassword = await prisma.eventPassword.findUnique({
      where: { eventId: eventId },
      select: {
        id: true,
        eventId: true,
        password: true,
        expiresAt: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    if (!eventPassword) return;

    if (new Date(eventPassword.expiresAt) <= new Date()) {
      return;
    }

    let decodedPasswordPayload;
    try {
      decodedPasswordPayload = decodeBase64(eventPassword.password);
    } catch (error) {
      throw new DatabaseError('Event password payload is corrupted.');
    }

    let decryptedPassword: string;
    try {
      decryptedPassword = decrypt(decodedPasswordPayload);
    } catch (error) {
      throw new DatabaseError(
        'Event password decryption failed. Check ENCRYPTION_SECRET_KEY configuration.',
      );
    }

    if (!decryptedPassword || decryptedPassword.trim() === '') {
      throw new DatabaseError(
        'Event password decryption returned an empty value. Check ENCRYPTION_SECRET_KEY configuration.',
      );
    }

    return { ...eventPassword, password: decryptedPassword };
  } catch (error) {
    console.error('Error fetching event or event password:', error);

    if (error instanceof ValidationError || error instanceof DatabaseError) {
      throw error;
    }

    throw new DatabaseError(
      error instanceof Error
        ? `Failed to retrieve or decrypt the event password: ${error.message}`
        : 'Failed to retrieve or decrypt the event password.',
    );
  }
};

export const updateCompetitor = async (
  eventId: string,
  competitorId: string | number,
  origin: UpdateCompetitorInput['origin'],
  updateData: UpdateCompetitorData,
  userId: number,
  /** Joins the event transaction of the caller, who runs the effects after the commit. */
  transaction?: CreateTransaction,
) => {
  const operation = (tx: Prisma.TransactionClient) =>
    updateCompetitorInTransaction(tx, eventId, competitorId, origin, updateData, userId);
  const result = transaction
    ? await operation(transaction.tx)
    : await eventPunchTransaction(prisma, eventId, operation);
  const publish = async () => {
    await publishPunchChanges(eventId, result.changes);
    if (result.oldClassId !== null)
      await publishUpdatedCompetitors(result.oldClassId).catch(console.error);
  };
  if (transaction) transaction.afterCommit.push(publish);
  else await publish();
  return result.response;
};

const updateCompetitorInTransaction = async (
  prisma: Prisma.TransactionClient,
  eventId: string,
  competitorId: string | number,
  origin: UpdateCompetitorInput['origin'],
  updateData: UpdateCompetitorData,
  userId: number,
) => {
  if (typeof updateData.note === 'string' && updateData.note.trim() === '') {
    updateData = { ...updateData, note: null };
  }

  const competitorIdNumber = toIntegerId(competitorId);
  let dbResponseCompetitor;
  try {
    dbResponseCompetitor = await prisma.competitor.findFirst({
      where: { id: competitorIdNumber, class: { eventId } },
      select: {
        id: true,
        classId: true,
        class: {
          select: {
            eventId: true,
            startMode: true,
            event: { select: { defaultStartMode: true } },
          },
        },
        firstname: true,
        lastname: true,
        nationality: true,
        registration: true,
        license: true,
        organisationId: true,
        organisation: { select: organisationSelect },
        card: true,
        bibNumber: true,
        startTime: true,
        finishTime: true,
        time: true,
        status: true,
        lateStart: true,
        teamId: true,
        leg: true,
        note: true,
        externalId: true,
        splits: {
          select: {
            id: true,
            controlCode: true,
            time: true,
          },
        },
      },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error(err);
    throw new DatabaseError(`An error occurred: ` + getErrorMessage(err));
  }

  if (!dbResponseCompetitor) {
    throw new ValidationError(`Competitor with ID ${competitorId} does not exist in the database`);
  }

  // ADR 0022: externalId is an id of the event's data source.
  if (Object.prototype.hasOwnProperty.call(updateData, 'externalId')) {
    await assertCompetitorExternalIdWrite(
      prisma,
      eventId,
      competitorIdNumber,
      updateData.externalId,
    );
  }

  if (origin === 'START') {
    //TODO: implement logic, to check if is it possible to make status change, what if the competitor has status NotCompeting??
    // It is forbidden to change the state of the runner after he has finished
    if (!['Inactive', 'DidNotStart', 'Active'].includes(dbResponseCompetitor.status)) {
      throw new ValidationError(`Could not change status of runner that has already finished`);
    }
  }

  // Determine whether startTime is actually changing to a different value
  const oldStartTime = dbResponseCompetitor.startTime;
  const isStartTimeInPayload = Object.prototype.hasOwnProperty.call(updateData, 'startTime');
  const newStartTimeValue = isStartTimeInPayload
    ? (updateData.startTime as Date | null | undefined)
    : undefined;
  const startTimeIsChanging =
    isStartTimeInPayload &&
    (oldStartTime?.getTime() ?? null) !== (newStartTimeValue?.getTime() ?? null);

  // Effective start mode of the current (old) class — used to decide vacancy restore
  const oldEffectiveStartMode = resolveEffectiveStartMode(
    dbResponseCompetitor.class.startMode,
    dbResponseCompetitor.class.event.defaultStartMode,
  );

  // If classId is also changing, load the new class to determine its start mode
  const incomingClassId = Object.prototype.hasOwnProperty.call(updateData, 'classId')
    ? (updateData.classId as number | null | undefined)
    : undefined;
  const targetClassId = incomingClassId != null ? incomingClassId : dbResponseCompetitor.classId;
  const classIsChanging = targetClassId !== dbResponseCompetitor.classId;

  // Late starts reported by the start go on under a lock (ADR 0025).
  if (startTimeIsChanging && !classIsChanging && oldStartTime && origin !== 'START') {
    await assertStartTimeUnlocked(prisma, eventId, dbResponseCompetitor.classId);
  }

  let targetEffectiveStartMode = oldEffectiveStartMode;
  if (classIsChanging) {
    let targetClass;
    try {
      targetClass = await prisma.class.findUnique({
        where: { id: targetClassId, eventId },
        select: {
          startMode: true,
          event: { select: { defaultStartMode: true } },
        },
      });
    } catch (err) {
      if (isPunchWriteConflict(err)) throw err;
      console.error('Database error:', err);
      throw new DatabaseError('Error retrieving target class information.');
    }
    if (!targetClass) {
      throw new ValidationError(`Class with ID ${targetClassId} does not exist.`);
    }
    targetEffectiveStartMode = resolveEffectiveStartMode(
      targetClass.startMode,
      targetClass.event.defaultStartMode,
    );
  }

  if (
    Object.prototype.hasOwnProperty.call(updateData, 'bibNumber') &&
    updateData.bibNumber != null
  ) {
    const bibNumber = toIntegerId(updateData.bibNumber as string | number);
    let bibConflict;
    try {
      bibConflict = await prisma.competitor.findFirst({
        where: {
          bibNumber,
          class: { eventId: dbResponseCompetitor.class.eventId },
          NOT: { id: competitorIdNumber },
        },
        select: { id: true },
      });
    } catch (err) {
      if (isPunchWriteConflict(err)) throw err;
      console.error('Database error:', err);
      throw new DatabaseError('Error checking bib number uniqueness.');
    }
    if (bibConflict) {
      throw new ConflictError(
        `Bib number ${bibNumber} is already assigned to another competitor in this event.`,
      );
    }
  }

  // Collect changes to be added to the protocol
  const changes: ProtocolChange[] = [];

  // Define a mapping of updateData keys to their corresponding protocol types
  const keyToTypeMap = {
    classId: 'class_change',
    firstname: 'firstname_change',
    lastname: 'lastname_change',
    bibNumber: 'bibNumber_change',
    nationality: 'nationality_change',
    registration: 'registration_change',
    license: 'license_change',
    rankingPoints: 'ranking_points_change',
    rankingReferenceValue: 'ranking_reference_value_change',
    organisation: 'organisation_change',
    shortName: 'short_name_change',
    card: 'si_card_change',
    startTime: 'start_time_change',
    finishTime: 'finish_time_change',
    time: 'time_change',
    teamId: 'team_change',
    leg: 'leg_change',
    status: 'status_change',
    lateStart: 'late_start_change',
    note: 'note_change',
    externalId: 'external_id_change',
  } satisfies Partial<Record<keyof UpdateCompetitorData, ProtocolType>>;

  type ProtocolTrackedField = keyof typeof keyToTypeMap;

  const isProtocolTrackedField = (key: string): key is ProtocolTrackedField =>
    Object.prototype.hasOwnProperty.call(keyToTypeMap, key);

  // Iterate over keys in updateData, log only actual changes
  const previousOrganisation = dbResponseCompetitor.organisation;
  Object.keys(updateData).forEach((key) => {
    if (isProtocolTrackedField(key)) {
      let previousValue: unknown;
      if (key === 'organisation') {
        previousValue = previousOrganisation?.name ?? null;
      } else if (key === 'shortName') {
        previousValue = previousOrganisation?.shortName ?? null;
      } else {
        previousValue = (dbResponseCompetitor as Record<string, unknown>)[key];
      }
      const nextValue = updateData[key];
      const prevStr =
        previousValue === null || previousValue === undefined ? null : previousValue.toString();
      const nextStr = nextValue === null || nextValue === undefined ? null : nextValue.toString();
      if (prevStr !== nextStr) {
        changes.push({
          type: keyToTypeMap[key],
          previousValue: prevStr,
          newValue: nextStr ?? 'null',
        });
      }
    }
  });

  const {
    splits,
    organisation: nextOrganisation,
    shortName: nextShortName,
    ...baseData
  } = updateData;

  // Resolve organisationId from new organisation/shortName values, scoped to event.
  let organisationIdUpdate: { organisationId: number | null } | undefined;
  if (
    Object.prototype.hasOwnProperty.call(updateData, 'organisation') ||
    Object.prototype.hasOwnProperty.call(updateData, 'shortName')
  ) {
    const targetName = Object.prototype.hasOwnProperty.call(updateData, 'organisation')
      ? nextOrganisation
      : previousOrganisation?.name;
    const targetShortName = Object.prototype.hasOwnProperty.call(updateData, 'shortName')
      ? nextShortName
      : previousOrganisation?.shortName;
    const newOrganisationId = await upsertOrganisation(
      {
        eventId: dbResponseCompetitor.class?.eventId ?? eventId,
        name: targetName,
        shortName: targetShortName,
      },
      prisma,
    );
    organisationIdUpdate = { organisationId: newOrganisationId };
  }

  try {
    const competitorUpdateData = {
      ...baseData,
      ...(organisationIdUpdate ?? {}),
    } as Prisma.CompetitorUncheckedUpdateInput;

    // Update the competitor, refresh splits, and atomically manage start slot
    // vacancies when the start time changes.
    await (async (tx: Prisma.TransactionClient) => {
      // Claim a new class/time atomically. Deleting exactly one vacancy prevents
      // two concurrent moves from booking the same start-list position.
      const targetStartTime = isStartTimeInPayload ? newStartTimeValue : oldStartTime;
      if (
        (startTimeIsChanging || classIsChanging) &&
        requiresStartSlot(targetEffectiveStartMode) &&
        !targetStartTime &&
        // OFeed draws the new class later; until then nobody in it has a time.
        !(
          classIsChanging &&
          (await loadStartListPending(tx, targetClassId, targetEffectiveStartMode))
        )
      ) {
        throw new ConflictError('The requested start time is not available.', 'SLOT_TAKEN');
      }
      if (
        (startTimeIsChanging || classIsChanging) &&
        targetStartTime &&
        requiresStartSlot(targetEffectiveStartMode)
      ) {
        await deleteMatchingStartSlotVacancy(tx, {
          classId: targetClassId,
          startTime: targetStartTime,
          requireAvailable: true,
        });
      }

      const updated = await tx.competitor.update({
        where: { id: competitorIdNumber },
        data: competitorUpdateData,
      });

      // A vacancy represents an exclusive StartList position only. Shared start
      // modes may use the same timestamp without consuming configured slots.
      if (requiresStartSlot(targetEffectiveStartMode)) {
        await deleteMatchingStartSlotVacancy(tx, {
          classId: updated.classId,
          startTime: updated.startTime,
        });
      }

      // Free the old start slot vacancy when the start time actually changed.
      if (
        (startTimeIsChanging || classIsChanging) &&
        oldStartTime &&
        requiresStartSlot(oldEffectiveStartMode)
      ) {
        await restoreStartSlotVacancy(tx, {
          classId: dbResponseCompetitor.classId,
          startTime: oldStartTime,
          bibNumber: dbResponseCompetitor.bibNumber,
        });
      }

      await supersedeCompetitorPunches(tx, [competitorIdNumber], {
        eventId,
        cards: [dbResponseCompetitor.card, updated.card],
      });
      if (splits && Array.isArray(splits)) {
        await tx.split.deleteMany({
          where: { competitorId: competitorIdNumber },
        });

        await tx.split.createMany({
          data: splits.map((split) => ({
            competitorId: competitorIdNumber,
            controlCode: Number((split as { controlCode: string | number }).controlCode),
            time: (split as { time?: number | null }).time,
          })),
        });
      }
    })(prisma);
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    if (err instanceof ConflictError) throw err;
    console.error('Failed to update competitor:', err);
    throw new DatabaseError('Error updating competitor');
  }

  // Add records to protocol in a single batch insert
  if (changes.length > 0) {
    try {
      await prisma.protocol.createMany({
        data: changes.map((change) => ({
          eventId: eventId,
          competitorId: competitorIdNumber,
          origin: origin as Origin,
          type: change.type,
          previousValue: change.previousValue,
          newValue: change.newValue,
          authorId: userId,
        })),
      });
    } catch (err) {
      if (isPunchWriteConflict(err)) throw err;
      console.error('Failed to update competitor:', err);
      throw new DatabaseError('Error creating protocol record');
    }
  }

  const punchChanges = await reconcileEventPunches(prisma, eventId, new Map(), {
    cards: [dbResponseCompetitor.card, updateData.card],
    competitorIds: [competitorIdNumber],
  });
  punchChanges.set(competitorIdNumber, targetClassId);
  return {
    response: {
      message: 'Competitor has been successfully updated',
      updatedFields: updateData,
    },
    changes: punchChanges,
    oldClassId: classIsChanging ? dbResponseCompetitor.classId : null,
  };
};

export const storeCompetitor = async (
  eventId: string,
  competitorData: StoreCompetitorData,
  userId: number,
  origin: string,
  transaction?: CreateTransaction & { reservationItemId?: number },
) => {
  const operation = (tx: Prisma.TransactionClient) =>
    storeCompetitorInTransaction(
      tx,
      eventId,
      competitorData,
      userId,
      origin,
      transaction?.reservationItemId,
    );
  const result = transaction
    ? await operation(transaction.tx)
    : await eventPunchTransaction(prisma, eventId, operation);
  if (transaction) transaction.afterCommit.push(() => publishPunchChanges(eventId, result.changes));
  else await publishPunchChanges(eventId, result.changes);
  return result.response;
};

const storeCompetitorInTransaction = async (
  prisma: Prisma.TransactionClient,
  eventId: string,
  competitorData: StoreCompetitorData,
  userId: number,
  origin: string,
  reservationItemId?: number,
) => {
  const { classId, firstname, lastname, registration, status, card, note, splits } = competitorData;
  const classIdNumber = toIntegerId(classId);

  // Check if the class exists before proceeding
  let existingClass;
  try {
    existingClass = await prisma.class.findUnique({
      where: { id: classIdNumber, eventId },
      select: {
        id: true,
        eventId: true,
        startMode: true,
        maxNumberOfCompetitors: true,
        event: { select: { defaultStartMode: true, date: true } },
        _count: { select: { competitors: true, startSlotVacancies: true } },
      },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error('Database error:', err);
    throw new DatabaseError('Error retrieving class information.');
  }

  if (!existingClass) {
    throw new ValidationError(`Class with ID ${classId} does not exist.`);
  }

  const effectiveStartMode = resolveEffectiveStartMode(
    existingClass.startMode,
    existingClass.event.defaultStartMode,
  );

  // Free-start competitors do not choose a slot. Keep their start timestamp
  // anchored to the event's full date-time so downstream result and split
  // processing has a stable event reference.
  const freeStartTime =
    effectiveStartMode === 'FreeStart' && existingClass.event.date
      ? new Date(existingClass.event.date)
      : undefined;
  const resolvedStartTime = competitorData.startTime ?? freeStartTime;

  // Without a start time only a class that OFeed has not drawn yet can be entered.
  const needsSlot =
    requiresStartSlot(effectiveStartMode) &&
    (Boolean(resolvedStartTime) ||
      !(await loadStartListPending(prisma, classIdNumber, effectiveStartMode)));
  if (needsSlot && !resolvedStartTime) {
    throw new ValidationError('startTime is required for this start mode.');
  }

  const { maxNumberOfCompetitors } = existingClass;
  const competitorCount = existingClass._count.competitors;
  const vacancyCount = existingClass._count.startSlotVacancies;

  if (maxNumberOfCompetitors === 0) {
    throw new ConflictError('Registration for this category is not allowed.');
  }

  // Without a limit only the start slots bound the class.
  if (maxNumberOfCompetitors !== null && competitorCount >= maxNumberOfCompetitors) {
    throw new ConflictError('This category is full.', 'CLASS_FULL');
  }

  if (needsSlot && vacancyCount === 0) {
    throw new ConflictError('No start slots are available for this category.', 'SLOT_TAKEN');
  }

  // ADR 0022: externalId is an id of the event's data source.
  await assertCompetitorExternalIdWrite(prisma, eventId, null, competitorData.externalId);

  if (competitorData.bibNumber != null) {
    const bibNumber = toIntegerId(competitorData.bibNumber as string | number);
    let bibConflict;
    try {
      bibConflict = await prisma.competitor.findFirst({
        where: {
          bibNumber,
          class: { eventId: existingClass.eventId },
        },
        select: { id: true },
      });
    } catch (err) {
      if (isPunchWriteConflict(err)) throw err;
      console.error('Database error:', err);
      throw new DatabaseError('Error checking bib number uniqueness.');
    }
    if (bibConflict) {
      throw new ConflictError(
        `Bib number ${bibNumber} is already assigned to another competitor in this event.`,
      );
    }
  }

  // Resolve organisation relation (event-scoped) for the new competitor
  const organisationId = await upsertOrganisation(
    {
      eventId: existingClass.eventId,
      name: competitorData.organisation,
      shortName: competitorData.shortName,
      nationality: competitorData.nationality,
    },
    prisma,
  );

  let newCompetitor;
  try {
    // Create the competitor and consume the matching exclusive StartList
    // vacancy atomically in a single transaction.
    newCompetitor = await (async (tx: Prisma.TransactionClient) => {
      if (needsSlot) {
        await deleteMatchingStartSlotVacancy(tx, {
          classId: classIdNumber,
          startTime: new Date(resolvedStartTime!),
          requireAvailable: true,
          reservationItemId,
        });
      }

      const created = await tx.competitor.create({
        data: {
          classId: classIdNumber,
          firstname,
          lastname,
          nationality: competitorData.nationality || null,
          registration: registration || createShortCompetitorHash(classId, lastname, firstname),
          license: competitorData.license || null,
          rankingPoints: competitorData.rankingPoints ?? null,
          rankingReferenceValue: competitorData.rankingReferenceValue ?? null,
          organisationId: organisationId,
          card: card ? toIntegerId(card) : null,
          bibNumber: competitorData.bibNumber ? toIntegerId(competitorData.bibNumber) : null,
          startTime: resolvedStartTime ? new Date(resolvedStartTime) : null,
          finishTime: competitorData.finishTime ? new Date(competitorData.finishTime) : null,
          time: competitorData.time || null,
          teamId:
            competitorData.teamId === undefined || competitorData.teamId === null
              ? null
              : parseInt(String(competitorData.teamId), 10),
          leg:
            competitorData.leg === undefined || competitorData.leg === null
              ? null
              : parseInt(String(competitorData.leg), 10),
          status: (status as ResultStatus | undefined) || 'Inactive', // Default to Inactive if not provided
          lateStart: competitorData.lateStart || false,
          note: note || null,
          externalId: competitorData.externalId || null,
        },
      });

      if (needsSlot) {
        await deleteMatchingStartSlotVacancy(tx, {
          classId: created.classId,
          startTime: created.startTime,
        });
      }

      if (splits && Array.isArray(splits) && splits.length > 0) {
        await tx.split.createMany({
          data: splits.map(({ controlCode, time }) => ({
            competitorId: created.id,
            controlCode,
            time: time ?? null,
          })),
        });
      }
      return created;
    })(prisma);
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    if (err instanceof ConflictError) throw err;
    console.error('Error creating competitor:', err);
    throw new DatabaseError('Error storing competitor.');
  }

  // Add a protocol record for each changed field
  try {
    await prisma.protocol.createMany({
      data: {
        eventId: eventId,
        competitorId: newCompetitor.id,
        origin: origin as Origin,
        type: 'competitor_create',
        previousValue: null,
        newValue: lastname + ' ' + firstname,
        authorId: userId,
      },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error('Error creating protocol record:', err);
    throw new DatabaseError('Error creating protocol record.');
  }

  const changes = await reconcileEventPunches(prisma, eventId, new Map(), {
    cards: [newCompetitor.card],
    competitorIds: [newCompetitor.id],
  });
  changes.set(newCompetitor.id, newCompetitor.classId);
  return {
    response: {
      message: 'Competitor has been successfully created',
      competitor: await prisma.competitor.findUniqueOrThrow({ where: { id: newCompetitor.id } }),
    },
    changes,
  };
};

/**
 * Deletes all protocols, splits, competitors, teams, and organisations related to event classes.
 *
 * @param {string} eventId - The event ID.
 * @throws {DatabaseError} If any deletion fails.
 */
export const deleteEventCompetitorsAndProtocols = async (
  eventId: string,
  db: AppPrismaClient | Prisma.TransactionClient = prisma,
): Promise<void> => {
  if (db === prisma)
    return eventPunchTransaction(prisma, eventId, (tx) =>
      deleteEventCompetitorsAndProtocols(eventId, tx),
    );
  await lockPunchEvent(db, eventId);
  try {
    // ORIS identities of the competitors (ADR 0021): stale links would keep
    // the event's data source locked (ADR 0022).
    await db.externalRecordLink.deleteMany({
      where: { eventId, entityType: 'COMPETITOR' },
    });

    // 1. Find all class IDs associated with the eventId
    const classIds = await db.class.findMany({
      where: { eventId: eventId },
      select: { id: true },
    });

    const classIdList = classIds.map((cls) => cls.id);

    if (classIdList.length === 0) {
      console.warn(`No classes found for event ${eventId}.`);
      await db.organisation.deleteMany({
        where: { eventId: eventId },
      });
      return;
    }

    // 2. Find all competitors under these classes
    const competitors = await db.competitor.findMany({
      where: { classId: { in: classIdList } },
      select: { id: true },
    });

    const competitorIdList = competitors.map((c) => c.id);

    if (competitorIdList.length > 0) {
      await supersedeCompetitorPunches(db, competitorIdList);
      // 3. Delete Protocols linked to competitors
      await db.protocol.deleteMany({
        where: { competitorId: { in: competitorIdList } },
      });

      // 4. Delete Splits linked to competitors
      await db.split.deleteMany({
        where: { competitorId: { in: competitorIdList } },
      });

      // 5. Delete Competitors
      await db.competitor.deleteMany({
        where: { id: { in: competitorIdList } },
      });
    }

    // Teams reference classId, so remove them here
    await db.team.deleteMany({
      where: { classId: { in: classIdList } },
    });

    await db.organisation.deleteMany({
      where: { eventId: eventId },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error('Failed to delete competitors or protocols:', err);
    throw new DatabaseError('Error deleting competitors or related data');
  }
};

/**
 * Delete single competitor.
 *
 * @param {string} eventId - The event ID.
 * @param {number} competitorId - The competitor ID.
 * @throws {DatabaseError} If any deletion fails.
 */
export const deleteEventCompetitorAndProtocols = async (eventId: string, competitorId: number) => {
  const removed = await eventPunchTransaction(prisma, eventId, async (prisma) => {
    try {
      // 1. Verify that the competitor belongs to the given event
      const competitor = await prisma.competitor.findUnique({
        where: { id: competitorId },
        select: { classId: true, startTime: true, bibNumber: true },
      });

      if (!competitor) {
        console.warn(`Competitor ${competitorId} not found.`);
        return;
      }

      // 2. Check if the competitor's class is associated with the event; load start mode
      const eventClass = await prisma.class.findFirst({
        where: { id: competitor.classId, eventId },
        select: {
          id: true,
          startMode: true,
          event: { select: { defaultStartMode: true } },
        },
      });

      if (!eventClass) {
        console.warn(`Competitor ${competitorId} does not belong to event ${eventId}.`);
        return;
      }

      const effectiveStartMode = resolveEffectiveStartMode(
        eventClass.startMode,
        eventClass.event.defaultStartMode,
      );

      // 3–5. Delete protocols, splits and the competitor atomically, then restore
      //      the start slot vacancy when the class uses a start list.
      await (async (tx: Prisma.TransactionClient) => {
        await supersedeCompetitorPunches(tx, [competitorId]);
        await tx.protocol.deleteMany({ where: { competitorId } });
        await tx.split.deleteMany({ where: { competitorId } });
        await tx.competitor.delete({ where: { id: competitorId } });

        if (requiresStartSlot(effectiveStartMode) && competitor.startTime) {
          await restoreStartSlotVacancy(tx, {
            classId: competitor.classId,
            startTime: competitor.startTime,
            bibNumber: competitor.bibNumber,
          });
        }
      })(prisma);

      return competitor;
    } catch (err) {
      if (isPunchWriteConflict(err)) throw err;
      console.error('Failed to delete competitor or protocols:', err);
      throw new DatabaseError('Error deleting competitor or related data');
    }
  });
  if (removed) {
    await publishUpdatedCompetitor(eventId, removed).catch(console.error);
    await publishUpdatedCompetitors(removed.classId).catch(console.error);
  }
};

/**
 * Deletes all records from the protocol table for a given eventId
 * and removes all competitors associated with that eventId.
 *
 * @param {string} eventId - The ID of the event for which records should be deleted.
 * @throws {DatabaseError} If there is an error deleting records from the database.
 * @returns {string} Success message indicating the data has been deleted.
 */
export const deleteEventCompetitors = async (eventId: string) => {
  try {
    await deleteEventCompetitorsAndProtocols(eventId);
    await prisma.eventImportState.deleteMany({
      where: { eventId: eventId },
    });
  } catch (err) {
    throw err; // already handled inside
  }
  return `All competitors for event ${eventId} have been successfully deleted.`;
};

/**
 * Rremoves single competitor associated with that eventId
 *
 * @param {string} eventId - The ID of the event for which record should be deleted.
 * @param {number} competitorId - The ID of the competitor for which record should be deleted.
 * @throws {DatabaseError} If there is an error deleting record from the database.
 * @returns {string} Success message indicating the data has been deleted.
 */
export const deleteEventCompetitor = async (eventId: string, competitorId: number) => {
  try {
    await deleteEventCompetitorAndProtocols(eventId, competitorId);
  } catch (err) {
    throw err; // already handled inside
  }
  return `The competitor ${competitorId} for event ${eventId} has been successfully deleted.`;
};

/**
 * Deletes all records from the protocol table for a given eventId
 * and removes all competitors, classes, and event password associated with that eventId.
 *
 * @param {string} eventId - The ID of the event for which records should be deleted.
 * @throws {DatabaseError} If there is an error deleting records from the database.
 * @returns {Promise<string>} Success message indicating the data has been deleted.
 */
export const deleteAllEventData = async (
  eventId: string,
  db: AppPrismaClient | Prisma.TransactionClient = prisma,
): Promise<string> => {
  if (db === prisma)
    return eventPunchTransaction(prisma, eventId, (tx) => deleteAllEventData(eventId, tx));
  await lockPunchEvent(db, eventId);
  try {
    // Data generation moves first: offline commands captured against the old
    // data are refused at reconciliation instead of landing on a new import
    // (ADR 0034). Event deletion makes the bump moot but harmless.
    await db.event.update({ where: { id: eventId }, data: { dataEpoch: { increment: 1 } } });

    // Step 1: Delete competitors, protocols, splits
    await deleteEventCompetitorsAndProtocols(eventId, db);

    // Step 1a: Delete card readouts, punches (their receipts cascade) and referee
    // decisions. Kept, the old punches would match new competitors by card number.
    await db.cardReadout.deleteMany({
      where: { eventId: eventId },
    });
    await db.punch.deleteMany({
      where: { eventId: eventId },
    });
    await db.resultDecision.deleteMany({
      where: { eventId: eventId },
    });

    // Step 1b: Delete payment receipts, then entry orders (items, add-ons and status history
    // cascade from Entry). EntryPayment -> Entry is RESTRICT, so receipts must go first;
    // organizers explicitly allow wiping them with the event. Linked BankTransaction rows
    // belong to the bank connection and are kept (their matchedEntryId is set to null).
    // EntryItem -> Class and EntryAddOnItem -> EventService are RESTRICT, so entries must go
    // before classes and services.
    await db.entryPayment.deleteMany({
      where: { eventId: eventId },
    });
    await db.entry.deleteMany({
      where: { eventId: eventId },
    });

    // Step 2: Delete Classes linked to event
    await db.class.deleteMany({
      where: { eventId: eventId },
    });

    // Step 3: Delete course data (courses, course controls, controls, maps).
    // These are only cascaded on full Event deletion, so clear them explicitly
    // here. Delete the dependent CourseControls before their parent Courses, and
    // Controls / CourseMaps last (Course references them via SetNull relations).
    const courses = await db.course.findMany({
      where: { eventId: eventId },
      select: { id: true },
    });
    const courseIds = courses.map((course) => course.id);
    if (courseIds.length > 0) {
      await db.courseControl.deleteMany({
        where: { courseId: { in: courseIds } },
      });
    }
    await db.course.deleteMany({
      where: { eventId: eventId },
    });
    await db.control.deleteMany({
      where: { eventId: eventId },
    });
    await db.courseMap.deleteMany({
      where: { eventId: eventId },
    });
    // without courses any source may upload them again
    await db.event.update({
      where: { id: eventId },
      data: { courseDefinitionSource: null },
    });

    // Step 4: Delete Event Passwords
    await db.eventPassword.deleteMany({
      where: { eventId: eventId },
    });

    // Step 4a: Delete integrations with their API keys. Kept, they would send
    // the emptied lists to the live results service.
    await db.eventIntegration.deleteMany({
      where: { eventId: eventId },
    });

    // Step 5: Delete user-configured event services
    await db.eventService.deleteMany({
      where: { eventId: eventId },
    });

    // Step 6: Delete IOF import state so the same XML can be processed again
    await db.eventImportState.deleteMany({
      where: { eventId: eventId },
    });

    // Step 7: Delete external result sync state, which does not cascade.
    await db.eventExternalResultsSyncState.deleteMany({
      where: { eventId: eventId },
    });

    // Step 8: Delete start list revisions; they refer to the deleted competitors.
    await db.startListRevision.deleteMany({
      where: { eventId: eventId },
    });

    // Step 9: Delete ORIS class identities (competitor ones went in step 1).
    // The event link stays so the event remains linked to its ORIS event;
    // without class and competitor data the data source unlocks (ADR 0022).
    await db.externalRecordLink.deleteMany({
      where: { eventId: eventId, entityType: 'CLASS' },
    });
  } catch (err) {
    if (isPunchWriteConflict(err)) throw err;
    console.error('Failed to delete all event data:', err);
    throw new DatabaseError('Error deleting all event data');
  }
  return `All event data for event ${eventId} have been successfully deleted.`;
};

export const getEventCompetitorDetail = async (
  eventId: string,
  competitorId: string | number,
  dbResponseEvent: Pick<PrismaEvent, 'discipline'>,
) => {
  const competitorIdNumber = toIntegerId(competitorId);
  let competitorData;
  if (!isRelayDiscipline(dbResponseEvent.discipline)) {
    // Return data for an individual competition
    let dbIndividualResponse;
    try {
      dbIndividualResponse = await prisma.competitor.findFirst({
        where: {
          id: competitorIdNumber,
          class: {
            eventId: eventId, // Ensure this matches the structure and type of your eventId
          },
        },
        select: {
          id: true,
          classId: true,
          firstname: true,
          lastname: true,
          bibNumber: true,
          nationality: true,
          registration: true,
          license: true,
          rankingPoints: true,
          rankingReferenceValue: true,
          organisationId: true,
          organisation: { select: organisationSelect },
          card: true,
          startTime: true,
          finishTime: true,
          time: true,
          teamId: true,
          leg: true,
          status: true,
          lateStart: true,
          note: true,
          externalId: true,
          updatedAt: true,
          splits: {
            select: { controlCode: true, time: true },
          },
          class: {
            select: {
              id: true,
              externalId: true,
              name: true,
              startName: true,
              length: true,
              climb: true,
              controlsCount: true,
            },
          },
        },
      });
    } catch (err) {
      console.error(err);
      throw new DatabaseError(
        `Competitor with ID ${competitorId} in the event with ID ${eventId} does not exist in the database`,
      );
    }
    competitorData = dbIndividualResponse;
  } else {
    // Return data for an relay competition
    let dbRelayResponse;
    try {
      dbRelayResponse = await prisma.competitor.findFirst({
        where: {
          id: competitorIdNumber,
          class: {
            eventId: eventId, // Ensure this matches the structure and type of your eventId
          },
        },
        select: {
          id: true,
          classId: true,
          firstname: true,
          lastname: true,
          nationality: true,
          registration: true,
          license: true,
          rankingPoints: true,
          rankingReferenceValue: true,
          organisationId: true,
          organisation: { select: organisationSelect },
          card: true,
          startTime: true,
          finishTime: true,
          time: true,
          teamId: true,
          leg: true,
          status: true,
          note: true,
          externalId: true,
          updatedAt: true,
          splits: {
            select: { controlCode: true, time: true },
          },
          class: {
            select: {
              id: true,
              externalId: true,
              name: true,
              length: true,
              climb: true,
              controlsCount: true,
            },
          },
          team: {
            select: {
              name: true,
              organisationId: true,
              organisation: { select: organisationSelect },
              bibNumber: true,
            },
          },
        },
      });
    } catch (err) {
      console.error(err);
      throw new DatabaseError(
        `Competitor with ID ${competitorId} in the event with ID ${eventId} does not exist in the database`,
      );
    }
    competitorData = dbRelayResponse;
  }
  if (!competitorData) return competitorData;
  const flat = flattenOrganisationRecord(competitorData as OrganisationBackedRecord);
  if (flat && (competitorData as { team?: OrganisationBackedRecord | null }).team) {
    flat.team = flattenOrganisationRecord(
      (competitorData as { team: OrganisationBackedRecord }).team,
    );
  }
  return flat;
};
