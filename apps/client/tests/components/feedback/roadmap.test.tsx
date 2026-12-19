import type { RoadmapMilestone, RoadmapResponse } from '@repo/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';

const mocks = vi.hoisted(() => ({ fetchRoadmap: vi.fn() }));
vi.mock('@/lib/feedback/api', () => ({ fetchRoadmap: mocks.fetchRoadmap }));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

const { RoadmapPage } = await import('@/pages/Roadmap/RoadmapPage');
const { RoadmapBoard } = await import('@/components/organisms/RoadmapBoard');
const { RoadmapMilestoneCard } =
  await import('@/components/molecules/RoadmapMilestoneCard');
const { ProgressBar } = await import('@/components/atoms/ProgressBar');
const { useRoadmap } = await import('@/hooks/useRoadmap');

const DAY = 86_400_000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();

function milestone(
  overrides: Partial<RoadmapMilestone> & Pick<RoadmapMilestone, 'id' | 'title'>
): RoadmapMilestone {
  return {
    description: null,
    state: 'open',
    dueOn: null,
    closedAt: null,
    openIssues: 1,
    closedIssues: 1,
    url: `https://github.com/orienteerfeed/ofeed/milestone/${overrides.id}`,
    ...overrides,
  };
}

const response = (
  milestones: RoadmapMilestone[],
  stale = false
): RoadmapResponse => ({
  milestones,
  fetchedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
  stale,
});

const full = response([
  milestone({
    id: 1,
    title: 'Rebranding',
    dueOn: iso(10),
    description: 'Look',
  }),
  milestone({ id: 2, title: 'Payments' }),
  milestone({
    id: 3,
    title: 'Radio',
    state: 'closed',
    closedAt: iso(-5),
    openIssues: 0,
    closedIssues: 4,
  }),
]);

function wrap(children: ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}

const setWidth = (width: number) =>
  Object.defineProperty(window, 'innerWidth', {
    value: width,
    configurable: true,
    writable: true,
  });

beforeEach(() => setWidth(1280));
afterEach(() => {
  mocks.fetchRoadmap.mockReset();
  setWidth(1024);
});

describe('ProgressBar', () => {
  it('exposes a clamped percentage', () => {
    const { rerender } = render(<ProgressBar value={0.684} label="p" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '68'
    );
    rerender(<ProgressBar value={4} label="p" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '100'
    );
    rerender(<ProgressBar value={-1} label="p" />);
    expect(screen.getByRole('progressbar')).toHaveAttribute(
      'aria-valuenow',
      '0'
    );
  });
});

