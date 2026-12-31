import {
  crossClassDuelCandidatesInputSchema,
  crossClassDuelInputSchema,
  type CrossClassCandidates,
  type CrossClassDuel,
  type CrossClassExclusion,
} from '@repo/shared';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ValidationError } from '../../exceptions/index.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import {
  compareAcrossClasses,
  courseLegKeys,
  CROSS_CLASS_METHODOLOGY,
  resolveRun,
  type CoursePathControl,
} from '../analytics/cross-class.js';
import { findLinkedRegistration } from '../analytics/linked-registration.js';
import { loadControlAliases } from '../course/control-codes.js';
import { getAuthenticatedJwtUserId } from '../user/user.service.js';
import {
  EventNotVisibleError,
  resolveClassVisibility,
  resolveEventVisibility,
  type EventVisibility,
  type VisibilityOptions,
} from '../visibility/event-visibility.policy.js';

const MAX_CANDIDATES = 5000;
const CROSS_CLASS_MAX_OWN_ENTRIES = 10;

const courseSelect = {
  courseControls: {
    orderBy: { sequence: 'asc' },
    select: {
      controlCode: true,
      type: true,
      randomOrder: true,
      control: { select: { type: true } },
    },
  },
} as const;

const classSelect = {
  id: true,
  name: true,
  resultListMode: true,
  courseImportExternalId: true,
  controlsCount: true,
  startName: true,
  course: { select: courseSelect },
  courseVariants: { select: { course: { select: courseSelect } } },
} as const;

type CourseRow = {
  courseControls: Array<{
    controlCode: string;
    type: string | null;
    randomOrder: boolean;
    control: { type: string } | null;
  }>;
};

type ClassRow = {
  id: number;
  name: string;
  courseImportExternalId: string | null;
  course: CourseRow | null;
  courseVariants: Array<{ course: CourseRow }>;
};

const controlsOf = (course: CourseRow): CoursePathControl[] =>
  course.courseControls.map((row) => ({
    code: row.controlCode,
    type: row.type ?? row.control?.type ?? 'CONTROL',
    randomOrder: row.randomOrder,
  }));

/** Courses of every class, with the same name fallback as `getCourseByClassId`. */
async function loadClassCourses(
  db: AppPrismaClient,
  eventId: string,
  classes: readonly ClassRow[],
): Promise<Map<number, CoursePathControl[][]>> {
  const unassigned = classes.filter(
    (row) => !row.course && row.courseVariants.length === 0 && !row.courseImportExternalId,
  );
  const named =
    unassigned.length === 0
      ? []
      : await db.course.findMany({
          where: { eventId, name: { in: unassigned.map((row) => row.name) }, archivedAt: null },
          select: { name: true, ...courseSelect },
        });
  return new Map(
    classes.map((row) => {
      const variants = row.courseVariants.map((variant) => variant.course);
      const own = variants.length > 0 ? variants : row.course ? [row.course] : [];
      const courses =
        own.length > 0
          ? own
          : unassigned.includes(row)
            ? named.filter((course) => course.name === row.name)
            : [];
      return [row.id, courses.map(controlsOf)];
    }),
  );
}

async function requireResults(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
  options: VisibilityOptions,
): Promise<EventVisibility> {
  try {
    const visibility = await resolveEventVisibility(db, auth, eventId, options);
    if (visibility.canReadResults) return visibility;
  } catch (error) {
    if (!(error instanceof EventNotVisibleError)) throw error;
  }
  throw new AuthzError('Event unavailable', 404);
}

export async function loadCrossClassDuel(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  input: unknown,
  options: VisibilityOptions,
): Promise<CrossClassDuel> {
  const parsed = crossClassDuelInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Invalid cross-class duel selection');
  const { eventId, referenceCompetitorId } = parsed.data;
  const ids = [...new Set([referenceCompetitorId, ...parsed.data.competitorIds])];
  const visibility = await requireResults(db, auth, eventId, options);

  // Identify classes first: splits are read only for classes the viewer may analyse.
  const members = await db.competitor.findMany({
    where: { id: { in: ids }, class: { eventId } },
    select: { id: true, classId: true },
  });
  const classes = await db.class.findMany({
    where: { eventId, id: { in: [...new Set(members.map((row) => row.classId))] } },
    select: classSelect,
  });
  const access = await resolveClassVisibility(db, visibility, classes, options.now);
  const allowed = new Set(
    members.filter((row) => access.get(row.classId)?.analyticsAllowed).map((row) => row.id),
  );
  if (!allowed.has(referenceCompetitorId)) {
    throw new AuthzError('Reference competitor is not available', 404);
  }

  const rows = await db.competitor.findMany({
    where: { id: { in: [...allowed] }, class: { eventId } },
    select: {
      id: true,
      classId: true,
      firstname: true,
      lastname: true,
      status: true,
      time: true,
      organisation: { select: { name: true } },
      splits: { orderBy: { id: 'asc' }, select: { controlCode: true, time: true } },
    },
  });
  const courses = await loadClassCourses(db, eventId, classes);
  const aliases = await loadControlAliases(db, eventId);
  const classById = new Map(classes.map((row) => [row.id, row]));
  const byId = new Map(rows.map((row) => [row.id, row]));
  const memberIds = new Set(members.map((row) => row.id));

  const selection = ids.flatMap((id) => {
    const row = byId.get(id);
    if (!row) return [];
    const cls = classById.get(row.classId)!;
    const result = resolveRun({
      status: row.status,
      time: row.time,
      splits: row.splits,
      courses: courses.get(row.classId) ?? [],
      controlsCount: cls.controlsCount,
      startName: cls.startName,
      aliases,
    });
    return [{ id, row, cls, result }];
  });

  return {
    referenceCompetitorId,
    competitors: selection.map(({ id, row, cls, result }) => ({
      id,
      firstname: row.firstname,
      lastname: row.lastname,
      organisation: row.organisation?.name ?? null,
      classId: cls.id,
      className: cls.name,
      status: row.status,
      issue: result.issue,
      source: result.run?.source ?? null,
    })),
    excluded: ids
      .filter((id) => !byId.has(id))
      .map((competitorId) => ({
        competitorId,
        reason: (memberIds.has(competitorId)
          ? 'NOT_PUBLISHED'
          : 'UNAVAILABLE') satisfies CrossClassExclusion,
      })),
    ...compareAcrossClasses(selection),
    methodology: CROSS_CLASS_METHODOLOGY,
  };
}

