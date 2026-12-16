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