describe('RoadmapMilestoneCard', () => {
  const card = (m: RoadmapMilestone, column: 'now' | 'next' | 'done') =>
    render(
      <ul>
        <RoadmapMilestoneCard milestone={m} column={column} />
      </ul>
    );

  it('shows title, description, due date, progress and a GitHub link', () => {
    card(
      milestone({
        id: 9,
        title: 'Theme',
        description: 'Written in Czech: akce',
        dueOn: '2026-12-15T08:00:00Z',
        openIssues: 8,
        closedIssues: 17,
      }),
      'now'
    );
    expect(screen.getByRole('heading', { name: 'Theme' })).toBeVisible();
    expect(screen.getByText('Written in Czech: akce')).toBeVisible();
    expect(screen.getByText(/^Due /)).toBeVisible();
    expect(screen.getByText('17 / 25 tasks')).toBeVisible();
    expect(screen.getByText('68 %')).toBeVisible();
    expect(
      screen.getByRole('link', { name: /View on GitHub/ })
    ).toHaveAttribute(
      'href',
      'https://github.com/orienteerfeed/ofeed/milestone/9'
    );
  });

  it('handles no due date, no tasks and a done milestone', () => {
    card(
      milestone({ id: 1, title: 'A', openIssues: 0, closedIssues: 0 }),
      'next'
    );
    expect(screen.getByText('No due date')).toBeVisible();
    expect(screen.getByText('No tasks yet')).toBeVisible();
    expect(screen.getByText('0 %')).toBeVisible();
  });

  it('shows the release date for done milestones', () => {
    card(
      milestone({
        id: 2,
        title: 'B',
        state: 'closed',
        closedAt: '2026-11-20T10:00:00Z',
      }),
      'done'
    );
    expect(screen.getByText(/^Released /)).toBeVisible();
  });

  it('does not render a link for a non-http URL', () => {
    card(milestone({ id: 3, title: 'C', url: 'javascript:alert(1)' }), 'now');
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('RoadmapBoard', () => {
  const columns = {
    now: [full.milestones[0] as RoadmapMilestone],
    next: [],
    done: [full.milestones[2] as RoadmapMilestone],
  };

  it('shows a loading state', () => {
    render(<RoadmapBoard columns={null} />);
    expect(
      screen.getByRole('status', { name: 'Loading roadmap' })
    ).toBeVisible();
  });

  it('shows three columns with counts and a per-column empty state', () => {
    render(<RoadmapBoard columns={columns} />);
    const now = screen.getByTestId('roadmap-column-now');
    expect(within(now).getByText('Rebranding')).toBeVisible();
    expect(
      within(screen.getByTestId('roadmap-column-done')).getByText('Radio')
    ).toBeVisible();
    expect(screen.getByTestId('roadmap-empty-next')).toHaveTextContent(
      'No upcoming milestones yet.'
    );
    expect(screen.queryByTestId('roadmap-empty-now')).toBeNull();
  });

  it('shows empty states for all columns', () => {
    render(<RoadmapBoard columns={{ now: [], next: [], done: [] }} />);
    expect(screen.getByTestId('roadmap-empty-now')).toBeVisible();
    expect(screen.getByTestId('roadmap-empty-next')).toBeVisible();
    expect(screen.getByTestId('roadmap-empty-done')).toBeVisible();
  });

  it('uses one tab per column on mobile', async () => {
    setWidth(390);
    render(<RoadmapBoard columns={columns} />);
    const tabs = await screen.findAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(screen.getByText('Rebranding')).toBeVisible();
    fireEvent.mouseDown(tabs[1] as HTMLElement);
    fireEvent.click(tabs[1] as HTMLElement);
    expect(await screen.findByTestId('roadmap-empty-next')).toBeVisible();
  });
});

describe('useRoadmap', () => {
  function Probe() {
    const { columns, isPending } = useRoadmap();
    return (
      <p data-testid="out">
        {isPending
          ? 'pending'
          : JSON.stringify(columns && Object.keys(columns))}
        {columns?.now.length}
      </p>
    );
  }

  it('groups milestones into columns', async () => {
    mocks.fetchRoadmap.mockResolvedValue(full);
    render(wrap(<Probe />));
    expect(screen.getByTestId('out')).toHaveTextContent('pending');
    expect(await screen.findByText(/"now","next","done"\]1/)).toBeVisible();
  });
});

describe('RoadmapPage', () => {
  const open = async () => {
    await renderWithRouter(wrap(<RoadmapPage />), { initialPath: '/roadmap' });
  };

  it('renders the header, fetched time, columns and calls to action', async () => {
    mocks.fetchRoadmap.mockResolvedValue(full);
    await open();
    expect(
      screen.getByRole('heading', { level: 1, name: 'What we are building' })
    ).toBeVisible();
    expect(await screen.findByText('Rebranding')).toBeVisible();
    expect(screen.getByTestId('roadmap-fetched')).toHaveTextContent(
      /Loaded from GitHub · .*min/
    );
    expect(screen.queryByTestId('roadmap-stale')).toBeNull();
    expect(
      screen.getAllByRole('link', { name: 'Report a bug' }).length
    ).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('link', { name: 'GitHub' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/milestones$/)
    );
    expect(
      screen.getByRole('heading', { name: 'Found a bug or missing something?' })
    ).toBeVisible();
  });

  it('shows the stale notice', async () => {
    mocks.fetchRoadmap.mockResolvedValue(response(full.milestones, true));
    await open();
    expect(await screen.findByTestId('roadmap-stale')).toHaveTextContent(
      'Showing the last known state'
    );
  });

  it('shows empty columns when GitHub has no milestones', async () => {
    mocks.fetchRoadmap.mockResolvedValue(response([]));
    await open();
    expect(await screen.findByTestId('roadmap-empty-now')).toBeVisible();
  });

  it('shows the error state and retries', async () => {
    mocks.fetchRoadmap.mockRejectedValue(new Error('down'));
    await open();
    // The hook retries once (default 1 s delay) before surfacing the error.
    const error = await screen.findByTestId(
      'roadmap-error',
      {},
      { timeout: 4000 }
    );
    expect(error).toHaveTextContent('The roadmap could not be loaded');
    expect(
      within(error).getByRole('link', { name: /Open milestones on GitHub/ })
    ).toBeVisible();
    mocks.fetchRoadmap.mockResolvedValue(full);
    fireEvent.click(within(error).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Rebranding')).toBeVisible();
    expect(mocks.fetchRoadmap.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