export async function loadCrossClassCandidates(
  db: AppPrismaClient,
  auth: AuthzAuthContext | null | undefined,
  input: unknown,
  options: VisibilityOptions,
): Promise<CrossClassCandidates> {
  const parsed = crossClassDuelCandidatesInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Invalid cross-class duel event');
  const { eventId, referenceCompetitorId } = parsed.data;
  const visibility = await requireResults(db, auth, eventId, options);
  const classes = await db.class.findMany({
    where: { eventId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: classSelect,
  });
  const access = await resolveClassVisibility(db, visibility, classes, options.now);
  const accessible = classes.filter((row) => access.get(row.id)?.analyticsAllowed);
  const competitors = await db.competitor.findMany({
    where: {
      classId: { in: accessible.map((row) => row.id) },
      class: { eventId },
      splits: { some: { time: { not: null } } },
    },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    take: MAX_CANDIDATES,
    select: {
      id: true,
      classId: true,
      firstname: true,
      lastname: true,
      organisation: { select: { name: true } },
    },
  });

  const referenceClassId = competitors.find((row) => row.id === referenceCompetitorId)?.classId;
  const courses =
    referenceClassId === undefined
      ? new Map<number, CoursePathControl[][]>()
      : await loadClassCourses(db, eventId, accessible);
  const keys = new Map(
    accessible.map((row) => [row.id, courseLegKeys(courses.get(row.id) ?? [], row.startName)]),
  );
  const reference = referenceClassId === undefined ? null : keys.get(referenceClassId);
  const sharedLegs = (classId: number) => {
    const own = keys.get(classId);
    if (!reference || !own) return null;
    // A repeated leg matches only between identical courses.
    const identical =
      classId === referenceClassId ||
      (own.signature !== null && own.signature === reference.signature);
    return [...own.totals].filter(([key, count]) => {
      const mine = reference.totals.get(key);
      return mine !== undefined && (identical || (mine === 1 && count === 1));
    }).length;
  };

  return {
    classes: classes.map((row) => ({
      id: row.id,
      name: row.name,
      accessible: keys.has(row.id),
      sharedLegs: keys.has(row.id) ? sharedLegs(row.id) : null,
    })),
    competitors: competitors.map((row) => ({
      id: row.id,
      firstname: row.firstname,
      lastname: row.lastname,
      organisation: row.organisation?.name ?? null,
      classId: row.classId,
    })),
  };
}

/** The signed-in user's entries in the event, by the identity rule of the class duel. */
export async function findMyCrossClassCompetitorIds(
  db: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: unknown,
  options: VisibilityOptions,
): Promise<number[]> {
  const parsed = crossClassDuelCandidatesInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Invalid cross-class duel event');
  const { eventId } = parsed.data;
  const userId = getAuthenticatedJwtUserId(auth);
  const visibility = await requireResults(db, auth, eventId, options);
  const identity = await findLinkedRegistration(db, userId);
  if (!identity) return [];
  // ORIS registrations say nothing about events imported from another source.
  const event = await db.event.findFirst({
    where: { id: eventId, OR: [{ externalSource: null }, { externalSource: 'ORIS' }] },
    select: { date: true },
  });
  if (!event) return [];
  const registration = await identity.inYear(event.date.getUTCFullYear());
  if (!registration) return [];

  const matches = await db.competitor.findMany({
    // Only entries the duel can offer: the same condition as the candidates.
    where: { class: { eventId }, registration, splits: { some: { time: { not: null } } } },
    orderBy: { id: 'asc' },
    take: CROSS_CLASS_MAX_OWN_ENTRIES,
    select: { id: true, class: { select: { id: true, resultListMode: true } } },
  });
  const access = await resolveClassVisibility(
    db,
    visibility,
    matches.map((row) => row.class),
    options.now,
  );
  return matches.filter((row) => access.get(row.class.id)?.analyticsAllowed).map((row) => row.id);
}
