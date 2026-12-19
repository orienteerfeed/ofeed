import { gql } from '@apollo/client';

import type { EventManageViewer } from '@/lib/event-manage-nav';
import PATHNAMES from '@/lib/paths/pathnames';

export const EVENT_TASK_PHASES = [
  'SETUP',
  'BEFORE_EVENT',
  'AFTER_EVENT',
] as const;
export type EventTaskPhase = (typeof EVENT_TASK_PHASES)[number];

export type EventTaskKey =
  | 'DETAILS'
  | 'DATA_SOURCE'
  | 'CONNECTION'
  | 'ORIS_SYNC'
  | 'CLASSES'
  | 'ENTRY_WINDOW'
  | 'PAYMENT_METHODS'
  | 'PUBLISH'
  | 'TEAM'
  | 'COURSES'
  | 'ENTRY_ORDERS'
  | 'START_LIST'
  | 'OUTSTANDING_PAYMENTS'
  | 'FIRST_TRANSFER'
  | 'DEVICES'
  | 'OFFICIAL_RESULTS';

export interface EventTask {
  key: EventTaskKey;
  phase: EventTaskPhase;
  done: boolean;
  optional: boolean;
  dueAt: string | null;
  completed: number | null;
  total: number | null;
  /** Another application makes it, so it cannot be done in OFeed. */
  external: boolean;
  /** Waits for data from the data source; not a failure, never overdue. */
  awaitingExternal: boolean;
}

export interface EventMilestone {
  key: 'ENTRIES_OPEN' | 'ENTRIES_CLOSE' | 'EVENT_START';
  at: string;
}

export interface EventOverview {
  eventId: string;
  generatedAt: string;
  timezone: string;
  tasks: EventTask[];
  milestones: EventMilestone[];
}

export interface EventOverviewData {
  eventOverview: EventOverview;
}

export const EVENT_OVERVIEW = gql`
  query EventOverview($eventId: String!) {
    eventOverview(eventId: $eventId) {
      eventId
      generatedAt
      timezone
      tasks {
        key
        phase
        done
        optional
        dueAt
        completed
        total
        external
        awaitingExternal
      }
      milestones {
        key
        at
      }
    }
  }
`;

export interface TaskTarget {
  to: string;
  params: { eventId: string };
  search?: Record<string, string>;
}

const SETTINGS_TAB: Partial<Record<EventTaskKey, string>> = {
  DETAILS: 'general',
  PUBLISH: 'general',
  OFFICIAL_RESULTS: 'general',
  CLASSES: 'classes',
  COURSES: 'files',
  ENTRY_WINDOW: 'services',
  PAYMENT_METHODS: 'services',
};

/** Page where the task is done; null when the user cannot open it. */
export function taskTarget(
  key: EventTaskKey,
  eventId: string,
  { owner, can }: EventManageViewer
): TaskTarget | null {
  const settings = (tab: string): TaskTarget => ({
    ...PATHNAMES.eventSettings(eventId),
    search: { tab },
  });
  switch (key) {
    case 'DATA_SOURCE':
    case 'CONNECTION':
    case 'FIRST_TRANSFER':
      return owner || can('event.integrations.manage')
        ? settings('source')
        : null;
    case 'ORIS_SYNC':
      return owner || can('event.integrations.manage')
        ? settings('sync')
        : null;
    case 'TEAM':
      return owner || can('event.members.manage') ? settings('team') : null;
    case 'START_LIST':
      return owner || can('startlist.read')
        ? PATHNAMES.eventStartList(eventId)
        : null;
    case 'DEVICES':
      return owner ? PATHNAMES.eventDeviceInsight(eventId) : null;
    case 'ENTRY_ORDERS':
      return owner ? PATHNAMES.eventEntries(eventId) : null;
    case 'OUTSTANDING_PAYMENTS':
      return owner || (can('payments.read') && can('reports.print'))
        ? {
            ...PATHNAMES.eventReports(eventId),
            search: { report: 'payments' },
          }
        : null;
    default: {
      const tab = SETTINGS_TAB[key];
      // Co-owners open the owner tabs of the settings too.
      return tab && (owner || can('event.ownership.transfer'))
        ? settings(tab)
        : null;
    }
  }
}

/** Optional tasks and tasks waiting for the data source never become overdue. */
export function isOverdue(task: EventTask, now: Date): boolean {
  return (
    !task.done &&
    !task.optional &&
    !task.awaitingExternal &&
    task.dueAt !== null &&
    new Date(task.dueAt) < now
  );
}

export type TimelineItem =
  | { type: 'milestone'; at: Date; milestone: EventMilestone }
  | { type: 'task'; at: Date; task: EventTask }
  | { type: 'now'; at: Date };

/** Dates of the event, open tasks by their deadline and the present moment. */
export function buildTimeline(
  overview: EventOverview,
  now: Date
): TimelineItem[] {
  const items: TimelineItem[] = [
    ...overview.milestones.map(milestone => ({
      type: 'milestone' as const,
      at: new Date(milestone.at),
      milestone,
    })),
    ...overview.tasks.flatMap(task =>
      task.done || task.dueAt === null
        ? []
        : [{ type: 'task' as const, at: new Date(task.dueAt), task }]
    ),
    { type: 'now', at: now },
  ];
  return items.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Whole calendar days from `now` to `at` in the time zone of the event. */
export function daysUntil(at: Date, now: Date, timeZone: string): number {
  const day = (date: Date) =>
    Date.parse(
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date)
    );
  return Math.round((day(at) - day(now)) / 86_400_000);
}

/**
 * The recommended next step: the first open required task the organizer can
 * do now (not one that waits for the data source or another application).
 */
export function nextTask(overview: EventOverview): EventTask | null {
  return (
    overview.tasks.find(
      task =>
        !task.done && !task.optional && !task.awaitingExternal && !task.external
    ) ?? null
  );
}

/** Setup tasks (phase SETUP) and the first transfer, for the guided setup. */
export function setupProgress(overview: EventOverview): {
  done: number;
  total: number;
} {
  const required = overview.tasks.filter(
    task => !task.optional && task.phase === 'SETUP'
  );
  return {
    done: required.filter(task => task.done).length,
    total: required.length,
  };
}
