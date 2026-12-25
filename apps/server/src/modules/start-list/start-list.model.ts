import {
  compareCodeUnits,
  getRuleset,
  isBlocking,
  RECREATIONAL_2026,
  stableHash,
  startListInputDataset,
  UnknownRulesetError,
  latestRuleset,
  type CompetitionLevel,
  type Discipline,
  type Ruleset,
  type StartAssignment,
  type StartDrawMethod,
  type StartListContext,
  type StartListGeneration,
  type StartListValidation,
  type VacantStartSlot,
  type StartListEvidence,
  type StartListBlock,
  startListBlock,
} from '@repo/event-core';
import {
  resolveEffectiveStartMode,
  startCompetitionLevelSchema,
  startDrawMethodSchema,
  type GenerateStartListData,
} from '@repo/shared';
import { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { EventDiscipline, ResultStatus } from '../../generated/prisma/enums.js';
import { requiresStartSlot } from '../class/class.capacity.js';

export type Db = AppPrismaClient | Prisma.TransactionClient;

/** Entered but not starting: never drawn, and their old start time is cleared. */
export const NOT_DRAWN_STATUSES: ReadonlySet<ResultStatus> = new Set<ResultStatus>([
  'Cancelled',
  'DidNotEnter',
  'Moved',
  'MovedUp',
]);

/** Statuses of a competitor who has not started yet. */
export const BEFORE_START_STATUSES: ReadonlySet<ResultStatus> = new Set<ResultStatus>([
  'Inactive',
  'Active',
  'DidNotStart',
  'NotCompeting',
]);

const DISCIPLINES: Readonly<Record<EventDiscipline, Discipline | null>> = {
  SPRINT: 'SPRINT',
  MIDDLE: 'MIDDLE',
  LONG: 'LONG',
  // No separate interval table; the long distance one is the stricter choice.
  ULTRALONG: 'LONG',
  NIGHT: 'NIGHT',
  OTHER: 'OTHER',
  KNOCKOUT_SPRINT: null,
  RELAY: null,
  SPRINT_RELAY: null,
  TEAMS: null,
};

// ─── Stored JSON ────────────────────────────────────────────────────────────

const assignmentSchema = z.object({
  competitorId: z.string(),
  classId: z.string(),
  corridorId: z.string(),
  startTimeMs: z.number().int(),
  bibNumber: z.number().int().optional(),
});
const vacancySchema = z.object({
  classId: z.string(),
  corridorId: z.string(),
  startTimeMs: z.number().int(),
});
const violationSchema = z.object({
  code: z.string(),
  strength: z.enum(['MANDATORY', 'COMPETITION', 'RECOMMENDATION', 'PREFERENCE']),
  ruleKey: z.string().optional(),
  message: z.string(),
  subjects: z.record(z.string(), z.array(z.string())).optional(),
  suggestion: z.string().optional(),
});
const validationSchema = z.object({
  violations: z.array(violationSchema),
  compliant: z.boolean(),
});

/** Organizer's configuration of a draw. Courses are read from the classes. */
const configSchema = z.object({
  zeroTimeMs: z.number().int(),
  /** Physical starts; empty: one start. Absent in revisions drawn before several starts. */
  starts: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        firstStartOffsetMs: z.number().int().nullable(),
      }),
    )
    .default([]),
  corridors: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      startLocationId: z.string().nullable(),
      maxPerStart: z.number().int().nullable().default(null),
    }),
  ),
  /** Classes that are not drawn; competitors of these classes are left alone. */
  skippedClassIds: z.array(z.string()).default([]),
  classes: z.array(
    z.object({
      classId: z.string(),
      corridorId: z.string(),
      intervalMs: z.number().int(),
      drawMethod: startDrawMethodSchema,
      firstStartOffsetMs: z.number().int().nullable(),
      windowFromOffsetMs: z.number().int().nullable(),
      windowToOffsetMs: z.number().int().nullable(),
      vacantSlotsBefore: z.number().int(),
      vacantSlotsAfter: z.number().int(),
    }),
  ),
  classOrder: z.array(z.string()),
  firstBibNumber: z.number().int().nullable(),
  pinnedStarts: z.array(z.object({ competitorId: z.string(), startTimeMs: z.number().int() })),
  blockedRanges: z.array(
    z.object({
      corridorId: z.string(),
      fromMs: z.number().int(),
      toMs: z.number().int(),
      reason: z.string().optional(),
    }),
  ),
});
/** Written out: `z.infer` makes nullable fields optional without strict mode. */
export interface StartListConfig {
  zeroTimeMs: number;
  starts: { id: string; name: string; firstStartOffsetMs: number | null }[];
  corridors: {
    id: string;
    name: string;
    startLocationId: string | null;
    maxPerStart: number | null;
  }[];
  skippedClassIds: string[];
  classes: {
    classId: string;
    corridorId: string;
    intervalMs: number;
    drawMethod: StartDrawMethod;
    firstStartOffsetMs: number | null;
    windowFromOffsetMs: number | null;
    windowToOffsetMs: number | null;
    vacantSlotsBefore: number;
    vacantSlotsAfter: number;
  }[];
  classOrder: string[];
  firstBibNumber: number | null;
  pinnedStarts: { competitorId: string; startTimeMs: number }[];
  blockedRanges: { corridorId: string; fromMs: number; toMs: number; reason?: string }[];
}

