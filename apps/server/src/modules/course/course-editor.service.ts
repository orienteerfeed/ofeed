/**
 * Courses and controls edited by the organizer of an event with the data source
 * OFeed (docs/specs/course-management.md). A change re-evaluates the readouts it
 * concerns, so a replaced unit can be set while the event is running.
 */

import { sourceCapabilities } from '@repo/event-core';
import {
  CONTROL_CODE_PATTERN,
  controlCreateInputSchema,
  controlUpdateInputSchema,
  courseCreateInputSchema,
  courseUpdateInputSchema,
} from '@repo/shared';
import type { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { publishClassesUpdated } from '../../lib/pubsub.js';
import { requireEventOwnerOrAdmin, type AuthzAuthContext } from '../../utils/authz.js';
import { reevaluateReadoutsAfter } from '../operations/readout-result.js';
import { writeAudit } from '../organizer/audit.js';
import { eventPunchTransaction, publishPunchChanges } from '../punch/punch-write.js';
import { reevaluateCardPunchesAfter } from '../punch/punch.service.js';
import {
  controlCodesOf,
  newSequence,
  rebuildSequence,
  sequenceSelect,
  type SequenceRow,
} from './course-sequence.js';
import { sortControlCodes } from './course.service.js';

type Tx = Prisma.TransactionClient;
type Auth = AuthzAuthContext | null | undefined;

export interface CourseEditResult {
  id: number;
  /** Competitors whose result or splits changed with the new definition. */
  updatedCompetitors: number;
}

export interface EventCourseControl {
  id: number;
  code: string;
  alternativeCode: string | null;
  name: string | null;
  radio: boolean;
  courseNames: string[];
}

export interface EventCourse {
  id: number;
  name: string;
  length: number | null;
  climb: number | null;
  controlCodes: string[];
  classIds: number[];
}

export interface EventCourses {
  controls: EventCourseControl[];
  courses: EventCourse[];
}

const naturalOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export async function getEventCourses(
  prisma: AppPrismaClient,
  auth: Auth,
  eventId: string,
): Promise<EventCourses> {
  await requireEventOwnerOrAdmin(prisma, auth, eventId);
  const [controls, courses] = await Promise.all([
    prisma.control.findMany({
      where: { eventId, type: 'CONTROL' },
      select: { id: true, code: true, alternativeCode: true, name: true, radio: true },
    }),
    prisma.course.findMany({
      where: { eventId, archivedAt: null },
      select: {
        id: true,
        name: true,
        length: true,
        climb: true,
        classes: { select: { id: true } },
        classVariants: { select: { classId: true } },
        courseControls: {
          orderBy: { sequence: 'asc' },
          select: { controlId: true, controlCode: true, type: true },
        },
      },
    }),
  ]);
  courses.sort((a, b) => naturalOrder.compare(a.name, b.name));
  return {
    controls: controls
      .sort((a, b) => sortControlCodes(a.code, b.code))
      .map((control) => ({
        ...control,
        courseNames: courses
          .filter((course) => course.courseControls.some((row) => row.controlId === control.id))
          .map((course) => course.name),
      })),
    courses: courses.map((course) => ({
      id: course.id,
      name: course.name,
      length: course.length,
      climb: course.climb,
      controlCodes: controlCodesOf(course.courseControls),
      classIds: [
        ...new Set([
          ...course.classes.map((row) => row.id),
          ...course.classVariants.map((row) => row.classId),
        ]),
      ],
    })),
  };
}

function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Invalid input.');
  }
  return parsed.data;
}

interface AuditedChange {
  id: number;
  action: string;
  targetType: 'Control' | 'Course';
  details: Prisma.InputJsonObject;
}

