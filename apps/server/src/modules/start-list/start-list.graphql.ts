import { START_LIST_BLOCKS } from '@repo/event-core';
import {
  startCompetitionLevelSchema,
  startDrawMethodSchema,
  startListRevisionStatusSchema,
} from '@repo/shared';

import { builder } from '../../graphql/builder.js';
import {
  generateStartListRevision,
  getStartListRevision,
  getStartListSetup,
  listStartListRevisions,
  lockStartListRevision,
  publishStartListRevision,
  revalidateStartListRevision,
  updateStartListRevision,
  type StartListClassConfig,
  type StartListRevisionDetail,
  type StartListRevisionSummary,
  type StartListSetup,
  type StartListStart,
  type StartListViolation,
} from './start-list.service.js';

const DrawMethodRef = builder.enumType('StartDrawMethod', {
  values: startDrawMethodSchema.options,
});
const CompetitionLevelRef = builder.enumType('StartCompetitionLevel', {
  values: startCompetitionLevelSchema.options,
});
const RevisionStatusRef = builder.enumType('StartListRevisionStatus', {
  values: startListRevisionStatusSchema.options,
});
const RuleStrengthRef = builder.enumType('StartListRuleStrength', {
  values: ['MANDATORY', 'COMPETITION', 'RECOMMENDATION', 'PREFERENCE'] as const,
});

// ─── Types ──────────────────────────────────────────────────────────────────

const CorridorRef = builder
  .objectRef<StartListRevisionDetail['corridors'][number]>('StartListCorridor')
  .implement({
    fields: (t) => ({
      id: t.exposeString('id'),
      name: t.exposeString('name'),
      startLocationId: t.exposeString('startLocationId', { nullable: true }),
      maxPerStart: t.exposeInt('maxPerStart', {
        nullable: true,
        description: 'Most competitors starting in one start interval; null: unlimited.',
      }),
    }),
  });

const StartDefinitionRef = builder
  .objectRef<StartListRevisionDetail['startDefinitions'][number]>('StartListStartDefinition')
  .implement({
    description: 'A physical start of the event; its name is the start name of its classes.',
    fields: (t) => ({
      id: t.exposeString('id'),
      name: t.exposeString('name', { description: 'Empty for the unnamed start.' }),
      firstStart: t.expose('firstStart', { type: 'DateTime', nullable: true }),
    }),
  });

const ClassConfigRef = builder.objectRef<StartListClassConfig>('StartListClassConfig').implement({
  fields: (t) => ({
    classId: t.exposeInt('classId'),
    className: t.exposeString('className', { nullable: true }),
    corridorId: t.exposeString('corridorId'),
    intervalSeconds: t.exposeInt('intervalSeconds'),
    drawMethod: t.expose('drawMethod', { type: DrawMethodRef }),
    firstStart: t.expose('firstStart', { type: 'DateTime', nullable: true }),
    windowFrom: t.expose('windowFrom', { type: 'DateTime', nullable: true }),
    windowTo: t.expose('windowTo', { type: 'DateTime', nullable: true }),
    vacantSlotsBefore: t.exposeInt('vacantSlotsBefore'),
    vacantSlotsAfter: t.exposeInt('vacantSlotsAfter'),
    firstControl: t.exposeString('firstControl', {
      nullable: true,
      description:
        'Control code of the first control, or course:<id> when unknown; null when the ' +
        'course variants differ. Current course, not stored with the revision.',
    }),
  }),
});

const BlockedRangeRef = builder
  .objectRef<StartListRevisionDetail['blockedRanges'][number]>('StartListBlockedRange')
  .implement({
    fields: (t) => ({
      corridorId: t.exposeString('corridorId'),
      from: t.expose('from', { type: 'DateTime' }),
      to: t.expose('to', { type: 'DateTime' }),
      reason: t.exposeString('reason', { nullable: true }),
    }),
  });

const StartRef = builder.objectRef<StartListStart>('StartListStart').implement({
  fields: (t) => ({
    competitorId: t.exposeInt('competitorId'),
    classId: t.exposeInt('classId'),
    corridorId: t.exposeString('corridorId'),
    startTime: t.expose('startTime', { type: 'DateTime' }),
    bibNumber: t.exposeInt('bibNumber', { nullable: true }),
    pinned: t.exposeBoolean('pinned'),
    firstname: t.exposeString('firstname', {
      nullable: true,
      description: 'Current name; null when the competitor is no longer entered.',
    }),
    lastname: t.exposeString('lastname', { nullable: true }),
    organisation: t.exposeString('organisation', { nullable: true }),
    organisationId: t.exposeInt('organisationId', { nullable: true }),
  }),
});

