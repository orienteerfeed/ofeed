import type { RaceReport } from '@repo/shared';
import { z } from 'zod';

import { builder } from '../../graphql/builder.js';
import { rethrowAuthzOrError } from '../../graphql/errors.js';
import { findMyRaceCompetitorId, findRaceReport } from './race-report.service.js';

const eventIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/, 'Invalid event id');
const argsSchema = z.object({
  eventId: eventIdSchema,
  competitorId: z.number().int().positive().max(2_147_483_647),
});

const CompetitorRef = builder
  .objectRef<RaceReport['competitor']>('RaceReportCompetitor')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      firstname: t.exposeString('firstname'),
      lastname: t.exposeString('lastname'),
      organisation: t.exposeString('organisation', { nullable: true }),
      status: t.exposeString('status'),
    }),
  });

const ClassCompetitorRef = builder
  .objectRef<RaceReport['classCompetitors'][number]>('RaceReportClassCompetitor')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      firstname: t.exposeString('firstname'),
      lastname: t.exposeString('lastname'),
    }),
  });

const ResultRef = builder.objectRef<RaceReport['result']>('RaceReportResult').implement({
  fields: (t) => ({
    timeSeconds: t.exposeInt('timeSeconds', { nullable: true }),
    position: t.exposeInt('position', { nullable: true }),
    rankedCount: t.exposeInt('rankedCount', { nullable: true }),
  }),
});

const SummaryRef = builder.objectRef<RaceReport['summary']>('RaceReportSummary').implement({
  fields: (t) => ({
    totalEstimatedLoss: t.exposeInt('totalEstimatedLoss', { nullable: true }),
    timeWithoutLosses: t.exposeInt('timeWithoutLosses', { nullable: true }),
    performanceIndex: t.exposeFloat('performanceIndex', { nullable: true }),
    theoreticalBest: t.exposeInt('theoreticalBest', { nullable: true }),
    lossReason: t.exposeString('lossReason', { nullable: true }),
    adjustedTimeReason: t.exposeString('adjustedTimeReason', { nullable: true }),
  }),
});

const LegRef = builder.objectRef<RaceReport['legs'][number]>('RaceReportLeg').implement({
  fields: (t) => ({
    index: t.exposeInt('index'),
    from: t.exposeString('from'),
    to: t.exposeString('to'),
    duration: t.exposeInt('duration', { nullable: true }),
    cumulative: t.exposeInt('cumulative', { nullable: true }),
    legRank: t.exposeInt('legRank', { nullable: true }),
    legRankCount: t.exposeInt('legRankCount'),
    best: t.exposeInt('best', { nullable: true }),
    median: t.exposeFloat('median', { nullable: true }),
    sampleSize: t.exposeInt('sampleSize'),
    behindBest: t.exposeInt('behindBest', { nullable: true }),
    estimatedLoss: t.exposeInt('estimatedLoss', { nullable: true }),
    lossShare: t.exposeInt('lossShare', { nullable: true }),
    position: t.exposeInt('position', { nullable: true }),
    positionCount: t.exposeInt('positionCount', { nullable: true }),
  }),
});

const StrongestLegRef = builder
  .objectRef<RaceReport['strongestLegs'][number]>('RaceReportStrongestLeg')
  .implement({
    fields: (t) => ({
      index: t.exposeInt('index'),
      percentFaster: t.exposeInt('percentFaster'),
    }),
  });

const InsightRef = builder
  .objectRef<RaceReport['insights'][number]>('RaceReportInsight')
  .implement({
    fields: (t) => ({
      code: t.exposeString('code'),
      percent: t.exposeInt('percent', { nullable: true }),
      count: t.exposeInt('count', { nullable: true }),
      places: t.exposeInt('places', { nullable: true }),
      control: t.exposeString('control', { nullable: true }),
    }),
  });

const CompletenessRef = builder
  .objectRef<NonNullable<RaceReport['completeness']>>('RaceReportCompleteness')
  .implement({
    fields: (t) => ({
      legs: t.exposeInt('legs'),
      legsWithTime: t.exposeInt('legsWithTime'),
      missingPunches: t.exposeInt('missingPunches'),
      classified: t.exposeBoolean('classified'),
    }),
  });

const MethodologyRef = builder
  .objectRef<RaceReport['methodology']>('RaceReportMethodology')
  .implement({
    fields: (t) => ({
      units: t.exposeString('units'),
      legIdentity: t.exposeString('legIdentity'),
      reference: t.exposeString('reference'),
      estimatedLoss: t.exposeString('estimatedLoss'),
      limitations: t.exposeStringList('limitations'),
      minReferenceSample: t.exposeInt('minReferenceSample'),
    }),
  });

const RaceReportRef = builder.objectRef<RaceReport>('RaceReport').implement({
  fields: (t) => ({
    eventId: t.exposeString('eventId'),
    eventName: t.exposeString('eventName'),
    classId: t.exposeInt('classId'),
    className: t.exposeString('className'),
    competitor: t.field({ type: CompetitorRef, resolve: (report) => report.competitor }),
    result: t.field({ type: ResultRef, resolve: (report) => report.result }),
    unavailableReason: t.exposeString('unavailableReason', { nullable: true }),
    splitsPublishAt: t.exposeString('splitsPublishAt', { nullable: true }),
    summary: t.field({ type: SummaryRef, resolve: (report) => report.summary }),
    legs: t.field({ type: [LegRef], resolve: (report) => report.legs }),
    topLossLegs: t.exposeIntList('topLossLegs'),
    strongestLegs: t.field({ type: [StrongestLegRef], resolve: (report) => report.strongestLegs }),
    progressionReason: t.exposeString('progressionReason', { nullable: true }),
    insights: t.field({ type: [InsightRef], resolve: (report) => report.insights }),
    completeness: t.field({
      type: CompletenessRef,
      nullable: true,
      resolve: (report) => report.completeness,
    }),
    methodology: t.field({ type: MethodologyRef, resolve: (report) => report.methodology }),
    classCompetitors: t.field({
      type: [ClassCompetitorRef],
      resolve: (report) => report.classCompetitors,
    }),
  }),
});

builder.queryFields((t) => ({
  raceReport: t.field({
    type: RaceReportRef,
    nullable: true,
    args: {
      eventId: t.arg.string({ required: true }),
      competitorId: t.arg.int({ required: true }),
    },
    resolve: (_root, args, context) =>
      findRaceReport(context.prisma, context.auth, argsSchema.parse(args)).catch((err: unknown) =>
        rethrowAuthzOrError(err, 'Failed to build the race report'),
      ),
  }),
  myRaceCompetitorId: t.int({
    nullable: true,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_root, args, context) =>
      findMyRaceCompetitorId(context.prisma, context.auth, eventIdSchema.parse(args.eventId)).catch(
        (err: unknown) => rethrowAuthzOrError(err, 'Failed to find your race'),
      ),
  }),
}));
