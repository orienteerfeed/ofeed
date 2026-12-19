import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  readChecklistHidden,
  writeChecklistHidden,
} from '@/pages/Event/Overview/checklist-visibility';
import {
  isOverdue,
  nextTask,
  taskTarget,
  type EventOverview,
  type EventTask,
} from '@/pages/Event/Overview/event-overview';

const task = (overrides: Partial<EventTask>): EventTask => ({
  key: 'CLASSES',
  phase: 'SETUP',
  done: false,
  optional: false,
  dueAt: '2026-12-01T00:00:00Z',
  completed: null,
  total: null,
  external: false,
  awaitingExternal: false,
  ...overrides,
});

const overview = (tasks: EventTask[]): EventOverview => ({
  eventId: 'e',
  generatedAt: '2026-12-19T10:00:00Z',
  timezone: 'UTC',
  tasks,
  milestones: [],
});

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('overview helpers', () => {
  it('never marks a task waiting for the data source as overdue', () => {
    const now = new Date('2026-12-19T10:00:00Z');
    expect(isOverdue(task({}), now)).toBe(true);
    expect(isOverdue(task({ awaitingExternal: true }), now)).toBe(false);
  });

  it('recommends the first task the organizer can do now', () => {
    expect(
      nextTask(
        overview([
          task({ key: 'DATA_SOURCE', done: true }),
          task({ key: 'FIRST_TRANSFER', awaitingExternal: true }),
          task({ key: 'TEAM', optional: true }),
          task({ key: 'PUBLISH' }),
        ])
      )?.key
    ).toBe('PUBLISH');
    expect(nextTask(overview([task({ done: true })]))).toBeNull();
  });

  it('links the connection tasks to the data source tab', () => {
    const viewer = { owner: true, can: () => false };
    expect(taskTarget('CONNECTION', 'e', viewer)?.search).toEqual({
      tab: 'source',
    });
    expect(taskTarget('FIRST_TRANSFER', 'e', viewer)?.search).toEqual({
      tab: 'source',
    });
    expect(taskTarget('ORIS_SYNC', 'e', viewer)?.search).toEqual({
      tab: 'sync',
    });
    expect(
      taskTarget('CONNECTION', 'e', { owner: false, can: () => false })
    ).toBeNull();
  });
});

describe('checklist visibility', () => {
  it('stores the preference per event', () => {
    expect(readChecklistHidden('a')).toBe(false);
    writeChecklistHidden('a', true);
    expect(readChecklistHidden('a')).toBe(true);
    expect(readChecklistHidden('b')).toBe(false);
    expect(window.localStorage.getItem('ofeed:setup-checklist-hidden:a')).toBe(
      '1'
    );
    writeChecklistHidden('a', false);
    expect(readChecklistHidden('a')).toBe(false);
  });

  it('falls back to visible when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(readChecklistHidden('a')).toBe(false);
  });
});
