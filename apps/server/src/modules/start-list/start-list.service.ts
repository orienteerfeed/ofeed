import { randomBytes } from 'node:crypto';

import {
  generateStartList as drawStartList,
  isBlocking,
  listRulesets,
  transition,
  validateStartList,
  type EventPermission,
  type RuleViolation,
  type StartDrawMethod,
  type StartListRevisionStatus,
  type StartListBlock,
} from '@repo/event-core';
import {
  generateStartListInputSchema,
  publishStartListRevisionInputSchema,
  startListRevisionKeySchema,
  updateStartListRevisionInputSchema,
} from '@repo/shared';
import type { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import logger from '../../utils/logger.js';
import { publishUpdatedClasses } from '../competitor/competitor-change.service.js';
import { requireEventPermission, type EventAccess } from '../organizer/access.service.js';
import { writeAudit } from '../organizer/audit.js';
import { eventPunchTransaction, lockPunchEvent } from '../punch/punch-write.js';
import {
  applyChanges,
  assertDrawable,
  BEFORE_START_STATUSES,
  buildContext,
  contentHashOf,
  drawnCompetitors,
  FIRST_CONTROLS,
  firstControlOf,
  inputHashOf,
  findStartListBlock,
  loadDrawData,
  NOT_DRAWN_STATUSES,
  parseRevisionContent,
  resolveDrawRules,
  startNameOf,
  statusOf,
  storedDrawRules,
  toConfig,
  toStoredGeneration,
  type Db,
  type DrawCompetitor,
  type DrawData,
  type StartListConfig,
  type StoredRevisionContent,
} from './start-list.model.js';

const MAX_LISTED_REVISIONS = 100;
const EDITABLE: ReadonlySet<StartListRevisionStatus> = new Set<StartListRevisionStatus>([
  'DRAFT',
  'VALIDATED',
]);
/** Any of these lets staff see revisions that were never published. */
const DRAFT_PERMISSIONS: readonly EventPermission[] = [
  'startlist.generate',
  'startlist.modify',
  'startlist.publish',
  'startlist.lock',
];

// ─── Output ─────────────────────────────────────────────────────────────────

export interface StartListViolation {
  code: string;
  strength: RuleViolation['strength'];
  blocking: boolean;
  ruleKey: string | null;
  message: string;
  suggestion: string | null;
  classIds: number[];
  competitorIds: number[];
  corridorIds: string[];
}

export interface StartListRevisionSummary {
  id: string;
  eventId: string;
  revision: number;
  status: StartListRevisionStatus;
  seed: string;
  rulesetId: string;
  rulesetVersion: string;
  competitionLevel: string | null;
  compliant: boolean;
  assignmentCount: number;
  vacancyCount: number;
  blockingCount: number;
  warningCount: number;
  createdAt: Date;
  publishedAt: Date | null;
  lockedAt: Date | null;
  supersededAt: Date | null;
}

export interface StartListStart {
  competitorId: number;
  classId: number;
  corridorId: string;
  startTime: Date;
  bibNumber: number | null;
  pinned: boolean;
  /** Null when the competitor is no longer entered. */
  firstname: string | null;
  lastname: string | null;
  organisation: string | null;
  /** Club of the competitor, to see clubmates starting one after another. */
  organisationId: number | null;
}

export interface StartListClassConfig {
  classId: number;
  /** Null when the class was deleted. */
  className: string | null;
  corridorId: string;
  intervalSeconds: number;
  drawMethod: StartDrawMethod;
  firstStart: Date | null;
  windowFrom: Date | null;
  windowTo: Date | null;
  vacantSlotsBefore: number;
  vacantSlotsAfter: number;
  /**
   * Where the class runs first: a control code, or the course when its
   * controls are unknown. Null when unknown or when course variants differ.
   * Taken from the course as it is now.
   */
  firstControl: string | null;
}

export interface StartListRevisionDetail extends StartListRevisionSummary {
  contentHash: string;
  /** Entries, classes or courses changed since the last validation. */
  inputChanged: boolean;
  zeroTime: Date;
  /** Physical starts; empty when the event has one start. */
  startDefinitions: { id: string; name: string; firstStart: Date | null }[];
  corridors: {
    id: string;
    name: string;
    startLocationId: string | null;
    maxPerStart: number | null;
  }[];
  /** Classes that were not drawn on purpose. */
  skippedClassIds: number[];
  classes: StartListClassConfig[];
  classOrder: number[];
  firstBibNumber: number | null;
  blockedRanges: { corridorId: string; from: Date; to: Date; reason: string | null }[];
  starts: StartListStart[];
  vacancies: { classId: number; corridorId: string; startTime: Date }[];
  /** Competitors of the drawn classes without a start; only for drafts. */
  unassigned: {
    competitorId: number;
    classId: number;
    firstname: string;
    lastname: string;
    organisation: string | null;
  }[];
  violations: StartListViolation[];
}

export interface StartListSetup {
  eventId: string;
  zeroTime: Date;
  canPublish: boolean;
  /** Why OFeed must not draw; null when it may. */
  blockedBy: StartListBlock | null;
  /** Set when the event itself decides the ruleset or level. */
  rulesetId: string | null;
  competitionLevel: string | null;
  rulesets: {
    id: string;
    version: string;
    nameCs: string;
    nameEn: string;
    support: string;
    drawMethods: StartDrawMethod[];
    defaultDrawMethod: StartDrawMethod;
  }[];
  classes: {
    classId: number;
    className: string;
    courseId: number | null;
    courseName: string | null;
    competitorCount: number;
    /** Start of the class (class setting); blank for the unnamed start. */
    startName: string;
    windowFrom: Date | null;
    windowTo: Date | null;
  }[];
}

type RevisionRow = Prisma.StartListRevisionGetPayload<object>;

const ids = (values: readonly string[] | undefined) => (values ?? []).map(Number);

function toViolation(violation: RuleViolation): StartListViolation {
  return {
    code: violation.code,
    strength: violation.strength,
    blocking: isBlocking(violation),
    ruleKey: violation.ruleKey ?? null,
    message: violation.message,
    suggestion: violation.suggestion ?? null,
    classIds: ids(violation.subjects?.classIds),
    competitorIds: ids(violation.subjects?.competitorIds),
    corridorIds: [...(violation.subjects?.corridorIds ?? [])],
  };
}

function toSummary(row: RevisionRow, content: StoredRevisionContent): StartListRevisionSummary {
  const blocking = content.validation.violations.filter(isBlocking).length;
  return {
    id: row.id,
    eventId: row.eventId,
    revision: row.revision,
    status: row.status,
    seed: row.seed,
    rulesetId: row.rulesetId,
    rulesetVersion: row.rulesetVersion,
    competitionLevel: row.competitionLevel,
    compliant: row.compliant,
    assignmentCount: content.assignments.length,
    vacancyCount: content.vacancies.length,
    blockingCount: blocking,
    warningCount: content.validation.violations.length - blocking,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
    lockedAt: row.lockedAt,
    supersededAt: row.supersededAt,
  };
}

async function toDetail(db: Db, row: RevisionRow): Promise<StartListRevisionDetail> {
  const content = parseRevisionContent(row);
  const { config } = content.generation;
  const classIds = config.classes.map((item) => Number(item.classId));
  const assignedIds = new Set(content.assignments.map((item) => Number(item.competitorId)));
  const [people, classes, entered] = await Promise.all([
    db.competitor.findMany({
      where: {
        id: { in: [...assignedIds] },
        class: { eventId: row.eventId },
      },
      select: {
        id: true,
        firstname: true,
        lastname: true,
        organisationId: true,
        organisation: { select: { name: true } },
      },
    }),
    db.class.findMany({
      where: {
        eventId: row.eventId,
        id: { in: classIds },
      },
      select: {
        id: true,
        name: true,
        course: { select: { id: true, courseControls: FIRST_CONTROLS } },
        courseVariants: {
          select: { course: { select: { id: true, courseControls: FIRST_CONTROLS } } },
        },
      },
    }),
    EDITABLE.has(row.status)
      ? db.competitor.findMany({
          where: {
            classId: { in: classIds },
            class: { eventId: row.eventId },
            status: { notIn: [...NOT_DRAWN_STATUSES] },
          },
          orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            classId: true,
            firstname: true,
            lastname: true,
            organisation: { select: { name: true } },
          },
        })
      : [],
  ]);
  const personById = new Map(people.map((person) => [person.id, person]));
  const classNames = new Map(classes.map((item) => [item.id, item.name]));
  const firstControls = new Map(classes.map((item) => [item.id, firstControlOf(item)]));
  const pinned = new Set(config.pinnedStarts.map((pin) => pin.competitorId));
  const at = (offset: number | null) =>
    offset === null ? null : new Date(config.zeroTimeMs + offset);
  return {
    ...toSummary(row, content),
    contentHash: contentHashOf(content),
    inputChanged: EDITABLE.has(row.status) ? await inputChanged(db, row, config) : false,
    zeroTime: new Date(config.zeroTimeMs),
    startDefinitions: config.starts.map((start) => ({
      id: start.id,
      name: start.name,
      firstStart: at(start.firstStartOffsetMs),
    })),
    corridors: config.corridors.map((corridor) => ({
      id: corridor.id,
      name: corridor.name,
      startLocationId: corridor.startLocationId,
      maxPerStart: corridor.maxPerStart,
    })),
    skippedClassIds: config.skippedClassIds.map(Number),
    classes: config.classes.map((item) => ({
      classId: Number(item.classId),
      className: classNames.get(Number(item.classId)) ?? null,
      corridorId: item.corridorId,
      intervalSeconds: item.intervalMs / 1000,
      drawMethod: item.drawMethod,
      firstStart: at(item.firstStartOffsetMs),
      windowFrom: at(item.windowFromOffsetMs),
      windowTo: at(item.windowToOffsetMs),
      vacantSlotsBefore: item.vacantSlotsBefore,
      vacantSlotsAfter: item.vacantSlotsAfter,
      firstControl: firstControls.get(Number(item.classId)) ?? null,
    })),
    classOrder: config.classOrder.map(Number),
    firstBibNumber: config.firstBibNumber,
    blockedRanges: config.blockedRanges.map((range) => ({
      corridorId: range.corridorId,
      from: new Date(range.fromMs),
      to: new Date(range.toMs),
      reason: range.reason ?? null,
    })),
    starts: content.assignments.map((item) => {
      const person = personById.get(Number(item.competitorId));
      return {
        competitorId: Number(item.competitorId),
        classId: Number(item.classId),
        corridorId: item.corridorId,
        startTime: new Date(item.startTimeMs),
        bibNumber: item.bibNumber ?? null,
        pinned: pinned.has(item.competitorId),
        firstname: person?.firstname ?? null,
        lastname: person?.lastname ?? null,
        organisation: person?.organisation?.name ?? null,
        organisationId: person?.organisationId ?? null,
      };
    }),
    vacancies: content.vacancies.map((item) => ({
      classId: Number(item.classId),
      corridorId: item.corridorId,
      startTime: new Date(item.startTimeMs),
    })),
    unassigned: entered
      .filter((person) => !assignedIds.has(person.id))
      .map((person) => ({
        competitorId: person.id,
        classId: person.classId,
        firstname: person.firstname,
        lastname: person.lastname,
        organisation: person.organisation?.name ?? null,
      })),
    violations: content.validation.violations.map(toViolation),
  };
}