const storedGenerationSchema = z.object({
  config: configSchema,
  /** Reproducibility record of the draw; edits never change it. */
  draw: z.object({
    inputHash: z.string(),
    inputRevision: z.number(),
    parameters: z.record(z.string(), z.unknown()),
    classDraws: z.array(
      z.object({
        classId: z.string(),
        algorithmId: startDrawMethodSchema,
        algorithmVersion: z.string(),
        drawnCompetitors: z.number().int(),
        remainingClubAdjacencies: z.number().int(),
      }),
    ),
  }),
});
export interface StoredGeneration {
  config: StartListConfig;
  draw: Pick<StartListGeneration, 'inputHash' | 'inputRevision' | 'classDraws'> & {
    parameters: Record<string, unknown>;
  };
}

export interface StoredRevisionContent {
  generation: StoredGeneration;
  assignments: StartAssignment[];
  vacancies: VacantStartSlot[];
  validation: StartListValidation;
}

/** Reads the JSON columns of a revision; they are written only by this module. */
export function parseRevisionContent(row: {
  revision: number;
  generation: Prisma.JsonValue;
  assignments: Prisma.JsonValue;
  vacancies: Prisma.JsonValue;
  validation: Prisma.JsonValue;
}): StoredRevisionContent {
  const parsed = z
    .object({
      generation: storedGenerationSchema,
      assignments: z.array(assignmentSchema),
      vacancies: z.array(vacancySchema),
      validation: validationSchema,
    })
    .safeParse(row);
  if (!parsed.success) {
    throw new ConflictError(
      `The stored start list revision ${row.revision} cannot be read; draw a new one.`,
      'START_LIST_UNREADABLE',
    );
  }
  return parsed.data as StoredRevisionContent;
}

export function toStoredGeneration(
  config: StartListConfig,
  generation: StartListGeneration,
): StoredGeneration {
  return {
    config,
    draw: {
      inputHash: generation.inputHash,
      inputRevision: generation.inputRevision,
      parameters: { ...generation.parameters },
      classDraws: generation.classDraws,
    },
  };
}

// ─── Current entries ────────────────────────────────────────────────────────

/** Course controls in running order, enough to find the first control. */
export const FIRST_CONTROLS = {
  orderBy: { sequence: 'asc' },
  select: { controlCode: true, type: true },
} as const satisfies Prisma.Course$courseControlsArgs;

interface CourseControls {
  id: number;
  courseControls: { controlCode: string; type: string | null }[];
}

/**
 * Identifies where a class runs first: the code of the first control, or the
 * course itself when its controls are not known. `null` when the class has no
 * course, or its course variants start to different controls, so it cannot be
 * compared with other classes.
 */
