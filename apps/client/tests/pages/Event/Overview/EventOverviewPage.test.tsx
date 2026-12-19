import { MockedProvider } from '@apollo/client/testing/react';
import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { translate } from '../../../utils/translate';

const state = vi.hoisted(() => ({
  owner: true,
  permissions: [] as string[],
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: translate, i18n: { language: 'en' } }),
}));
vi.mock('@/hooks/useEvent', () => ({
  useEvent: () => ({ event: { name: 'Race', authorId: 1 } }),
}));
vi.mock('@/hooks/useEventManageViewer', () => ({
  useEventManageViewer: () => ({
    owner: state.owner,
    can: (permission: string) => state.permissions.includes(permission),
  }),
}));
vi.mock('@/templates/EventManageLayout', () => ({
  EventManageLayout: ({
    active,
    children,
  }: {
    active: string;
    children: ReactNode;
  }) => <main data-section={active}>{children}</main>,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    search,
    className,
    children,
  }: {
    to: string;
    params: { eventId: string };
    search?: Record<string, string>;
    className?: string;
    children: ReactNode;
  }) => (
    <a
      className={className}
      href={`${to.replace('$eventId', params.eventId)}${search ? `?${new URLSearchParams(search)}` : ''}`}
    >
      {children}
    </a>
  ),
}));

import {
  buildTimeline,
  daysUntil,
  EVENT_OVERVIEW,
  isOverdue,
  taskTarget,
  type EventOverview,
  type EventTask,
} from '@/pages/Event/Overview/event-overview';
import { EventOverviewPage } from '@/pages/Event/Overview/EventOverviewPage';

const task = (overrides: Partial<EventTask>): EventTask => ({
  key: 'CLASSES',
  phase: 'SETUP',
  done: false,
  optional: false,
  dueAt: '2026-12-10T09:00:00.000Z',
  completed: null,
  total: null,
  external: false,
  awaitingExternal: false,
  ...overrides,
});
const overview: EventOverview = {
  eventId: 'race',
  generatedAt: '2026-12-16T08:00:00.000Z',
  timezone: 'Europe/Prague',
  tasks: [
    task({ key: 'DETAILS', done: true }),
    task({ key: 'CLASSES' }),
    task({ key: 'TEAM', phase: 'BEFORE_EVENT', optional: true }),
    task({
      key: 'START_LIST',
      phase: 'BEFORE_EVENT',
      dueAt: '2026-12-18T09:00:00.000Z',
      completed: 4,
      total: 10,
    }),
  ],
  milestones: [
    { key: 'ENTRIES_CLOSE', at: '2026-12-15T22:59:00.000Z' },
    { key: 'EVENT_START', at: '2026-12-20T09:00:00.000Z' },
  ],
};
const show = (result: object) =>
  render(
    <MockedProvider
      mocks={[
        {
          request: { query: EVENT_OVERVIEW, variables: { eventId: 'race' } },
          ...result,
        },
      ]}
    >
      <EventOverviewPage eventId="race" />
    </MockedProvider>
  );

beforeEach(() => {
  state.owner = true;
  state.permissions = [];
});

