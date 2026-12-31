import type {
  CrossClassCandidates,
  CrossClassCell,
  CrossClassCompetitor,
  CrossClassDuel,
  CrossClassLeg,
  CrossClassPair,
  CrossClassTotal,
} from '@repo/shared';
import {
  crossClassCellReasonSchema,
  crossClassExclusionSchema,
  crossClassIssueSchema,
  crossClassPointKindSchema,
  crossClassSourceSchema,
} from '@repo/shared';

import { builder } from '../../graphql/builder.js';
import {
  findMyCrossClassCompetitorIds,
  loadCrossClassCandidates,
  loadCrossClassDuel,
} from './cross-class-duel.service.js';

const Issue = builder.enumType('CrossClassIssue', { values: crossClassIssueSchema.options });
const Reason = builder.enumType('CrossClassCellReason', {
  values: crossClassCellReasonSchema.options,
});
const Exclusion = builder.enumType('CrossClassExclusionReason', {
  values: crossClassExclusionSchema.options,
});
const Source = builder.enumType('CrossClassSource', { values: crossClassSourceSchema.options });
const PointKind = builder.enumType('CrossClassPointKind', {
  values: crossClassPointKindSchema.options,
});

const Competitor = builder.objectRef<CrossClassCompetitor>('CrossClassCompetitor').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    firstname: t.exposeString('firstname'),
    lastname: t.exposeString('lastname'),
    organisation: t.exposeString('organisation', { nullable: true }),
    classId: t.exposeInt('classId'),
    className: t.exposeString('className'),
    status: t.exposeString('status'),
    issue: t.field({ type: Issue, nullable: true, resolve: (row) => row.issue }),
    source: t.field({ type: Source, nullable: true, resolve: (row) => row.source }),
  }),
});

const Excluded = builder
  .objectRef<CrossClassDuel['excluded'][number]>('CrossClassExcluded')
  .implement({
    fields: (t) => ({
      competitorId: t.exposeInt('competitorId'),
      reason: t.field({ type: Exclusion, resolve: (row) => row.reason }),
    }),
  });

const Cell = builder.objectRef<CrossClassCell>('CrossClassCell').implement({
  fields: (t) => ({
    competitorId: t.exposeInt('competitorId'),
    duration: t.exposeInt('duration', { nullable: true }),
    reason: t.field({ type: Reason, nullable: true, resolve: (row) => row.reason }),
    rank: t.exposeInt('rank', { nullable: true }),
    diffToReference: t.exposeInt('diffToReference', { nullable: true }),
    ratioToReference: t.exposeFloat('ratioToReference', { nullable: true }),
    diffToFastest: t.exposeInt('diffToFastest', { nullable: true }),
    ratioToFastest: t.exposeFloat('ratioToFastest', { nullable: true }),
    largestLoss: t.exposeBoolean('largestLoss'),
    cumulativeDiff: t.exposeInt('cumulativeDiff', { nullable: true }),
  }),
});

const Leg = builder.objectRef<CrossClassLeg>('CrossClassLeg').implement({
  fields: (t) => ({
    number: t.exposeInt('number'),
    from: t.exposeString('from'),
    to: t.exposeString('to'),
    fromKind: t.field({ type: PointKind, resolve: (row) => row.fromKind }),
    toKind: t.field({ type: PointKind, resolve: (row) => row.toKind }),
    sharedByAll: t.exposeBoolean('sharedByAll'),
    cells: t.field({ type: [Cell], resolve: (row) => row.cells }),
  }),
});

const Total = builder.objectRef<CrossClassTotal>('CrossClassTotal').implement({
  fields: (t) => ({
    competitorId: t.exposeInt('competitorId'),
    totalSeconds: t.exposeInt('totalSeconds'),
    diffSeconds: t.exposeInt('diffSeconds'),
    diffRatio: t.exposeFloat('diffRatio', { nullable: true }),
    fastestLegs: t.exposeInt('fastestLegs'),
  }),
});