export function firstControlOf(item: {
  course: CourseControls | null;
  courseVariants: { course: CourseControls }[];
}): string | null {
  if (item.course === null) return null;
  const courses = new Map<number, CourseControls>([[item.course.id, item.course]]);
  for (const variant of item.courseVariants) courses.set(variant.course.id, variant.course);
  const firsts = new Set(
    [...courses.values()].map((course) => {
      const first = course.courseControls.find(
        (control) => !control.type || control.type === 'CONTROL',
      );
      return first === undefined ? `course:${course.id}` : first.controlCode;
    }),
  );
  const [only] = firsts;
  return firsts.size === 1 && only !== undefined ? only : null;
}

export async function loadDrawData(db: Db, eventId: string) {
  const event = await db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: {
      id: true,
      date: true,
      discipline: true,
      dataSource: true,
      defaultStartMode: true,
      rulesetId: true,
      rulesetVersion: true,
      competitionLevel: true,
    },
  });
  const classes = await db.class.findMany({
    where: { eventId },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      name: true,
      startMode: true,
      startName: true,
      startWindowFrom: true,
      startWindowTo: true,
      courseId: true,
      length: true,
      course: { select: { id: true, name: true, length: true, courseControls: FIRST_CONTROLS } },
      courseVariants: {
        select: { course: { select: { id: true, courseControls: FIRST_CONTROLS } } },
      },
      competitors: {
        orderBy: { id: 'asc' },
        select: {
          id: true,
          organisationId: true,
          teamId: true,
          status: true,
          startTime: true,
          finishTime: true,
          time: true,
          bibNumber: true,
          updatedAt: true,
        },
      },
    },
  });
  return {
    event,
    /** Only classes with individual start times take part in a draw. */
    classes: classes.filter((item) =>
      requiresStartSlot(resolveEffectiveStartMode(item.startMode, event.defaultStartMode)),
    ),
  };
}
export type DrawData = Awaited<ReturnType<typeof loadDrawData>>;
export type DrawCompetitor = DrawData['classes'][number]['competitors'][number];

/** Name of the start a class belongs to; classes without one share the unnamed start. */
export const startNameOf = (item: { startName: string | null }): string =>
  (item.startName ?? '').trim();

/** Whether OFeed or an uploaded IOF XML file made the start list of the event. */
export async function loadStartListOrigin(
  db: Db,
  eventId: string,
): Promise<Pick<StartListEvidence, 'publishedByOfeed' | 'startListUploaded'>> {
  const [revision, upload] = await Promise.all([
    db.startListRevision.findFirst({
      where: { eventId, status: { in: ['PUBLISHED', 'LOCKED'] } },
      select: { id: true },
    }),
    db.eventImportState.findFirst({
      where: {
        eventId,
        sourceType: 'IOF_XML',
        payloadType: 'StartList',
        successCount: { gt: 0 },
      },
      select: { id: true },
    }),
  ]);
  return { publishedByOfeed: revision !== null, startListUploaded: upload !== null };
}

export function drawnCompetitors(item: DrawData['classes'][number]): DrawCompetitor[] {
  return item.competitors.filter((competitor) => !NOT_DRAWN_STATUSES.has(competitor.status));
}

/** Throws when the event or a class has a format the engine does not draw. */
export function assertDrawable(data: DrawData): Discipline {
  const discipline = DISCIPLINES[data.event.discipline];
  if (discipline === null) {
    throw new ValidationError(
      `OFeed does not draw start lists for ${data.event.discipline} events.`,
    );
  }
  const team = data.classes.find((item) =>
    item.competitors.some((competitor) => competitor.teamId !== null),
  );
  if (team) {
    throw new ValidationError(
      `Class ${team.name} has teams; OFeed draws start lists for individual classes only.`,
    );
  }
  return discipline;
}

// ─── Ruleset ────────────────────────────────────────────────────────────────

export interface DrawRules {
  ruleset: Ruleset;
  competitionLevel: CompetitionLevel | null;
}

