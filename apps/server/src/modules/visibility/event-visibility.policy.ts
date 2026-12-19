import type { EventPermission } from '@repo/event-core';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type {
  Prisma,
  ResultListMode,
  SplitPublicationMode,
} from '../../generated/prisma/client.js';
import { isAuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import { computeSplitPublicationStatus } from '../event/split-publication.service.js';
import { loadEventAccess } from '../organizer/access.service.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

/**
 * Central publication and visibility policy (brief §9, ADR 0034).
 *
 * Resolved before protected data is queried. Spectators and athletes see only
 * published data; staff of the event see unpublished data only when their
 * current event permissions allow it AND the caller allows staff access (for a
 * connector: the `organizer:read` scope). Inaccessible and missing events are
 * indistinguishable to callers (`EventNotVisibleError`).
 */
export class EventNotVisibleError extends Error {
  constructor() {
    super('Event not found or not accessible');
    this.name = 'EventNotVisibleError';
  }
}

export type EffectiveResultMode = 'Default' | 'Unordered' | 'UnorderedNoTimes';

export interface ClassVisibility {
  classId: number;
  resultMode: EffectiveResultMode;
  /** Ranks and time behind may be shown (Default mode, or staff). */
  showRanks: boolean;
  /** Final times may be shown (not UnorderedNoTimes, or staff). */
  showTimes: boolean;
  /** Full split times and every metric derived from them. */
  splitsVisible: boolean;
  splitsReason:
    | 'PUBLISHED'
    | 'STAFF'
    | 'WAITING_FOR_LAST_START'
    | 'WAITING_FOR_SCHEDULED'
    | 'DISABLED'
    | 'HIDDEN_BY_RESULT_MODE';
  /** Leg-by-leg analytics allowed: splits visible and times allowed. */
  analyticsAllowed: boolean;
}

export interface EventVisibility {
  eventId: string;
  published: boolean;
  /** Staff access actually used for this request (permission AND caller allowance). */
  staffPermissions: ReadonlySet<EventPermission>;
  isStaff: boolean;
  canReadEvent: boolean;
  canReadStartList: boolean;
  canReadResults: boolean;
  canReadCourseGeometry: boolean;
  canReadEntries: boolean;
  splitPublicationMode: SplitPublicationMode;
  splitPublicationAt: Date | null;
}

export interface VisibilityOptions {
  /** Whether staff permissions may widen access for this caller. */
  allowStaffAccess: boolean;
  now?: Date;
}

const EMPTY: ReadonlySet<EventPermission> = new Set();

async function staffPermissionsFor(
  db: Db,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
): Promise<ReadonlySet<EventPermission>> {
  if (!auth?.isAuthenticated || auth.type !== 'jwt') return EMPTY;
  try {
    const access = await loadEventAccess(db, auth, eventId);
    return access.permissions;
  } catch (error) {
    if (isAuthzError(error)) return EMPTY;
    throw error;
  }
}

export async function resolveEventVisibility(
  db: Db,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
  options: VisibilityOptions,
): Promise<EventVisibility> {
  if (typeof eventId !== 'string' || eventId.length === 0 || eventId.length > 64) {
    throw new EventNotVisibleError();
  }
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      published: true,
      splitPublicationMode: true,
      splitPublicationAt: true,
      startListRevisions: {
        where: { publishedAt: { not: null } },
        select: { id: true },
        take: 1,
      },
      _count: { select: { startListRevisions: true } },
    },
  });
  if (!event) throw new EventNotVisibleError();

  const staffPermissions = options.allowStaffAccess
    ? await staffPermissionsFor(db, auth, eventId)
    : EMPTY;
  const has = (permission: EventPermission) => staffPermissions.has(permission);
  const isStaff = has('event.read');

  // OFeed-drawn start lists are visible once a revision was published (ADR 0025);
  // start times imported from other systems are public with the event.
  const startListPublished =
    event._count.startListRevisions === 0 || event.startListRevisions.length > 0;

  const visibility: EventVisibility = {
    eventId: event.id,
    published: event.published,
    staffPermissions,
    isStaff,
    canReadEvent: event.published || isStaff,
    canReadStartList: (event.published && startListPublished) || has('startlist.read') || isStaff,
    canReadResults: event.published || has('results.read'),
    canReadCourseGeometry: has('courses.read'),
    canReadEntries: has('entries.read'),
    splitPublicationMode: event.splitPublicationMode,
    splitPublicationAt: event.splitPublicationAt,
  };
  if (!visibility.canReadEvent) throw new EventNotVisibleError();
  return visibility;
}

/**
 * Per-class result and split visibility. `classes` must belong to the event
 * (callers load them with `where: { eventId }`).
 */
export async function resolveClassVisibility(
  db: Db,
  visibility: EventVisibility,
  classes: ReadonlyArray<{ id: number; resultListMode: ResultListMode | null }>,
  now = new Date(),
): Promise<Map<number, ClassVisibility>> {
  const staffResults = visibility.staffPermissions.has('results.read');
  const lastStarts = new Map<number, Date | null>();
  if (visibility.splitPublicationMode === 'LAST_START' && classes.length > 0) {
    const rows = await db.competitor.groupBy({
      by: ['classId'],
      where: { classId: { in: classes.map((entry) => entry.id) }, startTime: { not: null } },
      _max: { startTime: true },
    });
    for (const row of rows) lastStarts.set(row.classId, row._max.startTime ?? null);
  }
  const result = new Map<number, ClassVisibility>();
  for (const entry of classes) {
    const resultMode: EffectiveResultMode =
      entry.resultListMode === 'Unordered' || entry.resultListMode === 'UnorderedNoTimes'
        ? entry.resultListMode
        : 'Default';
    const publishAt =
      visibility.splitPublicationMode === 'LAST_START'
        ? (lastStarts.get(entry.id) ?? null)
        : visibility.splitPublicationAt;
    const status = computeSplitPublicationStatus({
      mode: visibility.splitPublicationMode,
      publishAt,
      canBypass: false,
      now,
    });
    const showTimes = staffResults || resultMode !== 'UnorderedNoTimes';
    const showRanks = staffResults || resultMode === 'Default';
    let splitsVisible: boolean;
    let splitsReason: ClassVisibility['splitsReason'];
    if (staffResults) {
      splitsVisible = true;
      splitsReason = 'STAFF';
    } else if (!visibility.canReadResults) {
      splitsVisible = false;
      splitsReason = 'DISABLED';
    } else if (resultMode === 'UnorderedNoTimes') {
      // Split times would reveal the hidden final time.
      splitsVisible = false;
      splitsReason = 'HIDDEN_BY_RESULT_MODE';
    } else {
      splitsVisible = status.isPublished;
      splitsReason = status.reason;
    }
    result.set(entry.id, {
      classId: entry.id,
      resultMode,
      showRanks,
      showTimes,
      splitsVisible,
      splitsReason,
      // Leg ranking and time loss are rankings; unordered lists must not be rebuilt from splits.
      analyticsAllowed: splitsVisible && (staffResults || resultMode === 'Default'),
    });
  }
  return result;
}
