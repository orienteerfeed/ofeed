import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '../../generated/prisma/client.js';
import prisma from '../../db/prisma.js';
import { publishClassesUpdated } from '../../lib/pubsub.js';
import { RESULT_BEARING_STATUSES } from './course.service.js';
import type { CourseImport } from './course-definition.schema.js';
import {
  checkCourseSource,
  CourseDefinitionError,
  lockCourseEvent,
} from './course-definition.source.js';

type Tx = Prisma.TransactionClient;
const conflict = (message: string): never => {
  throw new CourseDefinitionError(409, message);
};
const invalid = (message: string): never => {
  throw new CourseDefinitionError(422, message);
};
const key = (s: string) => s.normalize('NFC').toLowerCase();
const differs = <T extends object>(row: T, patch: Partial<T>) =>
  (Object.keys(patch) as (keyof T)[]).some((k) => {
    const value = patch[k];
    if (value === undefined) return false;
    const old = row[k];
    if (Prisma.Decimal.isDecimal(value))
      return !Prisma.Decimal.isDecimal(old) || !value.equals(old);
    return !isDeepStrictEqual(old, value === Prisma.DbNull ? null : value);
  });

function ensureUnique(values: string[], label: string) {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(key(value))) invalid(`Duplicate ${label}: ${value}.`);
    seen.add(key(value));
  }
}

function ensureRange(min: number | Date | null, max: number | Date | null, label: string) {
  if (min !== null && max !== null && min > max) invalid(`Invalid ${label} range.`);
}

const variantIds = (ids: number[]) => [...ids].sort((a, b) => a - b);
const group = <T extends { id: number }>(row: T | null, data: Partial<T>) =>
  !row ? 'created' : differs(row, data) ? 'updated' : 'unchanged';

const resultFields = {
  OR: [
    { time: { not: null } },
    { finishTime: { not: null } },
    { splits: { some: {} } },
    { status: { in: RESULT_BEARING_STATUSES } },
  ],
} satisfies Prisma.CompetitorWhereInput;

async function protectsResults(tx: Tx, courseId: number) {
  return !!(await tx.competitor.findFirst({
    where: {
      ...resultFields,
      class: { OR: [{ courseId }, { courseVariants: { some: { courseId } } }] },
    },
    select: { id: true },
  }));
}

const includeCourse = {
  courseControls: { orderBy: { sequence: 'asc' } as const, include: { control: true } },
  map: true,
  classVariants: { select: { classId: true } },
};

export async function listCourseDefinitions(eventId: string, externalId?: string) {
  // Managed definitions only; legacy courses remain on the existing IOF/GraphQL surface.
  const event = await prisma.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { courseDefinitionSource: true, courseDefinitionRevision: true },
  });
  const courses = await prisma.course.findMany({
    where: { eventId, archivedAt: null, importSource: { not: null }, externalId },
    orderBy: { id: 'asc' },
    include: includeCourse,
  });
  if (externalId && !courses.length) throw new CourseDefinitionError(404, 'Course not found.');
  return {
    source: event.courseDefinitionSource?.replace(/^api:/, '') ?? null,
    revision: event.courseDefinitionRevision,
    courses,
  };
}

