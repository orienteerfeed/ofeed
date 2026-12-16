import { builder } from '../../graphql/builder.js';
import {
  EVENT_REPORT_TYPES,
  ON_COURSE_REASONS,
  getEventReport,
  type EventReport,
  type EventReportClass,
  type EventReportCompetitor,
  type EventReportPayment,
  type EventReportVacancy,
} from './event-report.service.js';

const ReportTypeRef = builder.enumType('EventReportType', { values: EVENT_REPORT_TYPES });
const OnCourseReasonRef = builder.enumType('EventReportOnCourseReason', {
  description:
    'STARTED: punch, split or status Active. EXPECTED: the start time passed. ' +
    'UNKNOWN_START: no start time is recorded.',
  values: ON_COURSE_REASONS,
});

const ClassRef = builder.objectRef<EventReportClass>('EventReportClass').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    name: t.exposeString('name'),
    length: t.exposeInt('length', { nullable: true }),
    climb: t.exposeInt('climb', { nullable: true }),
    controlsCount: t.exposeInt('controlsCount', { nullable: true }),
    resultListMode: t.exposeString('resultListMode', { nullable: true }),
    startPlace: t.exposeString('startPlace', { nullable: true }),
    teams: t.exposeBoolean('teams'),
    controls: t.exposeStringList('controls', {
      description: 'Codes of the one course everybody runs; empty without one.',
    }),
  }),
});

const SplitRef = builder
  .objectRef<EventReportCompetitor['splits'][number]>('EventReportSplit')
  .implement({
    fields: (t) => ({
      controlCode: t.exposeString('controlCode'),
      timeSeconds: t.exposeInt('timeSeconds', { nullable: true }),
    }),
  });

const CompetitorRef = builder.objectRef<EventReportCompetitor>('EventReportCompetitor').implement({
  fields: (t) => ({
    id: t.exposeInt('id'),
    classId: t.exposeInt('classId'),
    firstname: t.exposeString('firstname'),
    lastname: t.exposeString('lastname'),
    organisation: t.exposeString('organisation', { nullable: true }),
    registration: t.exposeString('registration'),
    card: t.exposeInt('card', { nullable: true }),
    bibNumber: t.exposeInt('bibNumber', { nullable: true }),
    startTime: t.expose('startTime', { type: 'DateTime', nullable: true }),
    team: t.exposeString('team', { nullable: true }),
    leg: t.exposeInt('leg', { nullable: true }),
    status: t.exposeString('status'),
    timeSeconds: t.exposeInt('timeSeconds', { nullable: true }),
    rank: t.exposeInt('rank', { nullable: true }),
    timeBehindSeconds: t.exposeInt('timeBehindSeconds', { nullable: true }),
    splits: t.expose('splits', { type: [SplitRef] }),
    onCourse: t.expose('onCourse', { type: OnCourseReasonRef, nullable: true }),
    lastControl: t.exposeString('lastControl', { nullable: true }),
  }),
});

const VacancyRef = builder.objectRef<EventReportVacancy>('EventReportVacancy').implement({
  description: 'A start slot of a class that nobody holds.',
  fields: (t) => ({
    classId: t.exposeInt('classId'),
    startTime: t.expose('startTime', { type: 'DateTime' }),
  }),
});

const PaymentRef = builder.objectRef<EventReportPayment>('EventReportPayment').implement({
  description: 'Open order with its balance in minor units; no contact e-mail or payer details.',
  fields: (t) => ({
    entryId: t.exposeID('entryId'),
    paymentReference: t.exposeString('paymentReference'),
    contactFirstname: t.exposeString('contactFirstname'),
    contactLastname: t.exposeString('contactLastname'),
    currency: t.exposeString('currency'),
    totalMinor: t.exposeInt('totalMinor'),
    receivedMinor: t.exposeInt('receivedMinor'),
    outstandingMinor: t.exposeInt('outstandingMinor'),
    competitors: t.exposeStringList('competitors'),
  }),
});

const ReportRef = builder.objectRef<EventReport>('EventReport').implement({
  description: 'Rows of one organizer report; lists the report does not use are empty.',
  fields: (t) => ({
    type: t.expose('type', { type: ReportTypeRef }),
    generatedAt: t.expose('generatedAt', { type: 'DateTime' }),
    timezone: t.exposeString('timezone'),
    zeroTime: t.expose('zeroTime', {
      type: 'DateTime',
      description: 'Start 00: of the published start list, otherwise the event date and time.',
    }),
    resultsOfficialAt: t.expose('resultsOfficialAt', { type: 'DateTime', nullable: true }),
    classes: t.expose('classes', { type: [ClassRef] }),
    competitors: t.expose('competitors', { type: [CompetitorRef] }),
    vacancies: t.expose('vacancies', {
      type: [VacancyRef],
      description: 'Vacant start slots; only the start list report fills them.',
    }),
    payments: t.expose('payments', { type: [PaymentRef] }),
  }),
});

builder.queryField('eventReport', (t) =>
  t.field({
    type: ReportRef,
    description: 'Needs reports.print and the read permission of the reported data.',
    args: {
      eventId: t.arg.string({ required: true }),
      type: t.arg({ type: ReportTypeRef, required: true }),
    },
    resolve: (_, args, ctx) =>
      getEventReport(ctx.prisma, ctx.auth, { eventId: args.eventId, type: args.type }),
  }),
);
