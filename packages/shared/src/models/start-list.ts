import { z } from 'zod';

/**
 * Inputs of the start list revisions (spec start-list-revisions). Times are
 * absolute instants in whole seconds; the server converts them to the offsets
 * the draw engine uses.
 */

export const START_LIST_MAX_CLASSES = 300;
export const START_LIST_MAX_CORRIDORS = 50;
export const START_LIST_MAX_STARTS = 20;
export const START_LIST_MAX_PER_START = 1_000;
export const START_LIST_MAX_CHANGES = 500;
const MAX_PINNED_STARTS = 5_000;
const MAX_BLOCKED_RANGES = 200;
const MAX_VACANT_SLOTS = 200;
const MAX_INTERVAL_SECONDS = 3_600;
const MAX_BIB_NUMBER = 999_999;

export const startDrawMethodSchema = z.enum([
  'RANDOM',
  'RANDOM_CLUB_SEPARATION',
  'BALANCED_CLUB_DISTRIBUTION',
]);
export type StartDrawMethodValue = z.infer<typeof startDrawMethodSchema>;

export const startCompetitionLevelSchema = z.enum([
  'CZ_REGIONAL',
  'CZ_ZB',
  'CZ_ZA',
  'CZ_CP',
  'CZ_MCR',
]);
export type StartCompetitionLevelValue = z.infer<typeof startCompetitionLevelSchema>;

export const startListRevisionStatusSchema = z.enum([
  'DRAFT',
  'VALIDATED',
  'PUBLISHED',
  'LOCKED',
  'SUPERSEDED',
]);
export type StartListRevisionStatusValue = z.infer<typeof startListRevisionStatusSchema>;

const eventIdSchema = z.string().min(1).max(64);
const idSchema = z.number().int().positive();
const revisionSchema = z.number().int().positive();
const contentHashSchema = z.string().min(1).max(64);
const wholeSecondSchema = z.coerce
  .date()
  .refine(value => value.getTime() % 1000 === 0, 'Must be a whole second.');
const corridorIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,32}$/, 'Use letters, digits, "-" and "_" (max. 32).');
const bibNumberSchema = z.number().int().min(1).max(MAX_BIB_NUMBER);

export const startListCorridorSchema = z.object({
  id: corridorIdSchema,
  name: z.string().trim().min(1).max(64),
  /** Id of the physical start (see `starts`); several corridors can share one. */
  startLocationId: corridorIdSchema.nullish(),
  /** Most competitors starting in the corridor in one start interval; absent: unlimited. */
  maxPerStart: z.number().int().min(1).max(START_LIST_MAX_PER_START).nullish(),
});

/**
 * A physical start of the event ("Start A"). The name is the start name set on
 * the classes (`Class.startName`); the unnamed start has an empty name.
 */
export const startListStartSchema = z.object({
  id: corridorIdSchema,
  name: z.string().trim().max(191),
  /** Earliest start of the whole start; absent: the zero time. */
  firstStart: wholeSecondSchema.nullish(),
});

export const startListClassSchema = z.object({
  classId: idSchema,
  corridorId: corridorIdSchema,
  intervalSeconds: z.number().int().min(1).max(MAX_INTERVAL_SECONDS),
  drawMethod: startDrawMethodSchema,
  /** First start of the class; absent lets the allocator place it. */
  firstStart: wholeSecondSchema.nullish(),
  /** Absent uses the class start window, null removes it. */
  windowFrom: wholeSecondSchema.nullish(),
  windowTo: wholeSecondSchema.nullish(),
  vacantSlotsBefore: z.number().int().min(0).max(MAX_VACANT_SLOTS).default(0),
  vacantSlotsAfter: z.number().int().min(0).max(MAX_VACANT_SLOTS).default(0),
});

const pinnedStartSchema = z.object({ competitorId: idSchema, startTime: wholeSecondSchema });

/** Half-open corridor range `[from, to)` in which nobody starts. */
const blockedRangeSchema = z
  .object({
    corridorId: corridorIdSchema,
    from: wholeSecondSchema,
    to: wholeSecondSchema,
    reason: z.string().trim().max(128).nullish(),
  })
  .refine(range => range.to > range.from, { path: ['to'], message: 'Must be after "from".' });

function reportDuplicates<T>(
  values: readonly T[],
  path: string,
  label: string,
  context: z.RefinementCtx
): void {
  const seen = new Set<T>();
  values.forEach((value, index) => {
    if (seen.has(value)) {
      context.addIssue({
        code: 'custom',
        path: [path, index],
        message: `${label} ${String(value)} is listed more than once.`,
      });
    }
    seen.add(value);
  });
}