describe('EventOverviewPage', () => {
  it('shows progress of required steps and links open ones', async () => {
    show({ result: { data: { eventOverview: overview } } });
    expect(
      await screen.findByText('1 of 3 required steps done')
    ).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '1'
    );
    const startList = screen.getByRole('link', { name: /Draw and publish/ });
    expect(startList).toHaveAttribute('href', '/events/race/manage/start-list');
    expect(startList).toHaveTextContent('4/10');
    const classes = screen.getByRole('link', { name: /Create or import/ });
    expect(classes).toHaveAttribute(
      'href',
      '/events/race/manage/settings?tab=classes'
    );
    expect(
      within(classes).getByRole('img', { name: 'Overdue' })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Start .*December 20, 2026.*in 4 days/)
    ).toBeInTheDocument();
  });

  it('does not offer a draw when another application makes the start list', async () => {
    const tasks = overview.tasks.map(item =>
      item.key === 'START_LIST' ? { ...item, external: true } : item
    );
    show({ result: { data: { eventOverview: { ...overview, tasks } } } });
    const startList = await screen.findByRole('link', {
      name: /comes from another application/,
    });
    expect(startList).toHaveTextContent('4/10');
    expect(screen.queryByText(/Draw and publish/)).not.toBeInTheDocument();
  });

  it('orders the timeline and leaves finished steps out', async () => {
    show({ result: { data: { eventOverview: overview } } });
    const heading = await screen.findByRole('heading', {
      name: 'What to do and when',
    });
    const list = heading.closest('[data-slot=card]') ?? document.body;
    const rows = within(list as HTMLElement)
      .getAllByRole('listitem')
      .map(row => row.querySelector('p')?.textContent)
      .filter(Boolean);
    expect(rows).toEqual([
      'Classes',
      'Event team',
      'Entries close',
      'Today',
      'Start list',
      'First start',
    ]);
  });

  it('shows the time of the device check and links the device status', async () => {
    const devices = task({
      key: 'DEVICES',
      phase: 'BEFORE_EVENT',
      dueAt: '2026-12-20T08:30:00.000Z',
      completed: 2,
      total: 3,
    });
    const tasks = [...overview.tasks, devices];
    show({ result: { data: { eventOverview: { ...overview, tasks } } } });
    const link = await screen.findByRole('link', { name: /Device check/ });
    expect(link).toHaveAttribute(
      'href',
      '/events/race/manage/insights/devices'
    );
    expect(link).toHaveTextContent('2/3');
    expect(screen.getAllByText(/12\/20\/2026, 9:30/)).toHaveLength(2);
  });

  it('explains the device check of an event without devices', async () => {
    const tasks = [
      task({ key: 'DEVICES', optional: true, completed: 0, total: 0 }),
      ...overview.tasks,
    ];
    show({ result: { data: { eventOverview: { ...overview, tasks } } } });
    expect(await screen.findByText(/has no devices yet/)).toBeInTheDocument();
  });

  it('keeps the navigation when the overview fails', async () => {
    show({ error: new Error('offline') });
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entries' })).toHaveAttribute(
      'href',
      '/events/race/entries'
    );
  });

  it('shows staff steps without links they cannot open', async () => {
    state.owner = false;
    state.permissions = ['event.read', 'timing.readout'];
    show({ result: { data: { eventOverview: overview } } });
    expect(await screen.findByText(/Create or import/)).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Create or import/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Readout' })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Entries' })
    ).not.toBeInTheDocument();
  });
});

describe('event overview helpers', () => {
  const now = new Date(overview.generatedAt);

  it('never marks optional or finished steps overdue', () => {
    expect(isOverdue(task({}), now)).toBe(true);
    expect(isOverdue(task({ optional: true }), now)).toBe(false);
    expect(isOverdue(task({ done: true }), now)).toBe(false);
    expect(isOverdue(task({ dueAt: null }), now)).toBe(false);
  });

  it('counts days in the time zone of the event', () => {
    const late = new Date('2026-12-16T23:30:00Z');
    expect(daysUntil(new Date('2026-12-17T09:00:00Z'), late, 'UTC')).toBe(1);
    expect(
      daysUntil(new Date('2026-12-17T09:00:00Z'), late, 'Europe/Prague')
    ).toBe(0);
  });

  it('puts now between past and future dates', () => {
    expect(
      buildTimeline(overview, now).findIndex(item => item.type === 'now')
    ).toBe(3);
  });

  it('opens settings tabs for co-owners and reports for payments', () => {
    const viewer = (...permissions: string[]) => ({
      owner: false,
      can: (permission: string) => permissions.includes(permission),
    });
    expect(taskTarget('PUBLISH', 'race', viewer())).toBeNull();
    expect(
      taskTarget('PUBLISH', 'race', viewer('event.ownership.transfer'))?.search
    ).toEqual({ tab: 'general' });
    expect(
      taskTarget(
        'OUTSTANDING_PAYMENTS',
        'race',
        viewer('payments.read', 'reports.print')
      )?.search
    ).toEqual({ report: 'payments' });
  });
});