async function inputChanged(db: Db, row: RevisionRow, config: StartListConfig): Promise<boolean> {
  try {
    const context = buildContext(config, await loadDrawData(db, row.eventId), storedDrawRules(row));
    return inputHashOf(context) !== row.inputHash;
  } catch (error) {
    // The event became undrawable (e.g. a relay); the draft stays readable.
    if (error instanceof ValidationError) return true;
    throw error;
  }
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const detail = result.error.issues
    .map((issue) => `${issue.path.map(String).join('.') || 'input'}: ${issue.message}`)
    .join('; ');
  throw new ValidationError(`Invalid start list input: ${detail}`);
}

const json = (value: unknown) => value as Prisma.InputJsonValue;

/** OFeed must not overwrite a start list made by another application. */
async function assertOwnStartList(db: Db, data: DrawData): Promise<void> {
  const block = await findStartListBlock(db, data);
  if (block === null) return;
  if (block === 'NO_DATA_SOURCE') {
    throw new ConflictError(
      'OFeed draws start lists only for events with the data source OFeed or ORIS. ' +
        'Set the event data source in the event settings.',
      'DATA_SOURCE_MISMATCH',
    );
  }
  throw new ConflictError(
    'The start list was made by another application, so it cannot be drawn in OFeed.',
    'START_LIST_EXTERNAL',
  );
}