const VacancyRef = builder
  .objectRef<StartListRevisionDetail['vacancies'][number]>('StartListVacancy')
  .implement({
    fields: (t) => ({
      classId: t.exposeInt('classId'),
      corridorId: t.exposeString('corridorId'),
      startTime: t.expose('startTime', { type: 'DateTime' }),
    }),
  });

const UnassignedRef = builder
  .objectRef<StartListRevisionDetail['unassigned'][number]>('StartListUnassigned')
  .implement({
    fields: (t) => ({
      competitorId: t.exposeInt('competitorId'),
      classId: t.exposeInt('classId'),
      firstname: t.exposeString('firstname'),
      lastname: t.exposeString('lastname'),
      organisation: t.exposeString('organisation', { nullable: true }),
    }),
  });

const ViolationRef = builder.objectRef<StartListViolation>('StartListViolation').implement({
  fields: (t) => ({
    code: t.exposeString('code', { description: 'Stable code; clients translate it.' }),
    strength: t.expose('strength', { type: RuleStrengthRef }),
    blocking: t.exposeBoolean('blocking'),
    ruleKey: t.exposeString('ruleKey', { nullable: true }),
    message: t.exposeString('message', { description: 'English explanation with numbers.' }),
    suggestion: t.exposeString('suggestion', { nullable: true }),
    classIds: t.exposeIntList('classIds'),
    competitorIds: t.exposeIntList('competitorIds'),
    corridorIds: t.exposeStringList('corridorIds'),
  }),
});

const SummaryRef = builder
  .objectRef<StartListRevisionSummary>('StartListRevisionSummary')
  .implement({
    description: 'One draw of the event start list without its content.',
    fields: (t) => ({
      id: t.exposeID('id'),
      eventId: t.exposeID('eventId'),
      revision: t.exposeInt('revision'),
      status: t.expose('status', { type: RevisionStatusRef }),
      seed: t.exposeString('seed'),
      rulesetId: t.exposeString('rulesetId'),
      rulesetVersion: t.exposeString('rulesetVersion'),
      competitionLevel: t.exposeString('competitionLevel', { nullable: true }),
      compliant: t.exposeBoolean('compliant', {
        description: 'No blocking finding, and OFeed fully supports the ruleset and level.',
      }),
      assignmentCount: t.exposeInt('assignmentCount'),
      vacancyCount: t.exposeInt('vacancyCount'),
      blockingCount: t.exposeInt('blockingCount'),
      warningCount: t.exposeInt('warningCount'),
      createdAt: t.expose('createdAt', { type: 'DateTime' }),
      publishedAt: t.expose('publishedAt', { type: 'DateTime', nullable: true }),
      lockedAt: t.expose('lockedAt', { type: 'DateTime', nullable: true }),
      supersededAt: t.expose('supersededAt', { type: 'DateTime', nullable: true }),
    }),
  });

const DetailRef = builder.objectRef<StartListRevisionDetail>('StartListRevision').implement({
  description: 'One draw of the event start list: configuration, starts and rule findings.',
  fields: (t) => ({
    id: t.exposeID('id'),
    summary: t.field({ type: SummaryRef, resolve: (revision) => revision }),
    contentHash: t.exposeString('contentHash', {
      description: 'Send it back when editing or publishing; START_LIST_CHANGED on a mismatch.',
    }),
    inputChanged: t.exposeBoolean('inputChanged', {
      description: 'Entries, classes or courses changed since the last validation.',
    }),
    zeroTime: t.expose('zeroTime', { type: 'DateTime' }),
    startDefinitions: t.expose('startDefinitions', { type: [StartDefinitionRef] }),
    corridors: t.expose('corridors', { type: [CorridorRef] }),
    skippedClassIds: t.exposeIntList('skippedClassIds'),
    classes: t.expose('classes', { type: [ClassConfigRef] }),
    classOrder: t.exposeIntList('classOrder'),
    firstBibNumber: t.exposeInt('firstBibNumber', { nullable: true }),
    blockedRanges: t.expose('blockedRanges', { type: [BlockedRangeRef] }),
    starts: t.expose('starts', { type: [StartRef] }),
    vacancies: t.expose('vacancies', { type: [VacancyRef] }),
    unassigned: t.expose('unassigned', {
      type: [UnassignedRef],
      description: 'Competitors of the drawn classes without a start; empty once published.',
    }),
    violations: t.expose('violations', { type: [ViolationRef] }),
  }),
});