export const generateStartListInputSchema = z
  .object({
    eventId: eventIdSchema,
    /** Absent: the server draws and stores a random seed. */
    seed: z.string().trim().min(1).max(64).nullish(),
    /** Absent: the event date and time. */
    zeroTime: wholeSecondSchema.nullish(),
    /** Used only when the event itself has no ruleset. */
    rulesetId: z.string().min(1).max(32).nullish(),
    /** Used only when the event itself has no competition level. */
    competitionLevel: startCompetitionLevelSchema.nullish(),
    /** Empty: the event has one start. Otherwise every corridor names its start. */
    starts: z.array(startListStartSchema).max(START_LIST_MAX_STARTS).default([]),
    corridors: z.array(startListCorridorSchema).min(1).max(START_LIST_MAX_CORRIDORS),
    classes: z.array(startListClassSchema).min(1).max(START_LIST_MAX_CLASSES),
    /** Classes the organizer does not draw: no start times, no vacant slots, no findings. */
    skippedClassIds: z.array(idSchema).max(START_LIST_MAX_CLASSES).default([]),
    /** Classes placed first, in this order. */
    classOrder: z.array(idSchema).max(START_LIST_MAX_CLASSES).default([]),
    /** Assigns bibs in start order from this number; absent keeps bibs. */
    firstBibNumber: bibNumberSchema.nullish(),
    pinnedStarts: z.array(pinnedStartSchema).max(MAX_PINNED_STARTS).default([]),
    blockedRanges: z.array(blockedRangeSchema).max(MAX_BLOCKED_RANGES).default([]),
  })
  .superRefine((input, context) => {
    const corridorIds = input.corridors.map(corridor => corridor.id);
    const classIds = input.classes.map(item => item.classId);
    reportDuplicates(corridorIds, 'corridors', 'Corridor', context);
    reportDuplicates(
      input.starts.map(start => start.id),
      'starts',
      'Start',
      context
    );
    reportDuplicates(
      input.starts.map(start => start.name),
      'starts',
      'Start name',
      context
    );
    reportDuplicates(classIds, 'classes', 'Class', context);
    reportDuplicates(input.skippedClassIds, 'skippedClassIds', 'Class', context);
    const drawn = new Set(classIds);
    input.skippedClassIds.forEach((classId, index) => {
      if (!drawn.has(classId)) return;
      context.addIssue({
        code: 'custom',
        path: ['skippedClassIds', index],
        message: `Class ${classId} is both drawn and skipped.`,
      });
    });
    if (input.starts.length > 0) {
      const startIds = new Set(input.starts.map(start => start.id));
      input.corridors.forEach((corridor, index) => {
        if (corridor.startLocationId && startIds.has(corridor.startLocationId)) return;
        context.addIssue({
          code: 'custom',
          path: ['corridors', index, 'startLocationId'],
          message: `Corridor ${corridor.id} must belong to one of the starts.`,
        });
      });
    }
    reportDuplicates(input.classOrder, 'classOrder', 'Class', context);
    reportDuplicates(
      input.pinnedStarts.map(pin => pin.competitorId),
      'pinnedStarts',
      'Competitor',
      context
    );
    const corridors = new Set(corridorIds);
    const unknownCorridor = (path: 'classes' | 'blockedRanges') => {
      input[path].forEach((item, index) => {
        if (corridors.has(item.corridorId)) return;
        context.addIssue({
          code: 'custom',
          path: [path, index, 'corridorId'],
          message: `Unknown corridor ${item.corridorId}.`,
        });
      });
    };
    unknownCorridor('classes');
    unknownCorridor('blockedRanges');
  });
export type GenerateStartListInput = z.input<typeof generateStartListInputSchema>;
export type GenerateStartListData = z.output<typeof generateStartListInputSchema>;

export const updateStartListRevisionInputSchema = z
  .object({
    eventId: eventIdSchema,
    revision: revisionSchema,
    /** Content the editor saw; a different stored hash is a conflict. */
    contentHash: contentHashSchema,
    changes: z
      .array(
        z.object({
          competitorId: idSchema,
          /** Null removes the start. */
          startTime: wholeSecondSchema.nullable(),
          /** Absent keeps the bib of the revision, null removes it. */
          bibNumber: bibNumberSchema.nullish(),
        })
      )
      .min(1)
      .max(START_LIST_MAX_CHANGES),
  })
  .superRefine((input, context) =>
    reportDuplicates(
      input.changes.map(change => change.competitorId),
      'changes',
      'Competitor',
      context
    )
  );
export type UpdateStartListRevisionInput = z.input<typeof updateStartListRevisionInputSchema>;

export const startListRevisionKeySchema = z.object({
  eventId: eventIdSchema,
  revision: revisionSchema,
});
export type StartListRevisionKey = z.infer<typeof startListRevisionKeySchema>;

export const publishStartListRevisionInputSchema = startListRevisionKeySchema.extend({
  contentHash: contentHashSchema,
  /** Confirms replacing a locked start list (needs the permission to lock). */
  replaceLocked: z.boolean().default(false),
});
export type PublishStartListRevisionInput = z.input<typeof publishStartListRevisionInputSchema>;