function knownRuleset(id: string, version: string): Ruleset {
  try {
    return getRuleset(id, version);
  } catch (error) {
    if (error instanceof UnknownRulesetError) {
      throw new ValidationError(`This server does not know ruleset ${id} ${version}.`);
    }
    throw error;
  }
}

function knownLevel(level: string | null): CompetitionLevel | null {
  if (level === null) return null;
  const parsed = startCompetitionLevelSchema.safeParse(level);
  if (!parsed.success) throw new ValidationError(`Unknown competition level ${level}.`);
  return parsed.data;
}

/** The event's own rules win; a draw may name them only when the event has none. */
export function resolveDrawRules(
  event: DrawData['event'],
  input: Pick<GenerateStartListData, 'rulesetId' | 'competitionLevel'>,
): DrawRules {
  let ruleset: Ruleset = RECREATIONAL_2026;
  if (event.rulesetId && event.rulesetVersion) {
    ruleset = knownRuleset(event.rulesetId, event.rulesetVersion);
    if (input.rulesetId && input.rulesetId !== ruleset.id) {
      throw new ValidationError(`The event uses ruleset ${ruleset.id}; it cannot be changed here.`);
    }
  } else if (input.rulesetId) {
    const latest = latestRuleset(input.rulesetId);
    if (!latest) throw new ValidationError(`Unknown ruleset ${input.rulesetId}.`);
    ruleset = latest;
  }
  const eventLevel = knownLevel(event.competitionLevel);
  if (eventLevel && input.competitionLevel && input.competitionLevel !== eventLevel) {
    throw new ValidationError(
      `The event has competition level ${eventLevel}; it cannot be changed here.`,
    );
  }
  return { ruleset, competitionLevel: eventLevel ?? input.competitionLevel ?? null };
}

export function storedDrawRules(row: {
  rulesetId: string;
  rulesetVersion: string;
  competitionLevel: string | null;
}): DrawRules {
  return {
    ruleset: knownRuleset(row.rulesetId, row.rulesetVersion),
    competitionLevel: knownLevel(row.competitionLevel),
  };
}

// ─── Configuration and engine context ───────────────────────────────────────

export function toConfig(input: GenerateStartListData, data: DrawData): StartListConfig {
  const zeroTimeMs = (input.zeroTime ?? data.event.date).getTime();
  const offset = (value: Date | null | undefined) =>
    value === null || value === undefined ? null : value.getTime() - zeroTimeMs;
  const classById = new Map(data.classes.map((item) => [item.id, item]));
  const skipped = new Set(input.skippedClassIds);
  const drawn = new Set(
    data.classes
      .filter((item) => !skipped.has(item.id))
      .flatMap((item) => drawnCompetitors(item).map((competitor) => competitor.id)),
  );
  for (const pin of input.pinnedStarts) {
    if (!drawn.has(pin.competitorId)) {
      throw new ValidationError(`Competitor ${pin.competitorId} is not part of this draw.`);
    }
  }
  for (const classId of input.skippedClassIds) {
    if (!classById.has(classId)) {
      throw new ValidationError(
        `Class ${classId} does not belong to the event or has no individual start times.`,
      );
    }
  }
  const startOfCorridor = new Map(
    input.corridors.map((corridor) => [corridor.id, corridor.startLocationId ?? null]),
  );
  const startNames = new Map(input.starts.map((start) => [start.id, start.name]));
  return {
    zeroTimeMs,
    starts: input.starts.map((start) => ({
      id: start.id,
      name: start.name,
      firstStartOffsetMs: offset(start.firstStart),
    })),
    corridors: input.corridors.map((corridor) => ({
      id: corridor.id,
      name: corridor.name,
      startLocationId: corridor.startLocationId ?? null,
      maxPerStart: corridor.maxPerStart ?? null,
    })),
    skippedClassIds: input.skippedClassIds.map(String),
    classes: input.classes.map((item) => {
      const current = classById.get(item.classId);
      if (!current) {
        throw new ValidationError(
          `Class ${item.classId} does not belong to the event or has no individual start times.`,
        );
      }
      // The start of a class is a setting of the class; the draw only follows it.
      const startId = startOfCorridor.get(item.corridorId);
      const startName =
        startId === null || startId === undefined ? undefined : startNames.get(startId);
      if (startName !== undefined && startName !== startNameOf(current)) {
        throw new ValidationError(
          `Class ${current.name} belongs to start "${startNameOf(
            current,
          )}", not to "${startName}". ` +
            'Change the start of the class in the event settings or the corridor of the class.',
        );
      }
      return {
        classId: String(item.classId),
        corridorId: item.corridorId,
        intervalMs: item.intervalSeconds * 1000,
        drawMethod: item.drawMethod,
        firstStartOffsetMs: offset(item.firstStart),
        windowFromOffsetMs: offset(
          item.windowFrom === undefined ? current.startWindowFrom : item.windowFrom,
        ),
        windowToOffsetMs: offset(
          item.windowTo === undefined ? current.startWindowTo : item.windowTo,
        ),
        vacantSlotsBefore: item.vacantSlotsBefore,
        vacantSlotsAfter: item.vacantSlotsAfter,
      };
    }),
    classOrder: input.classOrder.map(String),
    firstBibNumber: input.firstBibNumber ?? null,
    pinnedStarts: input.pinnedStarts.map((pin) => ({
      competitorId: String(pin.competitorId),
      startTimeMs: pin.startTime.getTime(),
    })),
    blockedRanges: input.blockedRanges.map((range) => ({
      corridorId: range.corridorId,
      fromMs: range.from.getTime(),
      toMs: range.to.getTime(),
      ...(range.reason ? { reason: range.reason } : {}),
    })),
  };
}

