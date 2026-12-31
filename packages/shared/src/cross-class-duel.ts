import { z } from 'zod';

/** Reference competitor included. */
export const CROSS_CLASS_DUEL_MAX_COMPETITORS = 8;

const eventId = z.string().min(1).max(191);
const competitorId = z.number().int().positive().max(2147483647);

export const crossClassDuelInputSchema = z.object({
  eventId,
  referenceCompetitorId: competitorId,
  competitorIds: z
    .array(competitorId)
    .min(1)
    .max(CROSS_CLASS_DUEL_MAX_COMPETITORS - 1),
});
export const crossClassDuelCandidatesInputSchema = z.object({
  eventId,
  referenceCompetitorId: competitorId.nullish(),
});

export const crossClassIssueSchema = z.enum([
  'NO_SPLITS',
  'NO_COURSE_DATA',
  'COURSE_MISMATCH',
  'UNSUPPORTED_COURSE',
]);
export const crossClassCellReasonSchema = z.enum([
  'NOT_ON_COURSE',
  'NO_TIME',
  'AMBIGUOUS_REPEAT',
  'NOT_COMPARABLE',
]);
export const crossClassExclusionSchema = z.enum(['UNAVAILABLE', 'NOT_PUBLISHED']);
export const crossClassSourceSchema = z.enum(['COURSE', 'RECORDED_SEQUENCE']);
export const crossClassPointKindSchema = z.enum(['START', 'CONTROL', 'FINISH']);

const nullableNumber = z.number().nullable();

export const crossClassCompetitorSchema = z.object({
  id: z.number(),
  firstname: z.string(),
  lastname: z.string(),
  organisation: z.string().nullable(),
  classId: z.number(),
  className: z.string(),
  status: z.string(),
  issue: crossClassIssueSchema.nullable(),
  source: crossClassSourceSchema.nullable(),
});

export const crossClassCellSchema = z.object({
  competitorId: z.number(),
  duration: nullableNumber,
  reason: crossClassCellReasonSchema.nullable(),
  rank: nullableNumber,
  /** Competitor minus baseline in seconds; negative means faster than the baseline. */
  diffToReference: nullableNumber,
  /** Difference divided by the baseline time (0.1 = 10 %). */
  ratioToReference: nullableNumber,
  diffToFastest: nullableNumber,
  ratioToFastest: nullableNumber,
  largestLoss: z.boolean(),
  /** Running difference to the reference over the legs shared by all. */
  cumulativeDiff: nullableNumber,
});

export const crossClassLegSchema = z.object({
  /** Leg number on the reference course. */
  number: z.number(),
  from: z.string(),
  to: z.string(),
  fromKind: crossClassPointKindSchema,
  toKind: crossClassPointKindSchema,
  sharedByAll: z.boolean(),
  cells: z.array(crossClassCellSchema),
});

export const crossClassTotalSchema = z.object({
  competitorId: z.number(),
  totalSeconds: z.number(),
  diffSeconds: z.number(),
  diffRatio: nullableNumber,
  fastestLegs: z.number(),
});

export const crossClassPairSchema = z.object({
  competitorId: z.number(),
  legCount: z.number(),
  referenceSeconds: z.number(),
  competitorSeconds: z.number(),
  diffSeconds: z.number(),
  diffRatio: nullableNumber,
  /** Legs the competitor ran faster than, slower than, or as fast as the reference. */
  won: z.number(),
  lost: z.number(),
  tied: z.number(),
});

export const crossClassDuelSchema = z.object({
  referenceCompetitorId: z.number(),
  /** Reference first. */
  competitors: z.array(crossClassCompetitorSchema),
  excluded: z.array(z.object({ competitorId: z.number(), reason: crossClassExclusionSchema })),
  legs: z.array(crossClassLegSchema),
  group: z.object({ legCount: z.number(), totals: z.array(crossClassTotalSchema) }).nullable(),
  pairwise: z.array(crossClassPairSchema),
  coverage: z.object({
    referenceLegs: z.number(),
    referenceTimedLegs: z.number(),
    ambiguousLegs: z.number(),
  }),
  methodology: z.object({ legIdentity: z.string(), differences: z.string() }),
});

export const crossClassCandidatesSchema = z.object({
  classes: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      accessible: z.boolean(),
      /** Null when it cannot be told from course data. */
      sharedLegs: nullableNumber,
    })
  ),
  competitors: z.array(
    z.object({
      id: z.number(),
      firstname: z.string(),
      lastname: z.string(),
      organisation: z.string().nullable(),
      classId: z.number(),
    })
  ),
});

export type CrossClassDuelInput = z.infer<typeof crossClassDuelInputSchema>;
export type CrossClassDuel = z.infer<typeof crossClassDuelSchema>;
export type CrossClassCompetitor = z.infer<typeof crossClassCompetitorSchema>;
export type CrossClassCell = z.infer<typeof crossClassCellSchema>;
export type CrossClassLeg = z.infer<typeof crossClassLegSchema>;
export type CrossClassTotal = z.infer<typeof crossClassTotalSchema>;
export type CrossClassPair = z.infer<typeof crossClassPairSchema>;
export type CrossClassCandidates = z.infer<typeof crossClassCandidatesSchema>;
export type CrossClassIssue = z.infer<typeof crossClassIssueSchema>;
export type CrossClassCellReason = z.infer<typeof crossClassCellReasonSchema>;
export type CrossClassExclusion = z.infer<typeof crossClassExclusionSchema>;
export type CrossClassSource = z.infer<typeof crossClassSourceSchema>;
export type CrossClassPointKind = z.infer<typeof crossClassPointKindSchema>;