const SetupRulesetRef = builder
  .objectRef<StartListSetup['rulesets'][number]>('StartListRuleset')
  .implement({
    fields: (t) => ({
      id: t.exposeString('id'),
      version: t.exposeString('version'),
      nameCs: t.exposeString('nameCs'),
      nameEn: t.exposeString('nameEn'),
      support: t.exposeString('support'),
      drawMethods: t.expose('drawMethods', { type: [DrawMethodRef] }),
      defaultDrawMethod: t.expose('defaultDrawMethod', { type: DrawMethodRef }),
    }),
  });

const SetupClassRef = builder
  .objectRef<StartListSetup['classes'][number]>('StartListSetupClass')
  .implement({
    fields: (t) => ({
      classId: t.exposeInt('classId'),
      className: t.exposeString('className'),
      courseId: t.exposeInt('courseId', { nullable: true }),
      courseName: t.exposeString('courseName', { nullable: true }),
      competitorCount: t.exposeInt('competitorCount'),
      startName: t.exposeString('startName', {
        description: 'Start of the class (class setting); empty for the unnamed start.',
      }),
      windowFrom: t.expose('windowFrom', { type: 'DateTime', nullable: true }),
      windowTo: t.expose('windowTo', { type: 'DateTime', nullable: true }),
    }),
  });

const StartListBlockRef = builder.enumType('StartListBlock', {
  description:
    'EXTERNAL_SOURCE: timing software owns the event. EXTERNAL_START_LIST: another application ' +
    'made the start times. NO_DATA_SOURCE: the event has no data source yet.',
  values: START_LIST_BLOCKS,
});

const SetupRef = builder.objectRef<StartListSetup>('StartListSetup').implement({
  description: 'Classes with individual start times and the rules a draw can use.',
  fields: (t) => ({
    eventId: t.exposeID('eventId'),
    zeroTime: t.expose('zeroTime', { type: 'DateTime' }),
    canPublish: t.exposeBoolean('canPublish', {
      description: 'Whether OFeed may draw and publish; see blockedBy.',
    }),
    blockedBy: t.expose('blockedBy', { type: StartListBlockRef, nullable: true }),
    rulesetId: t.exposeString('rulesetId', {
      nullable: true,
      description: 'Set when the event itself decides the ruleset.',
    }),
    competitionLevel: t.exposeString('competitionLevel', { nullable: true }),
    rulesets: t.expose('rulesets', { type: [SetupRulesetRef] }),
    classes: t.expose('classes', { type: [SetupClassRef] }),
  }),
});

// ─── Inputs ─────────────────────────────────────────────────────────────────

const CorridorInput = builder.inputType('StartListCorridorInput', {
  fields: (t) => ({
    id: t.string({ required: true }),
    name: t.string({ required: true }),
    startLocationId: t.string({ description: 'Id of the start; required when starts are given.' }),
    maxPerStart: t.int({ description: 'Most starts in one interval; omitted: unlimited.' }),
  }),
});

const StartInput = builder.inputType('StartListStartInput', {
  fields: (t) => ({
    id: t.string({ required: true }),
    name: t.string({ required: true, description: 'Start name of the classes; empty: unnamed.' }),
    firstStart: t.field({ type: 'DateTime', description: 'Omitted: the zero time.' }),
  }),
});

const ClassInput = builder.inputType('StartListClassInput', {
  fields: (t) => ({
    classId: t.int({ required: true }),
    corridorId: t.string({ required: true }),
    intervalSeconds: t.int({ required: true }),
    drawMethod: t.field({ type: DrawMethodRef, required: true }),
    firstStart: t.field({ type: 'DateTime' }),
    windowFrom: t.field({
      type: 'DateTime',
      description: 'Omitted: the class start window. Null: no window.',
    }),
    windowTo: t.field({ type: 'DateTime' }),
    vacantSlotsBefore: t.int({ defaultValue: 0 }),
    vacantSlotsAfter: t.int({ defaultValue: 0 }),
  }),
});

const PinnedStartInput = builder.inputType('StartListPinnedStartInput', {
  fields: (t) => ({
    competitorId: t.int({ required: true }),
    startTime: t.field({ type: 'DateTime', required: true }),
  }),
});

const BlockedRangeInput = builder.inputType('StartListBlockedRangeInput', {
  fields: (t) => ({
    corridorId: t.string({ required: true }),
    from: t.field({ type: 'DateTime', required: true }),
    to: t.field({ type: 'DateTime', required: true }),
    reason: t.string(),
  }),
});