/** Runs one change under the event lock and brings stored results up to date. */
async function edit(
  prisma: AppPrismaClient,
  auth: Auth,
  eventId: string,
  change: (tx: Tx) => Promise<AuditedChange>,
): Promise<CourseEditResult> {
  const access = await requireEventOwnerOrAdmin(prisma, auth, eventId);
  const actorId = access.userId;
  if (actorId === null) throw new ValidationError('A user session is required.');

  const { id, competitors } = await eventPunchTransaction(prisma, eventId, async (tx) => {
    const event = await tx.event.findUnique({
      where: { id: eventId },
      select: { dataSource: true },
    });
    if (!event || !sourceCapabilities(event.dataSource).manageCoursesInOfeed) {
      throw new ConflictError(
        'Courses and controls can be edited only in events with the data source OFeed.',
        'DATA_SOURCE_MISMATCH',
      );
    }
    const options = { eventId, actorId };
    const done: AuditedChange[] = [];
    let competitors = new Map<number, number>();
    const readouts = await reevaluateReadoutsAfter(tx, options, async () => {
      competitors = await reevaluateCardPunchesAfter(tx, options, async () => {
        done.push(await change(tx));
      });
    });
    for (const [competitorId, classId] of readouts) competitors.set(competitorId, classId);

    const [audited] = done;
    if (!audited) throw new Error('The course change did not run.');
    await writeAudit(tx, {
      actorId,
      eventId,
      action: audited.action,
      targetType: audited.targetType,
      targetId: String(audited.id),
      details: { ...audited.details, updatedCompetitors: competitors.size },
    });
    // An API client that synchronizes courses must notice the manual change.
    await tx.event.update({
      where: { id: eventId },
      data: { courseDefinitionRevision: { increment: 1 } },
    });
    // The same file can be uploaded again to return to its courses.
    await tx.eventImportState.updateMany({
      where: { eventId, sourceType: 'IOF_XML', payloadType: 'CourseData' },
      data: { rawHash: '' },
    });
    return { id: audited.id, competitors };
  });
  await publishPunchChanges(eventId, competitors);
  publishClassesUpdated(eventId);
  return { id, updatedCompetitors: competitors.size };
}

// ─── Controls ───────────────────────────────────────────────────────────────

/** A code means one control: it may be neither a code nor an alternative code of another. */
async function reserveCodes(
  tx: Tx,
  eventId: string,
  codes: ReadonlyArray<string | null>,
  controlId?: number,
): Promise<void> {
  const others = await tx.control.findMany({
    where: { eventId },
    select: { id: true, code: true, alternativeCode: true },
  });
  for (const code of codes) {
    if (code === null) continue;
    const owner = others.find(
      (control) =>
        control.id !== controlId && (control.code === code || control.alternativeCode === code),
    );
    if (owner) {
      throw new ConflictError(
        `Code ${code} already belongs to control ${owner.code}.`,
        'CONTROL_CODE_TAKEN',
      );
    }
  }
}

async function findControl(tx: Tx, eventId: string, controlId: number) {
  const control = await tx.control.findFirst({
    where: { id: controlId, eventId, type: 'CONTROL' },
    select: { id: true, code: true, alternativeCode: true, radio: true },
  });
  if (!control) throw new NotFoundError('Control not found for this event.');
  return control;
}

export async function createControl(
  prisma: AppPrismaClient,
  auth: Auth,
  input: unknown,
): Promise<CourseEditResult> {
  const { eventId, ...data } = parse(controlCreateInputSchema, input);
  return edit(prisma, auth, eventId, async (tx) => {
    await reserveCodes(tx, eventId, [data.code, data.alternativeCode]);
    const { id } = await tx.control.create({
      data: { ...data, eventId, type: 'CONTROL', radioManual: true },
      select: { id: true },
    });
    const { code, alternativeCode, radio } = data;
    return {
      id,
      action: 'control.create',
      targetType: 'Control',
      details: { code, alternativeCode, radio },
    };
  });
}

export async function updateControl(
  prisma: AppPrismaClient,
  auth: Auth,
  input: unknown,
): Promise<CourseEditResult> {
  const { eventId, controlId, ...data } = parse(controlUpdateInputSchema, input);
  return edit(prisma, auth, eventId, async (tx) => {
    const before = await findControl(tx, eventId, controlId);
    await reserveCodes(tx, eventId, [data.code, data.alternativeCode], controlId);
    await tx.control.update({
      where: { id: controlId },
      data: { ...data, ...(data.radio === before.radio ? {} : { radioManual: true }) },
    });
    if (data.code !== before.code) {
      // Courses store the code of each control as well.
      await tx.courseControl.updateMany({
        where: { controlId, course: { eventId } },
        data: { controlCode: data.code },
      });
    }
    const { code, alternativeCode, radio } = data;
    return {
      id: controlId,
      action: 'control.update',
      targetType: 'Control',
      details: {
        before: {
          code: before.code,
          alternativeCode: before.alternativeCode,
          radio: before.radio,
        },
        after: { code, alternativeCode, radio },
      },
    };
  });
}