const Pair = builder.objectRef<CrossClassPair>('CrossClassPair').implement({
  fields: (t) => ({
    competitorId: t.exposeInt('competitorId'),
    legCount: t.exposeInt('legCount'),
    referenceSeconds: t.exposeInt('referenceSeconds'),
    competitorSeconds: t.exposeInt('competitorSeconds'),
    diffSeconds: t.exposeInt('diffSeconds'),
    diffRatio: t.exposeFloat('diffRatio', { nullable: true }),
    won: t.exposeInt('won'),
    lost: t.exposeInt('lost'),
    tied: t.exposeInt('tied'),
  }),
});

const Group = builder.objectRef<NonNullable<CrossClassDuel['group']>>('CrossClassGroup').implement({
  fields: (t) => ({
    legCount: t.exposeInt('legCount'),
    totals: t.field({ type: [Total], resolve: (row) => row.totals }),
  }),
});

const Coverage = builder.objectRef<CrossClassDuel['coverage']>('CrossClassCoverage').implement({
  fields: (t) => ({
    referenceLegs: t.exposeInt('referenceLegs'),
    referenceTimedLegs: t.exposeInt('referenceTimedLegs'),
    ambiguousLegs: t.exposeInt('ambiguousLegs'),
  }),
});

const Methodology = builder
  .objectRef<CrossClassDuel['methodology']>('CrossClassMethodology')
  .implement({
    fields: (t) => ({
      legIdentity: t.exposeString('legIdentity'),
      differences: t.exposeString('differences'),
    }),
  });

const Duel = builder.objectRef<CrossClassDuel>('CrossClassDuel').implement({
  fields: (t) => ({
    referenceCompetitorId: t.exposeInt('referenceCompetitorId'),
    competitors: t.field({ type: [Competitor], resolve: (row) => row.competitors }),
    excluded: t.field({ type: [Excluded], resolve: (row) => row.excluded }),
    legs: t.field({ type: [Leg], resolve: (row) => row.legs }),
    group: t.field({ type: Group, nullable: true, resolve: (row) => row.group }),
    pairwise: t.field({ type: [Pair], resolve: (row) => row.pairwise }),
    coverage: t.field({ type: Coverage, resolve: (row) => row.coverage }),
    methodology: t.field({ type: Methodology, resolve: (row) => row.methodology }),
  }),
});

const CandidateClass = builder
  .objectRef<CrossClassCandidates['classes'][number]>('CrossClassCandidateClass')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      name: t.exposeString('name'),
      accessible: t.exposeBoolean('accessible'),
      sharedLegs: t.exposeInt('sharedLegs', { nullable: true }),
    }),
  });

const Candidate = builder
  .objectRef<CrossClassCandidates['competitors'][number]>('CrossClassCandidate')
  .implement({
    fields: (t) => ({
      id: t.exposeInt('id'),
      firstname: t.exposeString('firstname'),
      lastname: t.exposeString('lastname'),
      organisation: t.exposeString('organisation', { nullable: true }),
      classId: t.exposeInt('classId'),
    }),
  });

const Candidates = builder.objectRef<CrossClassCandidates>('CrossClassCandidates').implement({
  fields: (t) => ({
    classes: t.field({ type: [CandidateClass], resolve: (row) => row.classes }),
    competitors: t.field({ type: [Candidate], resolve: (row) => row.competitors }),
  }),
});

builder.queryFields((t) => ({
  crossClassDuel: t.field({
    type: Duel,
    args: {
      eventId: t.arg.string({ required: true }),
      referenceCompetitorId: t.arg.int({ required: true }),
      competitorIds: t.arg.intList({ required: true }),
    },
    resolve: (_root, args, { prisma, auth }) =>
      loadCrossClassDuel(prisma, auth, args, { allowStaffAccess: true }),
  }),
  crossClassDuelCandidates: t.field({
    type: Candidates,
    args: {
      eventId: t.arg.string({ required: true }),
      referenceCompetitorId: t.arg.int(),
    },
    resolve: (_root, args, { prisma, auth }) =>
      loadCrossClassCandidates(prisma, auth, args, { allowStaffAccess: true }),
  }),
  myCrossClassDuelCompetitorIds: t.intList({
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_root, args, { prisma, auth }) =>
      findMyCrossClassCompetitorIds(prisma, auth, args, { allowStaffAccess: true }),
  }),
}));