async function findRevision(db: Db, eventId: string, revision: number): Promise<RevisionRow> {
  const row = await db.startListRevision.findUnique({
    where: { eventId_revision: { eventId, revision } },
  });
  if (!row) throw new NotFoundError('Start list revision not found');
  return row;
}

function assertEditable(row: RevisionRow): void {
  if (EDITABLE.has(row.status)) return;
  throw new ConflictError(
    `Revision ${row.revision} is ${row.status}; create a new revision to change it.`,
    'START_LIST_IMMUTABLE',
  );
}

function assertSameContent(row: RevisionRow, content: StoredRevisionContent, hash: string): void {
  if (contentHashOf(content) === hash) return;
  throw new ConflictError(
    `Revision ${row.revision} was changed in the meantime; reload it and try again.`,
    'START_LIST_CHANGED',
  );
}

const seesDrafts = (access: EventAccess) =>
  DRAFT_PERMISSIONS.some((permission) => access.permissions.has(permission));

// ─── Queries ────────────────────────────────────────────────────────────────

/** What the organizer needs to configure a draw. */
export async function getStartListSetup(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<StartListSetup> {
  await requireEventPermission(db, auth, eventId, 'startlist.generate');
  const data = await loadDrawData(db, eventId);
  const { event } = data;
  const blockedBy = await findStartListBlock(db, data);
  return {
    eventId,
    zeroTime: event.date,
    canPublish: blockedBy === null,
    blockedBy,
    rulesetId: event.rulesetId && event.rulesetVersion ? event.rulesetId : null,
    competitionLevel: event.competitionLevel,
    rulesets: listRulesets().map((ruleset) => ({
      id: ruleset.id,
      version: ruleset.version,
      nameCs: ruleset.name.cs,
      nameEn: ruleset.name.en,
      support: ruleset.support,
      drawMethods: [...ruleset.startList.allowedDrawMethods],
      defaultDrawMethod: ruleset.startList.defaultDrawMethod,
    })),
    classes: data.classes.map((item) => ({
      classId: item.id,
      className: item.name,
      courseId: item.courseId,
      courseName: item.course?.name ?? null,
      competitorCount: drawnCompetitors(item).length,
      startName: startNameOf(item),
      windowFrom: item.startWindowFrom,
      windowTo: item.startWindowTo,
    })),
  };
}

/** Revisions of the event, newest first. */
export async function listStartListRevisions(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<StartListRevisionSummary[]> {
  const access = await requireEventPermission(db, auth, eventId, 'startlist.read');
  const rows = await db.startListRevision.findMany({
    where: { eventId, ...(seesDrafts(access) ? {} : { publishedAt: { not: null } }) },
    orderBy: { revision: 'desc' },
    take: MAX_LISTED_REVISIONS,
  });
  return rows.map((row) => toSummary(row, parseRevisionContent(row)));
}

export async function getStartListRevision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<StartListRevisionDetail> {
  const { eventId, revision } = parse(startListRevisionKeySchema, input);
  const access = await requireEventPermission(db, auth, eventId, 'startlist.read');
  const row = await findRevision(db, eventId, revision);
  if (row.publishedAt === null && !seesDrafts(access)) {
    throw new NotFoundError('Start list revision not found');
  }
  return toDetail(db, row);
}

// ─── Drafts ─────────────────────────────────────────────────────────────────

/** Draws a new revision. Findings are stored with it, never thrown. */
export async function generateStartListRevision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<StartListRevisionDetail> {
  const data = parse(generateStartListInputSchema, input);
  const { eventId } = data;
  const access = await requireEventPermission(db, auth, eventId, 'startlist.generate');
  return db.$transaction(
    async (tx) => {
      await lockPunchEvent(tx, eventId);
      const entries = await loadDrawData(tx, eventId);
      await assertOwnStartList(tx, entries);
      assertDrawable(entries);
      const rules = resolveDrawRules(entries.event, data);
      const config = toConfig(data, entries);
      const now = new Date();
      const inputRevision = Math.max(
        0,
        ...entries.classes.map((item) =>
          item.competitors.reduce((max, c) => Math.max(max, c.updatedAt.getTime()), 0),
        ),
      );
      const generation = drawStartList({
        ...buildContext(config, entries, rules),
        seed: data.seed ?? randomBytes(8).toString('hex'),
        inputRevision,
        generatedBy: String(access.userId),
        generatedAtMs: now.getTime(),
        classOrder: config.classOrder,
        firstBibNumber: config.firstBibNumber,
      });
      const newest = await tx.startListRevision.aggregate({
        where: { eventId },
        _max: { revision: true },
      });
      const row = await tx.startListRevision.create({
        data: {
          eventId,
          revision: (newest._max.revision ?? 0) + 1,
          status: statusOf(generation.validation),
          rulesetId: generation.rulesetId,
          rulesetVersion: generation.rulesetVersion,
          competitionLevel: generation.competitionLevel,
          seed: generation.seed,
          generation: json(toStoredGeneration(config, generation)),
          inputHash: generation.inputHash,
          assignments: json(generation.assignments),
          vacancies: json(generation.vacancies),
          validation: json(generation.validation),
          compliant: generation.validation.compliant,
          generatedById: access.userId,
          createdAt: now,
        },
      });
      await audit(tx, access, row, 'startlist.generate', {
        competitors: generation.assignments.length,
        blocking: generation.validation.violations.filter(isBlocking).length,
      });
      return toDetail(tx, row);
    },
    { timeout: 30_000 },
  );
}

/** Validates content against the current entries and stores it as a draft. */
async function storeDraft(
  tx: Prisma.TransactionClient,
  row: RevisionRow,
  content: StoredRevisionContent,
  entries: DrawData,
): Promise<RevisionRow> {
  const context = buildContext(content.generation.config, entries, storedDrawRules(row));
  const validation = validateStartList(context, content);
  return tx.startListRevision.update({
    where: { id: row.id },
    data: {
      status: statusOf(validation),
      generation: json(content.generation),
      inputHash: inputHashOf(context),
      assignments: json(content.assignments),
      vacancies: json(content.vacancies),
      validation: json(validation),
      compliant: validation.compliant,
    },
  });
}

/** Manual moves, swaps, additions and removals in an unpublished revision. */
export async function updateStartListRevision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<StartListRevisionDetail> {
  const data = parse(updateStartListRevisionInputSchema, input);
  const access = await requireEventPermission(db, auth, data.eventId, 'startlist.modify');
  return db.$transaction(
    async (tx) => {
      await lockPunchEvent(tx, data.eventId);
      const row = await findRevision(tx, data.eventId, data.revision);
      assertEditable(row);
      const content = parseRevisionContent(row);
      assertSameContent(row, content, data.contentHash);
      const entries = await loadDrawData(tx, data.eventId);
      const { config, assignments, vacancies } = applyChanges(content, data.changes, entries);
      const updated = await storeDraft(
        tx,
        row,
        { ...content, generation: { ...content.generation, config }, assignments, vacancies },
        entries,
      );
      await audit(tx, access, updated, 'startlist.modify', { changes: data.changes.length });
      return toDetail(tx, updated);
    },
    { timeout: 30_000 },
  );
}

/** Validates an unpublished revision again after the entries changed. */
export async function revalidateStartListRevision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<StartListRevisionDetail> {
  const { eventId, revision } = parse(startListRevisionKeySchema, input);
  await requireEventPermission(db, auth, eventId, 'startlist.modify');
  return db.$transaction(
    async (tx) => {
      await lockPunchEvent(tx, eventId);
      const row = await findRevision(tx, eventId, revision);
      assertEditable(row);
      const entries = await loadDrawData(tx, eventId);
      return toDetail(tx, await storeDraft(tx, row, parseRevisionContent(row), entries));
    },
    { timeout: 30_000 },
  );
}

// ─── Publication ────────────────────────────────────────────────────────────

interface StartWrite {
  competitor: DrawCompetitor;
  startTime: Date | null;
  /** Undefined keeps the current bib. */
  bibNumber: number | undefined;
}

/** Differences between the revision and the competitors as they are now. */
function plannedWrites(content: StoredRevisionContent, entries: DrawData): StartWrite[] {
  const configured = new Set(content.generation.config.classes.map((item) => item.classId));
  const starts = new Map(content.assignments.map((item) => [item.competitorId, item]));
  const writes: StartWrite[] = [];
  for (const item of entries.classes) {
    if (!configured.has(String(item.id))) continue;
    for (const competitor of item.competitors) {
      const start = starts.get(String(competitor.id));
      const startTime = start ? new Date(start.startTimeMs) : null;
      const bibNumber = start?.bibNumber;
      const timeChanges =
        (competitor.startTime?.getTime() ?? null) !== (start?.startTimeMs ?? null);
      const bibChanges = bibNumber !== undefined && bibNumber !== competitor.bibNumber;
      if (timeChanges || bibChanges) writes.push({ competitor, startTime, bibNumber });
    }
  }
  return writes;
}

async function assertNotStarted(
  tx: Prisma.TransactionClient,
  writes: readonly StartWrite[],
  drawn: ReadonlySet<number>,
): Promise<void> {
  const moving = writes.filter(
    (write) =>
      drawn.has(write.competitor.id) &&
      (write.competitor.startTime?.getTime() ?? null) !== (write.startTime?.getTime() ?? null),
  );
  if (moving.length === 0) return;
  const punched = await tx.punch.findMany({
    where: { competitorId: { in: moving.map((write) => write.competitor.id) }, superseded: false },
    distinct: ['competitorId'],
    select: { competitorId: true },
  });
  const started = new Set(punched.map((punch) => punch.competitorId));
  for (const { competitor } of moving) {
    if (
      competitor.finishTime !== null ||
      competitor.time !== null ||
      !BEFORE_START_STATUSES.has(competitor.status)
    ) {
      started.add(competitor.id);
    }
  }
  if (started.size > 0) {
    throw new ConflictError(
      `${started.size} competitor(s) whose start time would change have already started. ` +
        'Keep their start times in the revision.',
      'START_LIST_EVENT_STARTED',
    );
  }
}

async function assertNoReservations(
  tx: Prisma.TransactionClient,
  classIds: number[],
): Promise<void> {
  const reserved = await tx.entryItem.count({
    where: {
      classId: { in: classIds },
      startTime: { not: null },
      competitorId: null,
      entry: { status: { in: ['RECEIVED', 'APPROVED'] } },
    },
  });
  if (reserved > 0) {
    throw new ConflictError(
      `${reserved} entry order item(s) hold a start time in the drawn classes. ` +
        'Process or cancel the orders before publishing.',
      'START_LIST_RESERVATIONS',
    );
  }
}

async function assertBibsFree(
  tx: Prisma.TransactionClient,
  eventId: string,
  content: StoredRevisionContent,
): Promise<void> {
  const owners = new Map<number, number>();
  for (const { bibNumber, competitorId } of content.assignments) {
    if (bibNumber === undefined) continue;
    if (owners.has(bibNumber)) {
      throw new ConflictError(
        `Bib number ${bibNumber} is assigned twice in the revision.`,
        'START_LIST_BIB_CONFLICT',
      );
    }
    owners.set(bibNumber, Number(competitorId));
  }
  if (owners.size === 0) return;
  // Bibs of competitors who get a new one in this revision become free.
  const outside = await tx.competitor.findFirst({
    where: {
      class: { eventId },
      bibNumber: { in: [...owners.keys()] },
      id: { notIn: [...owners.values()] },
    },
    select: { bibNumber: true },
  });
  if (outside) {
    throw new ConflictError(
      `Bib number ${outside.bibNumber} belongs to a competitor outside the revision.`,
      'START_LIST_BIB_CONFLICT',
    );
  }
}

async function writeStarts(
  tx: Prisma.TransactionClient,
  eventId: string,
  actorId: number,
  writes: readonly StartWrite[],
): Promise<void> {
  const protocol: Prisma.ProtocolCreateManyInput[] = [];
  for (const { competitor, startTime, bibNumber } of writes) {
    await tx.competitor.update({
      where: { id: competitor.id },
      data: { startTime, ...(bibNumber === undefined ? {} : { bibNumber }) },
    });
    const base = {
      eventId,
      competitorId: competitor.id,
      origin: 'OFFICE',
      authorId: actorId,
    } as const;
    if ((competitor.startTime?.getTime() ?? null) !== (startTime?.getTime() ?? null)) {
      protocol.push({
        ...base,
        type: 'start_time_change',
        previousValue: competitor.startTime?.toISOString() ?? null,
        newValue: startTime?.toISOString() ?? '',
      });
    }
    if (bibNumber !== undefined && bibNumber !== competitor.bibNumber) {
      protocol.push({
        ...base,
        type: 'bibNumber_change',
        previousValue: competitor.bibNumber?.toString() ?? null,
        newValue: String(bibNumber),
      });
    }
  }
  if (protocol.length > 0) await tx.protocol.createMany({ data: protocol });
}

/**
 * Makes a revision the official start list: validates it against the current
 * entries and projects it into start times and vacant slots (ADR 0025).
 */
export async function publishStartListRevision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<StartListRevisionDetail> {
  const data = parse(publishStartListRevisionInputSchema, input);
  const { eventId } = data;
  const access = await requireEventPermission(db, auth, eventId, 'startlist.publish');
  const result = await eventPunchTransaction(db, eventId, async (tx) => {
    const row = await findRevision(tx, eventId, data.revision);
    assertEditable(row);
    const content = parseRevisionContent(row);
    assertSameContent(row, content, data.contentHash);
    const entries = await loadDrawData(tx, eventId);
    await assertOwnStartList(tx, entries);
    await assertReplaceable(tx, access, row, data.replaceLocked);

    const context = buildContext(content.generation.config, entries, storedDrawRules(row));
    const validation = validateStartList(context, content);
    const validated = transition(
      { revision: row.revision, status: 'DRAFT', supersededByRevision: null },
      'VALIDATED',
      { validation },
    );
    const published =
      'revision' in validated
        ? transition(validated.revision, 'PUBLISHED', { validation })
        : validated;
    if ('error' in published) {
      throw new ConflictError(
        `${published.error.message} Check the revision again to see the findings.`,
        'START_LIST_BLOCKED',
      );
    }

    const classIds = content.generation.config.classes.map((item) => Number(item.classId));
    const writes = plannedWrites(content, entries);
    const drawn = new Set(
      entries.classes.flatMap((item) => drawnCompetitors(item).map((competitor) => competitor.id)),
    );
    await assertNotStarted(tx, writes, drawn);
    await assertNoReservations(tx, classIds);
    await assertBibsFree(tx, eventId, content);

    await writeStarts(tx, eventId, access.userId, writes);
    await tx.startSlotVacancy.deleteMany({ where: { classId: { in: classIds } } });
    await tx.startSlotVacancy.createMany({
      data: content.vacancies.map((slot) => ({
        classId: Number(slot.classId),
        startTime: new Date(slot.startTimeMs),
      })),
    });

    const now = new Date();
    await tx.startListRevision.updateMany({
      where: { eventId, revision: { lt: row.revision }, status: { not: 'SUPERSEDED' } },
      data: { status: 'SUPERSEDED', supersededAt: now },
    });
    const updated = await tx.startListRevision.update({
      where: { id: row.id },
      data: {
        status: 'PUBLISHED',
        publishedAt: now,
        publishedById: access.userId,
        inputHash: inputHashOf(context),
        validation: json(validation),
        compliant: validation.compliant,
      },
    });
    await audit(tx, access, updated, 'startlist.publish', {
      changedCompetitors: writes.length,
      vacancies: content.vacancies.length,
      replacedLocked: data.replaceLocked,
    });
    return { detail: await toDetail(tx, updated), classIds };
  });
  await publishUpdatedClasses(result.classIds, (classId, error) =>
    logger.error('Start list subscription publication failed', {
      eventId,
      classId,
      error: error instanceof Error ? error.message : String(error),
    }),
  );
  return result.detail;
}

/** Only a newer revision replaces the published one; a lock needs consent. */
async function assertReplaceable(
  tx: Prisma.TransactionClient,
  access: EventAccess,
  row: RevisionRow,
  replaceLocked: boolean,
): Promise<void> {
  const current = await tx.startListRevision.findFirst({
    where: { eventId: row.eventId, status: { in: ['PUBLISHED', 'LOCKED'] } },
    orderBy: { revision: 'desc' },
    select: { revision: true, status: true },
  });
  if (!current) return;
  if (current.revision > row.revision) {
    throw new ConflictError(
      `Revision ${current.revision} is already published; draw a new revision to replace it.`,
      'START_LIST_OUTDATED',
    );
  }
  if (current.status !== 'LOCKED') return;
  if (!replaceLocked) {
    throw new ConflictError(
      `The start list is locked (revision ${current.revision}); confirm replacing it.`,
      'START_LIST_LOCKED',
    );
  }
  if (!access.permissions.has('startlist.lock')) {
    throw new AuthzError('Replacing a locked start list needs the permission to lock it', 403);
  }
}

/** Freezes the published start times against office edits. */
export async function lockStartListRevision(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<StartListRevisionDetail> {
  const { eventId, revision } = parse(startListRevisionKeySchema, input);
  const access = await requireEventPermission(db, auth, eventId, 'startlist.lock');
  return db.$transaction(async (tx) => {
    await lockPunchEvent(tx, eventId);
    const row = await findRevision(tx, eventId, revision);
    if (row.status === 'LOCKED') return toDetail(tx, row);
    const locked = transition(
      { revision: row.revision, status: row.status, supersededByRevision: null },
      'LOCKED',
    );
    if ('error' in locked) {
      throw new ConflictError(locked.error.message, 'START_LIST_NOT_PUBLISHED');
    }
    const updated = await tx.startListRevision.update({
      where: { id: row.id },
      data: { status: 'LOCKED', lockedAt: new Date(), lockedById: access.userId },
    });
    await audit(tx, access, updated, 'startlist.lock', {});
    return toDetail(tx, updated);
  });
}

async function audit(
  tx: Prisma.TransactionClient,
  access: EventAccess,
  row: RevisionRow,
  action: string,
  details: Record<string, number | boolean>,
): Promise<void> {
  await writeAudit(tx, {
    actorId: access.userId,
    eventId: row.eventId,
    organizationId: access.organizationId,
    action,
    targetType: 'startListRevision',
    targetId: row.id,
    details: { revision: row.revision, ...details },
  });
}
