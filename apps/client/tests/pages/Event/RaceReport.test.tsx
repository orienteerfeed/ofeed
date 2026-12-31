import type { RaceReport, RaceReportLeg } from '@repo/shared';
import { CombinedGraphQLErrors } from '@apollo/client';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MyRaceButton } from '@/pages/Event/RaceReport/MyRaceButton';
import { RaceReportPage } from '@/pages/Event/RaceReport/RaceReportPage';
import { ResultCompetitorName } from '@/pages/Event/ResultCompetitorName';
import { renderWithRouter } from '../../utils/router';

const mocks = vi.hoisted(() => ({
  query: {
    data: undefined as unknown,
    loading: false,
    error: undefined as unknown,
  },
  mine: null as number | null,
  authenticated: false,
  refetch: vi.fn(),
  options: vi.fn(),
  // Replaced by the mocked hook so a test can deliver a later poll result.
  push: null as unknown as (query: object) => void,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('@apollo/client/react', () => ({
  useQuery: (
    document: { definitions: { name: { value: string } }[] },
    options: { skip?: boolean; fetchPolicy?: string }
  ) => {
    if (document.definitions[0]!.name.value === 'MyRaceCompetitor') {
      return {
        data: options.skip ? undefined : { myRaceCompetitorId: mocks.mine },
      };
    }
    mocks.options(options);
    const [query, setQuery] = useState(mocks.query);
    mocks.push = next => setQuery(next as typeof mocks.query);
    return { ...query, refetch: mocks.refetch };
  },
}));
vi.mock('@/stores/auth', () => ({
  useIsAuthenticated: () => mocks.authenticated,
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/pages/Event/EventFavoritesProvider', () => ({
  useEventFavorites: () => ({ eventId: 'race' }),
}));
vi.mock('@/pages/Event/FavoriteCompetitorButton', () => ({
  FavoriteCompetitorButton: () => null,
}));

const leg = (index: number, over: Partial<RaceReportLeg>): RaceReportLeg => ({
  index,
  from: index === 1 ? 'S' : String(29 + index),
  to: index === 3 ? 'F' : String(30 + index),
  duration: 60,
  cumulative: 60 * index,
  legRank: 2,
  legRankCount: 8,
  best: 55,
  median: 62,
  sampleSize: 8,
  behindBest: 5,
  estimatedLoss: 0,
  lossShare: 0,
  position: 3,
  positionCount: 8,
  ...over,
});

const report: RaceReport = {
  eventId: 'race',
  eventName: 'Spring Cup',
  classId: 42,
  className: 'H21',
  competitor: {
    id: 3,
    firstname: 'Jan',
    lastname: 'Novák',
    organisation: 'SK Brno',
    status: 'OK',
  },
  result: { timeSeconds: 2556, position: 12, rankedCount: 86 },
  unavailableReason: null,
  splitsPublishAt: null,
  summary: {
    totalEstimatedLoss: 192,
    timeWithoutLosses: 2364,
    performanceIndex: 1.1,
    theoreticalBest: 2100,
    lossReason: null,
    adjustedTimeReason: null,
  },
  legs: [
    leg(1, { estimatedLoss: 0 }),
    leg(2, { estimatedLoss: 144, lossShare: 75 }),
    leg(3, { estimatedLoss: 48, lossShare: 25 }),
  ],
  topLossLegs: [2, 3],
  strongestLegs: [{ index: 1, percentFaster: 4 }],
  progressionReason: null,
  insights: [
    {
      code: 'STRONGEST_LEG',
      percent: 4,
      count: null,
      places: null,
      control: '31',
    },
  ],
  completeness: null,
  methodology: {
    units: 'seconds',
    legIdentity: '',
    reference: '',
    estimatedLoss: '',
    limitations: [],
    minReferenceSample: 3,
  },
  classCompetitors: [{ id: 3, firstname: 'Jan', lastname: 'Novák' }],
};

const renderPage = () =>
  renderWithRouter(<RaceReportPage eventId="race" competitorId={3} />);

beforeEach(() => {
  mocks.query = {
    data: { raceReport: report },
    loading: false,
    error: undefined,
  };
  mocks.mine = null;
  mocks.authenticated = false;
  mocks.refetch.mockReset();
  mocks.options.mockReset();
});

describe('RaceReportPage', () => {
  it('renders official results, estimates and legs for an anonymous visitor', async () => {
    await renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Jan Novák'
    );
    expect(screen.getByText('42:36')).toBeInTheDocument();
    expect(screen.getByText('12 / 86')).toBeInTheDocument();
    expect(screen.getByText('+3:12')).toBeInTheDocument();
    expect(screen.getByText('39:24')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(
      screen.queryByText('Pages.Event.PerformanceReport.YourResult')
    ).not.toBeInTheDocument();
    expect(mocks.options).toHaveBeenCalledWith(
      expect.objectContaining({ fetchPolicy: 'no-cache' })
    );
  });

  it('shows the details of a selected leg', async () => {
    await renderPage();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    const button = within(screen.getByRole('table')).getByRole('button', {
      name: /31 → 32/,
    });
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('+2:24');
  });

  it('marks the signed-in user’s own verified result', async () => {
    mocks.authenticated = true;
    mocks.mine = 3;
    await renderPage();
    expect(
      screen.getByText('Pages.Event.PerformanceReport.YourResult')
    ).toBeInTheDocument();
  });

  it('offers My race while another competitor is open', async () => {
    mocks.authenticated = true;
    mocks.mine = 9;
    await renderPage();
    expect(
      screen.getByRole('button', {
        name: 'Pages.Event.PerformanceReport.MyPerformance',
      })
    ).toBeInTheDocument();
  });

  it('shows a restricted publication state without analytics', async () => {
    mocks.query.data = {
      raceReport: {
        ...report,
        unavailableReason: 'SPLITS_DISABLED',
        summary: {
          ...report.summary,
          totalEstimatedLoss: null,
          timeWithoutLosses: null,
        },
        legs: [],
        insights: [],
      },
    };
    await renderPage();
    expect(
      screen.getByText('Pages.Event.PerformanceReport.Reason.SPLITS_DISABLED')
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getAllByText('—')).toHaveLength(2);
  });

  it('explains partial data instead of showing zero', async () => {
    mocks.query.data = {
      raceReport: {
        ...report,
        summary: {
          ...report.summary,
          totalEstimatedLoss: null,
          lossReason: 'INCOMPLETE_SPLITS',
        },
        legs: report.legs.map(entry => ({ ...entry, estimatedLoss: null })),
        topLossLegs: [],
      },
    };
    await renderPage();
    expect(
      screen.getAllByText(
        'Pages.Event.PerformanceReport.MetricReason.INCOMPLETE_SPLITS'
      ).length
    ).toBeGreaterThan(0);
    expect(screen.queryByText('0:00')).not.toBeInTheDocument();
  });

  it('keeps a loaded report when a poll loses the connection', async () => {
    await renderPage();
    const table = () => screen.queryByRole('table');
    act(() =>
      mocks.push({ data: undefined, loading: false, error: new Error('net') })
    );
    expect(table()).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.PerformanceReport.RefreshFailed')
    ).toBeInTheDocument();

    // An answer from the server is never masked by the retained copy.
    act(() =>
      mocks.push({
        data: undefined,
        loading: false,
        error: new CombinedGraphQLErrors({ errors: [{ message: 'no' }] }),
      })
    );
    expect(table()).not.toBeInTheDocument();
    act(() =>
      mocks.push({
        data: { raceReport: null },
        loading: false,
        error: undefined,
      })
    );
    expect(
      screen.getByText('Pages.Event.PerformanceReport.NotFound')
    ).toBeInTheDocument();
  });

  it('has loading, not-found and retryable error states', async () => {
    mocks.query = { data: undefined, loading: true, error: undefined };
    const loading = await renderPage();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Pages.Event.PerformanceReport.Loading'
    );
    loading.unmount();

    mocks.query = {
      data: { raceReport: null },
      loading: false,
      error: undefined,
    };
    const missing = await renderPage();
    expect(
      screen.getByText('Pages.Event.PerformanceReport.NotFound')
    ).toBeInTheDocument();
    missing.unmount();

    mocks.query = { data: undefined, loading: false, error: new Error('x') };
    await renderPage();
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.PerformanceReport.Retry',
      })
    );
    expect(mocks.refetch).toHaveBeenCalled();
  });
});

describe('race report entry points', () => {
  it('links a result name to the report, except for relays', async () => {
    const competitor = { id: 3, firstname: 'Jan', lastname: 'Novák' };
    const linked = await renderWithRouter(
      <ResultCompetitorName competitor={competitor} />
    );
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/events/race/performance-report/3'
    );
    linked.unmount();
    await renderWithRouter(
      <ResultCompetitorName competitor={competitor} raceReport={false} />
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows My race only for a signed-in user with an unambiguous match', async () => {
    mocks.mine = 3;
    const anonymous = await renderWithRouter(<MyRaceButton eventId="race" />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    anonymous.unmount();

    mocks.authenticated = true;
    const matched = await renderWithRouter(<MyRaceButton eventId="race" />);
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/events/race/performance-report/3'
    );
    matched.unmount();

    // Unlinked ORIS account or ambiguous identity: the server returns null.
    mocks.mine = null;
    await renderWithRouter(<MyRaceButton eventId="race" />);
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