const GenerateInput = builder.inputType('GenerateStartListInput', {
  fields: (t) => ({
    eventId: t.string({ required: true }),
    seed: t.string(),
    zeroTime: t.field({ type: 'DateTime', description: 'Omitted: the event date and time.' }),
    rulesetId: t.string({ description: 'Used only when the event has no ruleset.' }),
    competitionLevel: t.field({
      type: CompetitionLevelRef,
      description: 'Used only when the event has no competition level.',
    }),
    starts: t.field({
      type: [StartInput],
      defaultValue: [],
      description: 'Empty: the event has one start.',
    }),
    corridors: t.field({ type: [CorridorInput], required: true }),
    classes: t.field({ type: [ClassInput], required: true }),
    skippedClassIds: t.intList({
      defaultValue: [],
      description: 'Classes that are not drawn; their start times are left unchanged.',
    }),
    classOrder: t.intList({ defaultValue: [] }),
    firstBibNumber: t.int(),
    pinnedStarts: t.field({ type: [PinnedStartInput], defaultValue: [] }),
    blockedRanges: t.field({ type: [BlockedRangeInput], defaultValue: [] }),
  }),
});

const ChangeInput = builder.inputType('StartListChangeInput', {
  fields: (t) => ({
    competitorId: t.int({ required: true }),
    startTime: t.field({ type: 'DateTime', description: 'Null removes the start.' }),
    bibNumber: t.int({ description: 'Omitted keeps the bib of the revision.' }),
  }),
});

const revisionArgs = builder.args((t) => ({
  eventId: t.string({ required: true }),
  revision: t.int({ required: true }),
}));

// ─── Operations ─────────────────────────────────────────────────────────────

builder.queryFields((t) => ({
  startListSetup: t.field({
    type: SetupRef,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getStartListSetup(ctx.prisma, ctx.auth, args.eventId),
  }),
  startListRevisions: t.field({
    type: [SummaryRef],
    description: 'Newest first. Drafts are listed only to staff who prepare or lock start lists.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => listStartListRevisions(ctx.prisma, ctx.auth, args.eventId),
  }),
  startListRevision: t.field({
    type: DetailRef,
    args: revisionArgs,
    resolve: (_, args, ctx) => getStartListRevision(ctx.prisma, ctx.auth, args),
  }),
}));

builder.mutationFields((t) => ({
  generateStartList: t.field({
    type: DetailRef,
    description: 'Draws a new revision. Rule findings are returned in it, not as errors.',
    args: { input: t.arg({ type: GenerateInput, required: true }) },
    resolve: (_, args, ctx) => generateStartListRevision(ctx.prisma, ctx.auth, args.input),
  }),
  updateStartListRevision: t.field({
    type: DetailRef,
    description: 'Moves, swaps, adds or removes starts of an unpublished revision at once.',
    args: {
      ...revisionArgs,
      contentHash: t.arg.string({ required: true }),
      changes: t.arg({ type: [ChangeInput], required: true }),
    },
    resolve: (_, args, ctx) =>
      updateStartListRevision(ctx.prisma, ctx.auth, {
        ...args,
        changes: args.changes.map((change) => ({
          ...change,
          startTime: change.startTime ?? null,
        })),
      }),
  }),
  revalidateStartListRevision: t.field({
    type: DetailRef,
    description: 'Validates an unpublished revision against the current entries.',
    args: revisionArgs,
    resolve: (_, args, ctx) => revalidateStartListRevision(ctx.prisma, ctx.auth, args),
  }),
  publishStartListRevision: t.field({
    type: DetailRef,
    description:
      'Writes the start times and vacant slots. Refused as a whole with START_LIST_BLOCKED, ' +
      'START_LIST_CHANGED, START_LIST_OUTDATED, START_LIST_LOCKED, START_LIST_EVENT_STARTED, ' +
      'START_LIST_RESERVATIONS, START_LIST_BIB_CONFLICT, ' +
      'START_LIST_EXTERNAL or DATA_SOURCE_MISMATCH.',
    args: {
      ...revisionArgs,
      contentHash: t.arg.string({ required: true }),
      replaceLocked: t.arg.boolean({ defaultValue: false }),
    },
    resolve: (_, args, ctx) => publishStartListRevision(ctx.prisma, ctx.auth, args),
  }),
  lockStartListRevision: t.field({
    type: DetailRef,
    description: 'Freezes the published start times against changes by the race office.',
    args: revisionArgs,
    resolve: (_, args, ctx) => lockStartListRevision(ctx.prisma, ctx.auth, args),
  }),
}));