/** Engine input from the stored configuration and the entries as they are now. */
export function buildContext(
  config: StartListConfig,
  data: DrawData,
  rules: DrawRules,
): StartListContext {
  const discipline = assertDrawable(data);
  const classById = new Map(data.classes.map((item) => [String(item.id), item]));
  const skipped = new Set(config.skippedClassIds);
  const competitors = data.classes
    .filter((item) => !skipped.has(String(item.id)))
    .flatMap((item) =>
      drawnCompetitors(item).map((competitor) => ({
        id: String(competitor.id),
        classId: String(item.id),
        clubId: competitor.organisationId === null ? null : String(competitor.organisationId),
      })),
    );
  const entered = new Set(competitors.map((competitor) => competitor.id));
  return {
    ruleset: rules.ruleset,
    competitionLevel: rules.competitionLevel,
    discipline,
    zeroTimeMs: config.zeroTimeMs,
    corridors: config.corridors,
    starts: config.starts,
    classes: config.classes.map((item) => {
      const current = classById.get(item.classId);
      return {
        ...item,
        courseId: current?.courseId == null ? null : String(current.courseId),
        firstControl: current === undefined ? null : firstControlOf(current),
        courseLengthM: current?.course?.length ?? current?.length ?? null,
      };
    }),
    competitors,
    // A pin of somebody who left would otherwise block the list forever.
    fixedAssignments: config.pinnedStarts.filter((pin) => entered.has(pin.competitorId)),
    blockedSlots: config.blockedRanges,
  };
}

/** Same hash as `StartListGeneration.inputHash` for the same entries and configuration. */
export function inputHashOf(context: StartListContext): string {
  return stableHash(
    startListInputDataset({
      ...context,
      seed: '',
      inputRevision: 0,
      generatedBy: '',
      generatedAtMs: 0,
    }),
  );
}

/** Identifies the displayed content for optimistic concurrency. */
export function contentHashOf(content: {
  assignments: readonly StartAssignment[];
  vacancies: readonly VacantStartSlot[];
}): string {
  return stableHash({
    assignments: sortAssignments(content.assignments),
    vacancies: sortVacancies(content.vacancies),
  });
}