export async function deleteControl(
  prisma: AppPrismaClient,
  auth: Auth,
  eventId: string,
  controlId: number,
): Promise<CourseEditResult> {
  return edit(prisma, auth, eventId, async (tx) => {
    const control = await findControl(tx, eventId, controlId);
    const use = await tx.courseControl.findFirst({
      where: { controlId, course: { archivedAt: null } },
      select: { course: { select: { name: true } } },
    });
    if (use) {
      throw new ConflictError(
        `Control ${control.code} is used by course ${use.course.name}.`,
        'CONTROL_IN_USE',
      );
    }
    await tx.control.delete({ where: { id: controlId } });
    return {
      id: controlId,
      action: 'control.delete',
      targetType: 'Control',
      details: { code: control.code, alternativeCode: control.alternativeCode },
    };
  });
}

// ─── Courses ────────────────────────────────────────────────────────────────

async function reserveCourseName(tx: Tx, eventId: string, name: string, courseId?: number) {
  const other = await tx.course.findFirst({
    where: { eventId, name, ...(courseId === undefined ? {} : { id: { not: courseId } }) },
    select: { id: true },
  });
  if (other) {
    throw new ConflictError('The event already has a course with this name.', 'COURSE_NAME_TAKEN');
  }
}

/** Controls of a course in running order; unknown codes become new controls. */
async function resolveControls(tx: Tx, eventId: string, codes: readonly string[]) {
  const known = new Map(
    (
      await tx.control.findMany({
        where: { eventId },
        select: { id: true, code: true, type: true, alternativeCode: true },
      })
    ).map((control) => [control.code, control]),
  );
  const alternatives = new Map(
    [...known.values()].flatMap((control) =>
      control.alternativeCode ? [[control.alternativeCode, control.code] as const] : [],
    ),
  );
  const created = new Map<string, number>();
  const controls: Array<{ id: number; code: string }> = [];
  for (const code of codes) {
    const control = known.get(code);
    if (control) {
      if (control.type !== 'CONTROL') {
        throw new ConflictError(`Code ${code} is not a control.`, 'CONTROL_CODE_INVALID');
      }
      controls.push({ id: control.id, code });
      continue;
    }
    const original = alternatives.get(code);
    if (original !== undefined) {
      throw new ConflictError(
        `Code ${code} is the alternative code of control ${original}.`,
        'CONTROL_CODE_TAKEN',
      );
    }
    if (!CONTROL_CODE_PATTERN.test(code)) {
      throw new ConflictError(`Code ${code} is not a valid control code.`, 'CONTROL_CODE_INVALID');
    }
    let id = created.get(code);
    if (id === undefined) {
      ({ id } = await tx.control.create({
        data: { eventId, code, type: 'CONTROL' },
        select: { id: true },
      }));
      created.set(code, id);
    }
    controls.push({ id, code });
  }
  return controls;
}

async function writeSequence(tx: Tx, courseId: number, rows: readonly SequenceRow[]) {
  await tx.courseControl.deleteMany({ where: { courseId } });
  if (rows.length === 0) return;
  // Position 1 belongs to the start, also when the event has none.
  const first = rows[0]!.type === 'START' ? 1 : 2;
  await tx.courseControl.createMany({
    data: rows.map((row, index) => ({ ...row, courseId, sequence: first + index })),
  });
}

interface Metrics {
  length: number | null;
  climb: number | null;
  controlsCount: number;
}

/**
 * Assigns exactly the given classes. A newly chosen class leaves its previous
 * course; other classes with several course variants are left as they are.
 */
async function assignClasses(
  tx: Tx,
  eventId: string,
  courseId: number,
  classIds: readonly number[],
  metrics: Metrics,
): Promise<void> {
  const classes = await tx.class.findMany({
    where: { eventId },
    select: { id: true, courseId: true, courseVariants: { select: { courseId: true } } },
  });
  const wanted = new Set(classIds);
  if ([...wanted].some((id) => !classes.some((row) => row.id === id))) {
    throw new NotFoundError('Class not found for this event.');
  }
  for (const row of classes) {
    const variants = row.courseVariants.map((variant) => variant.courseId);
    const runs = row.courseId === courseId || variants.includes(courseId);
    if (wanted.has(row.id)) {
      const others = variants.filter((id) => id !== courseId);
      if (!runs) await tx.classCourseVariant.deleteMany({ where: { classId: row.id } });
      // Distances of a class with several variants do not come from one course.
      if (!runs || others.length === 0) {
        await tx.class.update({ where: { id: row.id }, data: { courseId, ...metrics } });
      }
    } else if (runs) {
      const left = variants.filter((id) => id !== courseId);
      await tx.classCourseVariant.deleteMany({ where: { classId: row.id, courseId } });
      await tx.class.update({
        where: { id: row.id },
        data: {
          courseId: left.length === 1 ? left[0]! : null,
          length: null,
          climb: null,
          controlsCount: null,
        },
      });
    }
  }
}

