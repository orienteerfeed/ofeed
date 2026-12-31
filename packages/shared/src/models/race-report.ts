import { z } from 'zod';

/** Why the whole analysis of a race report is unavailable. */
export const RACE_REPORT_UNAVAILABLE_REASONS = [
  'UNSUPPORTED_RELAY',
  'UNSUPPORTED_SCORE_O',
  'UNORDERED_RESULTS',
  'HIDDEN_BY_RESULT_MODE',
  'SPLITS_WAITING_FOR_LAST_START',
  'SPLITS_WAITING_FOR_SCHEDULED',
  'SPLITS_DISABLED',
  'CLASS_TOO_LARGE',
  'NO_SPLITS',
] as const;

export const RACE_REPORT_METRIC_REASONS = [
  'INCOMPLETE_SPLITS',
  'INSUFFICIENT_SAMPLE',
  'NOT_CLASSIFIED',
  'FORKED_COURSE',
] as const;

export const RACE_REPORT_INSIGHT_CODES = [
  'TOP_LOSSES_SHARE',
  'STRONGEST_LEG',
  'POSITIONS_GAINED',
  'POSITIONS_LOST',
  'NO_TIME_LOSS',
] as const;

export const raceReportUnavailableReasonSchema = z.enum(RACE_REPORT_UNAVAILABLE_REASONS);
export const raceReportMetricReasonSchema = z.enum(RACE_REPORT_METRIC_REASONS);
export const raceReportInsightCodeSchema = z.enum(RACE_REPORT_INSIGHT_CODES);

const nullableNumber = z.number().nullable();

export const raceReportLegSchema = z.object({
  /** 1-based position on the competitor's course. */
  index: z.number().int(),
  /** Control code, `S` for the start. */
  from: z.string(),
  /** Control code, `F` for the finish. */
  to: z.string(),
  duration: nullableNumber,
  cumulative: nullableNumber,
  legRank: nullableNumber,
  legRankCount: z.number().int(),
  best: nullableNumber,
  median: nullableNumber,
  sampleSize: z.number().int(),
  behindBest: nullableNumber,
  estimatedLoss: nullableNumber,
  /** Percentage of the total estimated loss. */
  lossShare: nullableNumber,
  position: nullableNumber,
  positionCount: nullableNumber,
});

export const raceReportSchema = z.object({
  eventId: z.string(),
  eventName: z.string(),
  classId: z.number().int(),
  className: z.string(),
  competitor: z.object({
    id: z.number().int(),
    firstname: z.string(),
    lastname: z.string(),
    organisation: z.string().nullable(),
    status: z.string(),
  }),
  result: z.object({
    timeSeconds: nullableNumber,
    position: nullableNumber,
    rankedCount: nullableNumber,
  }),
  unavailableReason: raceReportUnavailableReasonSchema.nullable(),
  splitsPublishAt: z.string().nullable(),
  summary: z.object({
    totalEstimatedLoss: nullableNumber,
    timeWithoutLosses: nullableNumber,
    performanceIndex: nullableNumber,
    theoreticalBest: nullableNumber,
    lossReason: raceReportMetricReasonSchema.nullable(),
    adjustedTimeReason: raceReportMetricReasonSchema.nullable(),
  }),
  legs: z.array(raceReportLegSchema),
  /** Leg indices with the largest estimated losses, largest first (max 3). */
  topLossLegs: z.array(z.number().int()),
  strongestLegs: z.array(z.object({ index: z.number().int(), percentFaster: z.number() })),
  progressionReason: raceReportMetricReasonSchema.nullable(),
  insights: z.array(
    z.object({
      code: raceReportInsightCodeSchema,
      percent: nullableNumber,
      count: nullableNumber,
      places: nullableNumber,
      /** Control the sentence refers to; `F` for the finish. */
      control: z.string().nullable(),
    })
  ),
  completeness: z
    .object({
      legs: z.number().int(),
      legsWithTime: z.number().int(),
      missingPunches: z.number().int(),
      classified: z.boolean(),
    })
    .nullable(),
  methodology: z.object({
    units: z.string(),
    legIdentity: z.string(),
    reference: z.string(),
    estimatedLoss: z.string(),
    limitations: z.array(z.string()),
    minReferenceSample: z.number().int(),
  }),
  classCompetitors: z.array(
    z.object({ id: z.number().int(), firstname: z.string(), lastname: z.string() })
  ),
});

export type RaceReportUnavailableReason = z.infer<typeof raceReportUnavailableReasonSchema>;
export type RaceReportMetricReason = z.infer<typeof raceReportMetricReasonSchema>;
export type RaceReportLeg = z.infer<typeof raceReportLegSchema>;
export type RaceReport = z.infer<typeof raceReportSchema>;
export type RaceReportInsight = RaceReport['insights'][number];