async function applyDefinitions(tx: Tx, eventId: string, data: CourseImport, deleteId?: string) {
  const event = await lockCourseEvent(tx, eventId);
  const source = `api:${data.source}`;
  checkCourseSource(event.courseDefinitionSource, source);
  if (data.revision !== undefined && data.revision !== event.courseDefinitionRevision) {
    conflict('Course configuration has changed; fetch its revision before retrying sync.');
  }
  ensureUnique(
    data.maps.map((m) => m.externalId),
    'map ID',
  );
  ensureUnique(
    data.controls.map((c) => c.code),
    'control code',
  );
  ensureUnique(
    data.courses.map((c) => c.externalId),
    'course ID',
  );
  ensureUnique(
    data.courses.map((c) => c.name),
    'course name',
  );
  ensureUnique(
    data.classes.map((c) => c.externalId),
    'category ID',
  );
  ensureUnique(
    data.classes.map((c) => c.name),
    'category name',
  );
  ensureUnique(
    data.classes.flatMap((c) => (c.iofExternalId ? [c.iofExternalId] : [])),
    'IOF category ID',
  );

  const counts = { created: 0, updated: 0, unchanged: 0, deleted: 0 };
  const courseIds: { externalId: string; id: number }[] = [];
  let classesChanged = false;
  const classIds: { externalId: string; id: number }[] = [];
  const missingPositions: { externalId: string; mapExternalId: string | null; code: string }[] = [];
  const maps = new Map(
    (await tx.courseMap.findMany({ where: { eventId } })).flatMap((row) =>
      row.externalId ? [[key(row.externalId), row] as const] : [],
    ),
  );
  for (const map of data.maps) {
    const old = maps.get(key(map.externalId)) ?? null;
    const patch = {
      scale: map.scale,
      mapPositionUnit: map.unit,
      mapTopLeftX: map.bounds === undefined ? undefined : (map.bounds?.topLeftX ?? null),
      mapTopLeftY: map.bounds === undefined ? undefined : (map.bounds?.topLeftY ?? null),
      mapBottomRightX: map.bounds === undefined ? undefined : (map.bounds?.bottomRightX ?? null),
      mapBottomRightY: map.bounds === undefined ? undefined : (map.bounds?.bottomRightY ?? null),
      rendering:
        map.rendering === null
          ? Prisma.DbNull
          : map.rendering === undefined
            ? undefined
            : (JSON.parse(JSON.stringify(map.rendering)) as Prisma.InputJsonObject),
    };
    const action = group(old, patch as Partial<NonNullable<typeof old>>);
    const row = !old
      ? await tx.courseMap.create({ data: { eventId, externalId: map.externalId, ...patch } })
      : action === 'updated'
        ? await tx.courseMap.update({ where: { id: old.id }, data: patch })
        : old;
    maps.set(key(map.externalId), row);
    counts[action]++;
  }

  const controls = new Map(
    (await tx.control.findMany({ where: { eventId } })).map((row) => [key(row.code), row]),
  );
  for (const control of data.controls) {
    const old = controls.get(key(control.code)) ?? null;
    if (control.positions) {
      ensureUnique(
        control.positions.map((p) => p.mapExternalId),
        `map position for ${control.code}`,
      );
      for (const pos of control.positions) {
        if (!maps.has(key(pos.mapExternalId)))
          invalid(`Unknown map ${pos.mapExternalId} for control ${control.code}.`);
      }
    }
    const positions = control.positions
      ?.map((p) => ({
        ...p,
        mapExternalId: maps.get(key(p.mapExternalId))!.externalId!,
      }))
      .sort((a, b) => a.mapExternalId.localeCompare(b.mapExternalId));
    const single = positions?.length === 1 ? positions[0] : null;
    const patch = {
      type: control.type,
      name: control.name,
      description: control.description,
      radio:
        old?.radioManual || (event.courseDefinitionSource === null && old?.radio)
          ? undefined
          : control.radio,
      latitude: control.gps === undefined ? undefined : (control.gps?.lat ?? null),
      longitude: control.gps === undefined ? undefined : (control.gps?.lon ?? null),
      altitude: control.gps === undefined ? undefined : (control.gps?.altitude ?? null),
      positions,
      mapX: positions === undefined ? undefined : (single?.x ?? null),
      mapY: positions === undefined ? undefined : (single?.y ?? null),
      mapUnit: single ? maps.get(key(single.mapExternalId))!.mapPositionUnit : undefined,
    };
    const action = group(old, patch as Partial<NonNullable<typeof old>>);
    if (
      old &&
      old.type !== control.type &&
      (await tx.courseControl.findFirst({
        where: { controlId: old.id },
        select: { id: true },
      }))
    )
      conflict(`Cannot change the type of control ${control.code} while it is used by a course.`);
    const row = !old
      ? await tx.control.create({ data: { eventId, code: control.code, ...patch } })
      : action === 'updated'
        ? await tx.control.update({ where: { id: old.id }, data: patch })
        : old;
    controls.set(key(control.code), row);
    counts[action]++;
  }

  const allCourses = await tx.course.findMany({
    where: { eventId },
    include: { courseControls: { orderBy: { sequence: 'asc' } } },
  });
  const courses = new Map(
    allCourses.flatMap((row) =>
      row.importSource === data.source && row.externalId
        ? [[key(row.externalId), row] as const]
        : [],
    ),
  );
  const included = new Set(data.courses.map((c) => key(c.externalId)));
  for (const course of data.courses) {
    let old = courses.get(key(course.externalId)) ?? null;
    if (!old) {
      // A re-import in the source system can give a course a new ID. The course of the same
      // name that the sync leaves out (or archived by an older import) keeps its row and takes
      // the new ID, so the name stays unique and the competitors keep their course.
      const renamed = [...courses.values()].find(
        (c) =>
          key(c.name) === key(course.name) &&
          (c.archivedAt || (data.mode === 'sync' && !included.has(key(c.externalId!)))),
      );
      if (renamed) {
        courses.delete(key(renamed.externalId!));
        old = renamed;
      }
    }
    if (allCourses.some((c) => c.id !== old?.id && key(c.name) === key(course.name))) {
      conflict(`Course name already belongs to a different ID: ${course.name}.`);
    }
    const map = course.mapExternalId ? maps.get(key(course.mapExternalId)) : undefined;
    if (course.mapExternalId && !map)
      invalid(`Unknown map ${course.mapExternalId} for course ${course.externalId}.`);
    const mapExternalId =
      course.mapExternalId === undefined ? (old?.externalMapId ?? null) : (map?.externalId ?? null);
    const steps = course.controls.map((step, i) => {
      const control =
        controls.get(key(step.code)) ??
        invalid(`Unknown control ${step.code} in course ${course.externalId}.`);
      if (
        (i === 0 && control.type !== 'START') ||
        (i === course.controls.length - 1 && control.type !== 'FINISH') ||
        (i > 0 &&
          i < course.controls.length - 1 &&
          (control.type === 'START' || control.type === 'FINISH'))
      ) {
        invalid(`Course ${course.externalId} must run from START to FINISH.`);
      }
      const positions = control.positions;
      if (
        !mapExternalId ||
        !Array.isArray(positions) ||
        !positions.some(
          (p) =>
            p && typeof p === 'object' && 'mapExternalId' in p && p.mapExternalId === mapExternalId,
        )
      ) {
        missingPositions.push({ externalId: course.externalId, mapExternalId, code: control.code });
      }
      return {
        sequence: i + 1,
        controlId: control.id,
        controlCode: control.code,
        type: control.type,
        mapText: step.mapText ?? null,
        mapTextX: step.mapTextPosition?.x ?? null,
        mapTextY: step.mapTextPosition?.y ?? null,
        mapTextUnit: step.mapTextPosition?.unit ?? null,
        legLength: step.legLength ?? null,
        score: step.score ?? null,
        randomOrder: step.randomOrder ?? false,
        specialInstruction: step.specialInstruction ?? 'NONE',
        tapedRouteLength: step.tapedRouteLength ?? null,
      };
    });
    const stepsChanged =
      !old ||
      steps.length !== old.courseControls.length ||
      steps.some((s, i) => differs(old.courseControls[i]!, s));
    const patch = {
      externalId: course.externalId,
      name: course.name,
      courseFamily: course.family,
      length: course.length,
      climb: course.climb,
      controlsCount: steps.filter((s) => s.type === 'CONTROL').length,
      archivedAt: null,
      mapId: course.mapExternalId === undefined ? undefined : (map?.id ?? null),
      externalMapId: course.mapExternalId === undefined ? undefined : (map?.externalId ?? null),
    };
    if (
      old &&
      (stepsChanged || differs(old, { length: patch.length, climb: patch.climb })) &&
      (await protectsResults(tx, old.id))
    ) {
      conflict(
        `Course ${course.externalId} already has results; its definition cannot be changed.`,
      );
    }
    const action = !old ? 'created' : stepsChanged || differs(old, patch) ? 'updated' : 'unchanged';
    const row = !old
      ? await tx.course.create({
          data: {
            eventId,
            externalId: course.externalId,
            importSource: data.source,
            ...patch,
            courseControls: {
              create: steps.map(({ controlId, ...step }) => ({
                ...step,
                control: { connect: { id: controlId } },
              })),
            },
          },
          include: { courseControls: { orderBy: { sequence: 'asc' } } },
        })
      : action === 'updated'
        ? await tx.course.update({
            where: { id: old.id },
            data: {
              ...patch,
              courseControls: stepsChanged
                ? {
                    deleteMany: {},
                    create: steps.map(({ controlId, ...step }) => ({
                      ...step,
                      control: { connect: { id: controlId } },
                    })),
                  }
                : undefined,
            },
            include: { courseControls: { orderBy: { sequence: 'asc' } } },
          })
        : old;
    courses.set(key(course.externalId), row);
    courseIds.push({ externalId: course.externalId, id: row.id });
    counts[action]++;
  }

  const existingClasses = await tx.class.findMany({
    where: { eventId },
    include: {
      courseVariants: { select: { courseId: true } },
    },
  });
  const usedClasses = new Set<number>();
  for (const category of data.classes) {
    const matchByImport = existingClasses.find(
      (c) => c.courseImportExternalId && key(c.courseImportExternalId) === key(category.externalId),
    );
    const matchByIof = existingClasses.find(
      (c) =>
        c.externalId && key(c.externalId) === key(category.iofExternalId ?? category.externalId),
    );
    if (matchByImport && matchByIof && matchByImport.id !== matchByIof.id) {
      conflict(`Category identifiers resolve to different records: ${category.externalId}.`);
    }
    const sameName = existingClasses.filter((c) => key(c.name) === key(category.name));
    const existing =
      matchByImport ??
      matchByIof ??
      (sameName.length === 1 && !sameName[0]!.externalId && !sameName[0]!.courseImportExternalId
        ? sameName[0]
        : null);
    if (
      sameName.some((c) => c.id !== existing?.id) ||
      (existing && usedClasses.has(existing.id)) ||
      (existing?.courseImportExternalId &&
        key(existing.courseImportExternalId) !== key(category.externalId)) ||
      (category.iofExternalId &&
        existing?.externalId &&
        key(existing.externalId) !== key(category.iofExternalId))
    ) {
      conflict(
        `Category ${category.name} has an ambiguous or different external ID; supply the matching IOF ID.`,
      );
    }
    const ids = category.courseExternalIds?.map((externalId) => {
      const row = courses.get(key(externalId));
      if (!row || row.archivedAt)
        return invalid(`Unknown course ${externalId} for category ${category.externalId}.`);
      return row.id;
    });
    if (category.courseExternalIds)
      ensureUnique(category.courseExternalIds, `variant in category ${category.externalId}`);
    const previousIds = existing?.courseVariants.length
      ? existing.courseVariants.map((v) => v.courseId)
      : existing?.courseId != null
        ? [existing.courseId]
        : [];
    const assign =
      ids !== undefined && !isDeepStrictEqual(variantIds(ids), variantIds(previousIds));
    if (
      assign &&
      existing &&
      (await tx.competitor.findFirst({
        where: { ...resultFields, classId: existing.id },
        select: { id: true },
      }))
    )
      conflict(
        `Category ${category.externalId} already has results; its variants cannot be changed.`,
      );
    const settings = category.settings ?? {};
    const date = (value: string | null | undefined): Date | null | undefined =>
      value === null ? null : value === undefined ? undefined : new Date(value);
    const patch = {
      ...settings,
      name: category.name,
      courseImportExternalId: category.externalId,
      startWindowFrom: date(settings.startWindowFrom),
      startWindowTo: date(settings.startWindowTo),
      fee:
        settings.fee === null
          ? null
          : settings.fee === undefined
            ? undefined
            : new Prisma.Decimal(settings.fee),
      courseId: ids === undefined ? undefined : ids.length === 1 ? ids[0] : null,
    };
    const final = {
      ...existing,
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
    } as Partial<typeof patch>;
    ensureRange(final.minAge ?? null, final.maxAge ?? null, 'age');
    ensureRange(final.minTeamMembers ?? null, final.maxTeamMembers ?? null, 'team size');
    ensureRange(final.startWindowFrom ?? null, final.startWindowTo ?? null, 'start window');
    if (
      existing &&
      settings.maxNumberOfCompetitors != null &&
      settings.maxNumberOfCompetitors !== existing.maxNumberOfCompetitors
    ) {
      const active = await tx.competitor.count({ where: { classId: existing.id } });
      const pending = await tx.entryItem.count({
        where: {
          classId: existing.id,
          competitorId: null,
          entry: { status: { in: ['RECEIVED', 'APPROVED'] } },
        },
      });
      if (settings.maxNumberOfCompetitors < active + pending)
        conflict(`Category ${category.externalId} capacity is below current entries.`);
    }
    const action = !existing
      ? 'created'
      : assign || differs(existing, patch)
        ? 'updated'
        : 'unchanged';
    const row = !existing
      ? await tx.class.create({
          data: {
            eventId,
            externalId: category.iofExternalId ?? category.externalId,
            ...patch,
            courseVariants: ids?.length
              ? { createMany: { data: ids.map((courseId) => ({ courseId })) } }
              : undefined,
          },
        })
      : action === 'updated'
        ? await tx.class.update({
            where: { id: existing.id },
            data: {
              ...patch,
              externalId: existing.externalId ?? category.iofExternalId ?? category.externalId,
              courseVariants:
                assign && ids
                  ? { deleteMany: {}, createMany: { data: ids.map((courseId) => ({ courseId })) } }
                  : undefined,
            },
          })
        : existing;
    classesChanged ||= action !== 'unchanged';
    usedClasses.add(row.id);
    classIds.push({ externalId: category.externalId, id: row.id });
    counts[action]++;
  }

  // Courses left out of a sync are deleted, archived ones of an older import included.
  const deletes = [...courses.values()].filter(
    (c) =>
      c.externalId &&
      (deleteId
        ? key(c.externalId) === key(deleteId)
        : data.mode === 'sync' && !included.has(key(c.externalId))),
  );
  for (const course of deletes) {
    if (
      await tx.class.findFirst({
        where: {
          eventId,
          OR: [{ courseId: course.id }, { courseVariants: { some: { courseId: course.id } } }],
        },
        select: { id: true },
      })
    )
      conflict(`Course ${course.externalId} is still assigned to a category.`);
    // course controls and category variants are removed by the cascade
    await tx.course.delete({ where: { id: course.id } });
    counts.deleted++;
  }
  const changed = counts.created + counts.updated + counts.deleted > 0;
  let revision = event.courseDefinitionRevision;
  if (changed) {
    const updated = await tx.event.update({
      where: { id: eventId },
      data: {
        courseDefinitionSource: source,
        courseDefinitionRevision: { increment: 1 },
      },
      select: { courseDefinitionRevision: true },
    });
    revision = updated.courseDefinitionRevision;
  }
  return {
    classesChanged,
    response: {
      counts,
      revision: data.dryRun ? event.courseDefinitionRevision : revision,
      courseIds,
      classIds,
      missingPositions,
    },
  };
}

class Preview extends Error {
  constructor(public readonly result: Awaited<ReturnType<typeof applyDefinitions>>['response']) {
    super('Preview');
  }
}

export async function importCourseDefinitions(
  eventId: string,
  data: CourseImport,
  deleteId?: string,
) {
  try {
    const { classesChanged, response } = await prisma.$transaction(
      async (tx) => {
        const result = await applyDefinitions(tx, eventId, data, deleteId);
        if (data.dryRun) throw new Preview({ ...result.response, courseIds: [], classIds: [] });
        return result;
      },
      { timeout: 60000 },
    );
    if (classesChanged) publishClassesUpdated(eventId);
    return response;
  } catch (error) {
    if (error instanceof Preview) return error.result;
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new CourseDefinitionError(
        409,
        'An external ID or name conflicts with an existing record.',
      );
    }
    throw error;
  }
}
