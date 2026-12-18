import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { adminEvent, adminUser } from './admin-test-support';

const mocks = vi.hoisted(() => ({
  dashboard: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates', async () => ({
  AdminPageLayout: (await import('./admin-test-support')).AdminPageLayoutStub,
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  Link: (await import('./admin-test-support')).LinkStub,
}));
vi.mock('@/pages/Admin/admin.hooks', () => ({
  useAdminDashboardQuery: mocks.dashboard,
}));
vi.mock('recharts', () => ({
  AreaChart: ({ children }: { children: ReactNode }) => (
    <div data-testid="activity-chart">{children}</div>
  ),
  Area: ({ name }: { name: string }) => <span>{name}</span>,
  CartesianGrid: () => null,
  Legend: () => null,
  XAxis: ({ tickFormatter }: { tickFormatter: (value: string) => string }) => (
    <span>{tickFormatter('2026-03-01T00:00:00.000Z')}</span>
  ),
  YAxis: () => null,
  Tooltip: ({
    formatter,
    labelFormatter,
  }: {
    formatter: (
      value: unknown,
      name: string,
      item: { dataKey: string }
    ) => [number, string];
    labelFormatter: (label: string) => string;
  }) => (
    <span>
      {formatter(3, 'users', { dataKey: 'usersCreated' }).join(':')}|
      {formatter('4', 'events', { dataKey: 'eventsCreated' }).join(':')}|
      {labelFormatter('2026-04-01T00:00:00.000Z')}
    </span>
  ),
}));

import { AdminDashboardPage } from '@/pages/Admin/AdminDashboardPage';

const dashboard = {
  summary: {
    totalUsers: 1234,
    activeUsers: 1000,
    adminUsers: 3,
    totalEvents: 56,
    publishedEvents: 40,
    rankingEvents: 12,
    upcomingEvents: 7,
  },
  monthlyActivity: [
    { monthStart: '2026-03-01', usersCreated: 3, eventsCreated: 4 },
  ],
  recentUsers: [adminUser(), adminUser({ id: 3, role: 'USER' })],
  recentEvents: [
    adminEvent(),
    adminEvent({
      id: 'evt-2',
      name: 'Night O',
      organizer: null,
      authorName: null,
      published: false,
      ranking: false,
    }),
  ],
};

const rectSpy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');

beforeEach(() => {
  rectSpy.mockReturnValue({
    width: 640,
    height: 320,
  } as DOMRect);
});
afterEach(() => {
  vi.clearAllMocks();
});

describe('AdminDashboardPage', () => {
  it('shows summary cards, the activity chart and recent tables', () => {
    mocks.dashboard.mockReturnValue({
      data: dashboard,
      isLoading: false,
      error: null,
    });
    render(<AdminDashboardPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Admin.Dashboard.Title',
      })
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/^1\D?234$/, { normalizer: s => s.trim() }).length
    ).toBeGreaterThan(0);
    expect(screen.getByTestId('activity-chart')).toHaveTextContent(
      '3:Pages.Admin.Dashboard.ChartUsersSeries'
    );
    expect(screen.getByTestId('activity-chart')).toHaveTextContent(
      '4:Pages.Admin.Dashboard.ChartEventsSeries'
    );
    expect(screen.getAllByText('Jana Kralova')).toHaveLength(2);

    const table = screen.getByRole('table');
    expect(
      within(table).getByRole('link', { name: 'Sprint Cup' })
    ).toHaveAttribute('href', '/events/evt-1');
    expect(within(table).getByText('Night O')).toBeInTheDocument();
    expect(within(table).getAllByText('Pages.Admin.Table.Yes')).toHaveLength(2);
    expect(within(table).getAllByText('Pages.Admin.Table.No')).toHaveLength(2);
  });

  it('shows loading placeholders while data loads', () => {
    mocks.dashboard.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    });
    render(<AdminDashboardPage />);

    expect(
      screen.getAllByText('Organisms.AppDataTable.Loading').length
    ).toBeGreaterThan(0);
    expect(screen.queryByTestId('activity-chart')).not.toBeInTheDocument();
  });

  it('reports a load error and empty lists', () => {
    mocks.dashboard.mockReturnValue({
      data: {
        ...dashboard,
        recentUsers: [],
        recentEvents: [],
      },
      isLoading: false,
      error: new Error('Dashboard down'),
    });
    render(<AdminDashboardPage />);

    expect(
      screen.getByText('Pages.Admin.Dashboard.ErrorTitle')
    ).toBeInTheDocument();
    expect(screen.getByText('Dashboard down')).toBeInTheDocument();
    expect(
      screen.getAllByText('Pages.Admin.Table.Empty').length
    ).toBeGreaterThan(0);
  });

  it('stringifies non-Error failures', () => {
    mocks.dashboard.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: 'plain failure',
    });
    render(<AdminDashboardPage />);
    expect(screen.getByText('plain failure')).toBeInTheDocument();
  });
});
