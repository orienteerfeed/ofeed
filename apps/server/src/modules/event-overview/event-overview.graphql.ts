import { builder } from '../../graphql/builder.js';
import {
  EVENT_MILESTONES,
  EVENT_TASKS,
  EVENT_TASK_PHASES,
  getEventOverview,
  type EventMilestone,
  type EventOverview,
  type EventTask,
} from './event-overview.service.js';
import {
  getEventSourceConnection,
  type EventSourceConnection,
  type ReceivedPayload,
} from './event-source-connection.service.js';

const TaskKeyRef = builder.enumType('EventTaskKey', { values: EVENT_TASKS });
const TaskPhaseRef = builder.enumType('EventTaskPhase', { values: EVENT_TASK_PHASES });
const MilestoneKeyRef = builder.enumType('EventMilestoneKey', { values: EVENT_MILESTONES });

const TaskRef = builder.objectRef<EventTask>('EventTask').implement({
  description: 'One item of the preparation checklist, derived from the event data.',
  fields: (t) => ({
    key: t.expose('key', { type: TaskKeyRef }),
    phase: t.expose('phase', { type: TaskPhaseRef }),
    done: t.exposeBoolean('done'),
    optional: t.exposeBoolean('optional', { description: 'The event can run without it.' }),
    dueAt: t.expose('dueAt', {
      type: 'DateTime',
      nullable: true,
      description: 'Recommended deadline; not taken from the competition rules.',
    }),
    completed: t.exposeInt('completed', { nullable: true }),
    total: t.exposeInt('total', { nullable: true }),
    external: t.exposeBoolean('external', {
      description: 'Another application makes it, so it cannot be done in OFeed.',
    }),
    awaitingExternal: t.exposeBoolean('awaitingExternal', {
      description:
        'Waits for data from the event data source (timing software, ORIS); not a failure, never overdue.',
    }),
  }),
});

const MilestoneRef = builder.objectRef<EventMilestone>('EventMilestone').implement({
  fields: (t) => ({
    key: t.expose('key', { type: MilestoneKeyRef }),
    at: t.expose('at', { type: 'DateTime' }),
  }),
});

const OverviewRef = builder.objectRef<EventOverview>('EventOverview').implement({
  fields: (t) => ({
    eventId: t.exposeString('eventId'),
    generatedAt: t.expose('generatedAt', { type: 'DateTime' }),
    timezone: t.exposeString('timezone'),
    tasks: t.expose('tasks', { type: [TaskRef] }),
    milestones: t.expose('milestones', { type: [MilestoneRef] }),
  }),
});

builder.queryField('eventOverview', (t) =>
  t.field({
    type: OverviewRef,
    description:
      'Needs event.read. Tasks about orders and payments need entries.read and payments.read.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getEventOverview(ctx.prisma, ctx.auth, args.eventId),
  }),
);

const ReceivedPayloadRef = builder.objectRef<ReceivedPayload>('EventReceivedPayload').implement({
  description: 'A document type the event received through its data source channel.',
  fields: (t) => ({
    sourceType: t.exposeString('sourceType'),
    payloadType: t.exposeString('payloadType'),
    lastSuccessfulImportAt: t.expose('lastSuccessfulImportAt', {
      type: 'DateTime',
      nullable: true,
    }),
    successCount: t.exposeInt('successCount'),
  }),
});

const ConnectionRef = builder.objectRef<EventSourceConnection>('EventSourceConnection').implement({
  description:
    'Evidence of how competition data reach the event: credentials, received documents and counts. ' +
    'Never the event password and no personal data.',
  fields: (t) => ({
    eventId: t.exposeString('eventId'),
    source: t.exposeString('source', { nullable: true }),
    connection: t.exposeString('connection', { nullable: true }),
    credentialsConfigured: t.exposeBoolean('credentialsConfigured'),
    credentialsExpireAt: t.expose('credentialsExpireAt', { type: 'DateTime', nullable: true }),
    meosBindingConfigured: t.exposeBoolean('meosBindingConfigured'),
    received: t.expose('received', { type: [ReceivedPayloadRef] }),
    lastReceivedAt: t.expose('lastReceivedAt', { type: 'DateTime', nullable: true }),
    lastPayloadType: t.exposeString('lastPayloadType', { nullable: true }),
    lastSyncAt: t.expose('lastSyncAt', { type: 'DateTime', nullable: true }),
    classes: t.exposeInt('classes'),
    competitors: t.exposeInt('competitors'),
    competitorsWithResult: t.exposeInt('competitorsWithResult'),
  }),
});

builder.queryField('eventSourceConnection', (t) =>
  t.field({
    type: ConnectionRef,
    description: 'Needs event.read.',
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getEventSourceConnection(ctx.prisma, ctx.auth, args.eventId),
  }),
);