export function sortAssignments(items: readonly StartAssignment[]): StartAssignment[] {
  return [...items].sort(
    (a, b) => a.startTimeMs - b.startTimeMs || compareCodeUnits(a.competitorId, b.competitorId),
  );
}

export function sortVacancies(items: readonly VacantStartSlot[]): VacantStartSlot[] {
  return [...items].sort(
    (a, b) => a.startTimeMs - b.startTimeMs || compareCodeUnits(a.classId, b.classId),
  );
}

export function statusOf(validation: StartListValidation): 'DRAFT' | 'VALIDATED' {
  return validation.violations.some(isBlocking) ? 'DRAFT' : 'VALIDATED';
}

// ─── Manual edit ────────────────────────────────────────────────────────────

export interface StartChange {
  competitorId: number;
  /** Null removes the start. */
  startTime?: Date | null;
  /** Undefined keeps the bib of the revision. */
  bibNumber?: number | null;
}

/**
 * Applies moves, swaps, additions and removals at once, so two competitors can
 * exchange times. Times left empty become vacant slots and taken slots stop
 * being vacant, as with later entry changes.
 */
export function applyChanges(
  content: StoredRevisionContent,
  changes: readonly StartChange[],
  data: DrawData,
): Pick<StoredRevisionContent, 'assignments' | 'vacancies'> & { config: StartListConfig } {
  const { config } = content.generation;
  const classOf = new Map(
    data.classes.flatMap((item) =>
      drawnCompetitors(item).map((competitor) => [String(competitor.id), String(item.id)] as const),
    ),
  );
  const corridorOf = new Map(config.classes.map((item) => [item.classId, item.corridorId]));
  const assignments = new Map(content.assignments.map((item) => [item.competitorId, item]));
  const pins = new Map(config.pinnedStarts.map((pin) => [pin.competitorId, pin.startTimeMs]));
  const freed: VacantStartSlot[] = [];

  for (const change of changes) {
    const id = String(change.competitorId);
    const previous = assignments.get(id);
    if (previous) {
      freed.push({
        classId: previous.classId,
        corridorId: previous.corridorId,
        startTimeMs: previous.startTimeMs,
      });
    }
    if (change.startTime == null) {
      if (!previous) throw new ValidationError(`Competitor ${id} has no start in this revision.`);
      assignments.delete(id);
      pins.delete(id);
      continue;
    }
    const classId = classOf.get(id);
    const corridorId = classId === undefined ? undefined : corridorOf.get(classId);
    if (classId === undefined || corridorId === undefined) {
      throw new ValidationError(`Competitor ${id} is not in a class of this revision.`);
    }
    const startTimeMs = change.startTime.getTime();
    const bibNumber = change.bibNumber === undefined ? previous?.bibNumber : change.bibNumber;
    assignments.set(id, {
      competitorId: id,
      classId,
      corridorId,
      startTimeMs,
      ...(bibNumber == null ? {} : { bibNumber }),
    });
    if (pins.has(id)) pins.set(id, startTimeMs);
  }

  const key = (slot: VacantStartSlot) => `${slot.classId}@${slot.startTimeMs}`;
  const taken = new Set([...assignments.values()].map(key));
  const vacancies = new Map(
    [...content.vacancies, ...freed]
      .filter((slot) => !taken.has(key(slot)) && corridorOf.has(slot.classId))
      .map((slot) => [key(slot), slot]),
  );
  return {
    assignments: sortAssignments([...assignments.values()]),
    vacancies: sortVacancies([...vacancies.values()]),
    config: {
      ...config,
      pinnedStarts: [...pins].map(([competitorId, startTimeMs]) => ({ competitorId, startTimeMs })),
    },
  };
}

/** Why OFeed must not draw or publish a start list for the event; null when it may. */
export async function findStartListBlock(db: Db, data: DrawData): Promise<StartListBlock | null> {
  return startListBlock({
    source: data.event.dataSource,
    hasStartTimes: data.classes.some((item) =>
      drawnCompetitors(item).some((competitor) => competitor.startTime !== null),
    ),
    ...(await loadStartListOrigin(db, data.event.id)),
  });
}