export async function createCourse(
  prisma: AppPrismaClient,
  auth: Auth,
  input: unknown,
): Promise<CourseEditResult> {
  const { eventId, name, length, climb, controlCodes, classIds } = parse(
    courseCreateInputSchema,
    input,
  );
  return edit(prisma, auth, eventId, async (tx) => {
    await reserveCourseName(tx, eventId, name);
    const controls = await resolveControls(tx, eventId, controlCodes);
    const metrics = { length, climb, controlsCount: controls.length };
    const { id } = await tx.course.create({
      data: { eventId, name, ...metrics },
      select: { id: true },
    });
    const terminals = await tx.control.findMany({
      where: { eventId, type: { in: ['START', 'FINISH'] } },
      select: { id: true, code: true, type: true },
    });
    await writeSequence(tx, id, rebuildSequence(newSequence(terminals), controls));
    await assignClasses(tx, eventId, id, classIds, metrics);
    return {
      id,
      action: 'course.create',
      targetType: 'Course',
      details: { name, controlCodes, classIds },
    };
  });
}

export async function updateCourse(
  prisma: AppPrismaClient,
  auth: Auth,
  input: unknown,
): Promise<CourseEditResult> {
  const { eventId, courseId, name, length, climb, controlCodes, classIds } = parse(
    courseUpdateInputSchema,
    input,
  );
  return edit(prisma, auth, eventId, async (tx) => {
    const course = await tx.course.findFirst({
      where: { id: courseId, eventId, archivedAt: null },
      select: {
        name: true,
        courseControls: { orderBy: { sequence: 'asc' }, select: sequenceSelect },
      },
    });
    if (!course) throw new NotFoundError('Course not found for this event.');
    await reserveCourseName(tx, eventId, name, courseId);
    const previousCodes = controlCodesOf(course.courseControls);
    const reordered =
      previousCodes.length !== controlCodes.length ||
      previousCodes.some((code, index) => code !== controlCodes[index]);
    if (reordered) {
      const controls = await resolveControls(tx, eventId, controlCodes);
      await writeSequence(tx, courseId, rebuildSequence(course.courseControls, controls));
    }
    const metrics = { length, climb, controlsCount: controlCodes.length };
    await tx.course.update({ where: { id: courseId }, data: { name, ...metrics } });
    await assignClasses(tx, eventId, courseId, classIds, metrics);
    return {
      id: courseId,
      action: 'course.update',
      targetType: 'Course',
      details: {
        name,
        ...(name === course.name ? {} : { previousName: course.name }),
        ...(reordered ? { previousCodes } : {}),
        controlCodes,
        classIds,
      },
    };
  });
}

export async function deleteCourse(
  prisma: AppPrismaClient,
  auth: Auth,
  eventId: string,
  courseId: number,
): Promise<CourseEditResult> {
  return edit(prisma, auth, eventId, async (tx) => {
    const course = await tx.course.findFirst({
      where: { id: courseId, eventId, archivedAt: null },
      select: {
        name: true,
        classes: { take: 1, select: { name: true } },
        classVariants: { take: 1, select: { category: { select: { name: true } } } },
      },
    });
    if (!course) throw new NotFoundError('Course not found for this event.');
    const className = course.classes[0]?.name ?? course.classVariants[0]?.category.name;
    if (className !== undefined) {
      throw new ConflictError(
        `Course ${course.name} is assigned to class ${className}.`,
        'COURSE_IN_USE',
      );
    }
    await tx.course.delete({ where: { id: courseId } });
    return {
      id: courseId,
      action: 'course.delete',
      targetType: 'Course',
      details: { name: course.name },
    };
  });
}
