import type { EventDataSourceValue } from '@repo/shared';

import type {
  EventOverview,
  EventTask,
  EventTaskKey,
} from '../Overview/event-overview';

/** The introduction step explains the source; every other step is a task. */
export type SetupStepId = 'INTRO' | EventTaskKey;

/**
 * Order of the guided setup per data source. Applicability and completion come
 * from the server's `eventOverview` tasks: a key the server does not return
 * for the event is skipped, so this list only orders.
 */
const ORDER: Record<EventDataSourceValue | 'NONE', readonly EventTaskKey[]> = {
  NONE: ['DATA_SOURCE', 'DETAILS', 'PUBLISH', 'TEAM'],
  OFEED: [
    'DATA_SOURCE',
    'DETAILS',
    'CLASSES',
    'COURSES',
    'ENTRY_WINDOW',
    'PAYMENT_METHODS',
    'START_LIST',
    'DEVICES',
    'PUBLISH',
    'TEAM',
  ],
  ORIS: [
    'DATA_SOURCE',
    'ORIS_SYNC',
    'COURSES',
    'START_LIST',
    'DEVICES',
    'PUBLISH',
    'TEAM',
  ],
  QUICKEVENT: [
    'DATA_SOURCE',
    'CONNECTION',
    'FIRST_TRANSFER',
    'CLASSES',
    'PUBLISH',
    'TEAM',
  ],
  MEOS: [
    'DATA_SOURCE',
    'CONNECTION',
    'FIRST_TRANSFER',
    'CLASSES',
    'PUBLISH',
    'TEAM',
  ],
  IOF_XML: [
    'DATA_SOURCE',
    'CONNECTION',
    'FIRST_TRANSFER',
    'CLASSES',
    'PUBLISH',
    'TEAM',
  ],
};

export interface SetupStep {
  id: SetupStepId;
  /** Null for the introduction. */
  task: EventTask | null;
}

export function setupSteps(
  source: EventDataSourceValue | null,
  overview: EventOverview
): SetupStep[] {
  const tasks = new Map(overview.tasks.map(task => [task.key, task]));
  const ordered = ORDER[source ?? 'NONE'].flatMap(key => {
    const task = tasks.get(key);
    return task ? [{ id: key, task }] : [];
  });
  return source ? [{ id: 'INTRO', task: null }, ...ordered] : ordered;
}

/** First step that still needs the organizer, else the last one. */
export function firstOpenStep(steps: readonly SetupStep[]): number {
  const index = steps.findIndex(
    step => step.task !== null && !step.task.done && !step.task.optional
  );
  return index === -1 ? Math.max(steps.length - 1, 0) : index;
}

export function isStepId(value: unknown): value is SetupStepId {
  return typeof value === 'string' && /^[A-Z_]+$/.test(value);
}
