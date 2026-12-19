import { describe, expect, it } from 'vitest';

import type {
  EventOverview,
  EventTask,
  EventTaskKey,
} from '@/pages/Event/Overview/event-overview';
import {
  firstOpenStep,
  isStepId,
  setupSteps,
} from '@/pages/Event/Setup/event-setup-steps';

const task = (
  key: EventTaskKey,
  overrides: Partial<EventTask> = {}
): EventTask => ({
  key,
  phase: 'SETUP',
  done: false,
  optional: false,
  dueAt: null,
  completed: null,
  total: null,
  external: false,
  awaitingExternal: false,
  ...overrides,
});

const overview = (tasks: EventTask[]): EventOverview => ({
  eventId: 'e',
  generatedAt: '2026-12-19T10:00:00Z',
  timezone: 'Europe/Prague',
  tasks,
  milestones: [],
});

describe('setupSteps', () => {
  it('orders QuickEvent steps and skips tasks the server did not return', () => {
    const steps = setupSteps(
      'QUICKEVENT',
      overview([
        task('PUBLISH'),
        task('FIRST_TRANSFER', {
          phase: 'BEFORE_EVENT',
          awaitingExternal: true,
        }),
        task('DATA_SOURCE', { done: true }),
        task('CONNECTION'),
        task('COURSES'),
      ])
    );
    expect(steps.map(step => step.id)).toEqual([
      'INTRO',
      'DATA_SOURCE',
      'CONNECTION',
      'FIRST_TRANSFER',
      'PUBLISH',
    ]);
    expect(firstOpenStep(steps)).toBe(2);
  });

  it('starts with the data source choice when none is set', () => {
    const steps = setupSteps(
      null,
      overview([task('DATA_SOURCE'), task('DETAILS')])
    );
    expect(steps.map(step => step.id)).toEqual(['DATA_SOURCE', 'DETAILS']);
    expect(firstOpenStep(steps)).toBe(0);
  });

  it('uses the ORIS order with synchronization', () => {
    const steps = setupSteps(
      'ORIS',
      overview([task('ORIS_SYNC'), task('START_LIST'), task('CLASSES')])
    );
    expect(steps.map(step => step.id)).toEqual([
      'INTRO',
      'ORIS_SYNC',
      'START_LIST',
    ]);
  });

  it('lands on the last step when everything is done', () => {
    const steps = setupSteps(
      'OFEED',
      overview([
        task('DATA_SOURCE', { done: true }),
        task('TEAM', { optional: true }),
      ])
    );
    expect(firstOpenStep(steps)).toBe(steps.length - 1);
  });

  it('validates step ids from the URL', () => {
    expect(isStepId('CONNECTION')).toBe(true);
    expect(isStepId('<script>')).toBe(false);
    expect(isStepId(3)).toBe(false);
  });
});
