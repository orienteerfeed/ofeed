import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { DocumentNode } from 'graphql';
import type { TFunction } from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventResultsView } from '../../../src/pages/Event/EventResultsView';
import type { LiveFeedRow } from '../../../src/pages/Event/live-feed.utils';
import type { Event } from '../../../src/types/event';

type HookResult = {
  data?: unknown;
  loading?: boolean;
  error?: Error | undefined;
};

const mocks = vi.hoisted(() => ({
  results: {} as Record<string, HookResult>,
  navigate: vi.fn(),
  favorites: { value: null as { ids: ReadonlySet<number> } | null },
  feed: {
    rows: new Map<number, unknown>(),
    highlighted: new Set<number>(),
    loading: false,
    error: undefined as Error | undefined,
  },
}));

const operationName = (query: DocumentNode): string => {
  const definition = query.definitions[0];
  return definition && 'name' in definition && definition.name
    ? definition.name.value
    : '';
};

vi.mock('@apollo/client/react', () => ({
  useQuery: (query: DocumentNode, options?: { skip?: boolean }) =>
    options?.skip
      ? { data: undefined, loading: false }
      : (mocks.results[operationName(query)] ?? { data: undefined }),
  useSubscription: (query: DocumentNode, options?: { skip?: boolean }) =>
    options?.skip
      ? { data: undefined, loading: false }
      : (mocks.results[operationName(query)] ?? { data: undefined }),
}));
vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options && 'count' in options ? `${key}:${options.count}` : key,
    i18n: { language: 'en' },
  }),
}));
vi.mock('../../../src/pages/Event/WinnerNotifications', () => ({
  WinnerNotification: () => null,
}));
vi.mock('../../../src/pages/Event/useLiveResultFeed', () => ({
  useLiveResultFeed: () => mocks.feed,
}));
vi.mock('../../../src/pages/Event/EventFavoritesProvider', () => ({
  useEventFavorites: () => mocks.favorites.value,
}));
vi.mock('../../../src/pages/Event/reactions/ReactionsProvider', () => ({
  ReactionsProvider: ({ children }: { children: ReactNode }) => children,
  useReactions: () => ({
    enabled: false,
    summaryFor: () => ({ total: 0, top: [], mine: null, highlighted: false }),
    rowProps: () => ({}),
    nameProps: () => ({}),
    openFromElement: () => undefined,
  }),
}));
vi.mock('../../../src/pages/Event/EventFavoritesView', () => ({
  EventFavoritesView: () => <div data-testid="favorites-table" />,
}));

const t = ((key: string, options?: Record<string, unknown>) =>
  options && 'count' in options
    ? `${key}:${options.count}`
    : options && 'ago' in options
      ? `${key}:${options.ago}`
      : key) as unknown as TFunction;

const iso = (offsetSeconds: number) =>
  new Date(Date.now() + offsetSeconds * 1000).toISOString();

const competitor = (
  id: number,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> => ({
  id: String(id),
  firstname: 'Jan',
  lastname: `Runner${id}`,
  registration: `REG${id}`,
  bibNumber: String(id),
  organisationId: 1,
  organisation: 'SK Praga',
  card: String(1000 + id),
  startTime: iso(-3600),
  finishTime: iso(-60),
  time: 800 + id * 10,
  rankingPoints: 1000 + id,
  countsTowardsRanking: id % 2 === 1,
  status: 'OK',
  lateStart: id === 1,
  radioSplits: [
    { controlCode: 31, time: 100 + id },
    { controlCode: 57, time: 300 + id },
  ],
  ...overrides,
});

const event = (overrides: Partial<Event> = {}): Event =>
  ({
    id: 'evt',
    name: 'Sprint',
    discipline: 'SPRINT',
    relay: false,
    ranking: true,
    country: { countryCode: 'CZ' },
    statusSummary: { primary: 'LIVE' },
    classes: [
      { id: 1, name: 'H21E', length: 3200, climb: 120, controls: 18 },
      { id: 2, name: 'D21E' },
    ],
    ...overrides,
  }) as Event;

const views = () =>
  screen.getByRole('group', { name: 'Pages.Event.Results.View.Label' });

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  window.history.replaceState(null, '', '/events/evt/results?class=H21E');
  mocks.navigate.mockReset();
  mocks.feed.rows = new Map();
  mocks.feed.highlighted = new Set();
  mocks.feed.loading = false;
  mocks.feed.error = undefined;
  mocks.results = {
    ClassRadioControlCodes: {
      data: { classRadioControlCodes: ['31', '57'] },
    },
    CompetitorsByClassUpdated: {
      loading: false,
      data: {
        competitorsByClassUpdated: [
          competitor(1),
          competitor(2),
          competitor(3, {
            status: 'Active',
            time: null,
            startTime: iso(-200),
            radioSplits: [{ controlCode: 31, time: 90 }],
          }),
          competitor(4, { status: 'Inactive', time: null, radioSplits: [] }),
          competitor(5, {
            status: 'DidNotStart',
            time: null,
            radioSplits: [],
          }),
          competitor(6, {
            status: 'Active',
            time: null,
            startTime: iso(30),
            radioSplits: [],
          }),
        ],
      },
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
  mocks.favorites.value = null;
});

describe('EventResultsView category results', () => {
  it.each([
    ['Default', true, true],
    ['Unordered', true, false],
    ['UnorderedNoTimes', false, false],
  ] as const)(
    'prints only results permitted by the %s category mode',
    (resultListMode, expectTimes, expectLoss) => {
      render(
        <EventResultsView
          t={t}
          event={event({
            classes: [{ id: 1, name: 'H21E', resultListMode }],
          })}
        />
      );

      const report = screen.getByTestId('category-print-report');
      const headers = Array.from(
        report.querySelectorAll('th'),
        cell => cell.textContent
      );
      expect(headers).toEqual([
        '#',
        'Pages.Event.Results.Relay.Name',
        'Pages.Event.Results.Relay.Club',
        ...(expectTimes
          ? [
              'Pages.Event.Results.Relay.Start',
              'Pages.Event.Results.Relay.Time',
            ]
          : ['Pages.Event.Live.Columns.Status']),
        ...(expectLoss ? ['Pages.Event.Results.Relay.Diff'] : []),
      ]);

      const finisher = within(report).getByText('Runner2 Jan').closest('tr');
      expect(finisher).not.toHaveAttribute('data-muted');
      if (expectTimes) {
        expect(finisher).toHaveTextContent(/\d{2}:\d{2}:\d{2}/); // Start
        expect(finisher).toHaveTextContent('13:40');
      } else {
        expect(finisher).toHaveTextContent('Favorites.Status.OK');
        expect(report.querySelector('tbody')).not.toHaveTextContent(
          /\d+:\d{2}/
        );
      }
      if (expectLoss) {
        expect(finisher).toHaveTextContent('+0:10');
      } else {
        expect(finisher).not.toHaveTextContent(/\+\d/);
      }
      expect(
        within(report).getByText('Favorites.Status.DidNotStart').closest('tr')
      ).toHaveAttribute('data-muted', 'true');
    }
  );

  it('renders control-code headers, radio cells, running time and ranking state', () => {
    render(<EventResultsView t={t} event={event()} />);

    const table = screen.getByRole('table');
    const headers = within(table)
      .getAllByRole('columnheader')
      .map(cell => cell.textContent);
    expect(headers).toContain('31');
    expect(headers).toContain('57');
    expect(headers.some(text => /^R\d/.test(text ?? ''))).toBe(false);

    const rows = within(table).getAllByRole('row').slice(1);
    const fastest = table.querySelectorAll(
      'td[data-col="radio"][data-fastest]'
    );
    expect(fastest).toHaveLength(2);
    for (const cell of fastest) {
      expect(cell.querySelector('[data-radio-rank]')).toHaveTextContent('(1)');
      expect(cell.querySelector('[data-radio-time]')).toHaveAttribute(
        'title',
        'Pages.Event.Results.FastestAtControl'
      );
    }

    // The running competitor shows the running clock at the next control.
    const running = rows.find(row => row.textContent?.includes('Runner3'))!;
    expect(running.querySelector('[data-running-time]')).not.toBeNull();
    expect(running).toHaveTextContent('Pages.Event.Results.Running');

    // Ranking badges carry their state in data and title, not only colour.
    expect(table.querySelector('[data-counts="true"]')).toHaveAttribute(
      'title',
      'Pages.Event.Results.Ranking.Counts'
    );
    expect(table.querySelector('[data-counts="false"]')).toHaveAttribute(
      'title',
      'Pages.Event.Results.Ranking.DoesNotCount'
    );
    expect(
      screen.getAllByRole('img', { name: 'Pages.Event.Results.LateStart' })
    ).not.toHaveLength(0);

    // Class header facts, freshness and print.
    expect(screen.getByRole('heading', { name: 'H21E' })).toBeInTheDocument();
    expect(document.querySelector('[data-results-header]')).toHaveTextContent(
      '3.2 km · 120 m · Pages.Event.Results.ControlsCount:18 · Pages.Event.Results.RunnersCount:6'
    );
    expect(document.querySelector('[data-freshness="live"]')).not.toBeNull();
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Results.Print' })
    );
    expect(print).toHaveBeenCalled();
  });

  it('switches classes from the sidebar and chips and filters categories', () => {
    render(<EventResultsView t={t} event={event()} />);
    const sidebar = screen.getByRole('navigation', {
      name: 'Pages.Event.ClassSelect.Categories',
    });
    fireEvent.change(
      within(sidebar).getByRole('searchbox', {
        name: 'Pages.Event.ClassSelect.Filter',
      }),
      { target: { value: 'zzz' } }
    );
    expect(sidebar).toHaveTextContent('Pages.Event.ClassSelect.NoMatches');
    fireEvent.change(
      within(sidebar).getByRole('searchbox', {
        name: 'Pages.Event.ClassSelect.Filter',
      }),
      { target: { value: 'd21' } }
    );
    fireEvent.click(within(sidebar).getByRole('button', { name: /D21E/ }));
    expect(
      within(sidebar).getByRole('button', { name: /D21E/ })
    ).toHaveAttribute('aria-current', 'true');

    const chips = screen.getByRole('group', {
      name: 'Pages.Event.ClassSelect.Categories',
    });
    fireEvent.click(within(chips).getByRole('button', { name: 'H21E' }));
    expect(within(chips).getByRole('button', { name: 'H21E' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(mocks.navigate).toHaveBeenCalled();
  });

  it('jumps back to the results start when the class changes below it', () => {
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    render(<EventResultsView t={t} event={event()} />);
    // Initial render never scrolls.
    expect(scrollTo).not.toHaveBeenCalled();

    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ top: -400 } as DOMRect);
    const sidebar = screen.getByRole('navigation', {
      name: 'Pages.Event.ClassSelect.Categories',
    });
    fireEvent.click(within(sidebar).getByRole('button', { name: /D21E/ }));

    expect(scrollTo).toHaveBeenCalledWith({ top: -488 });
    rect.mockRestore();
    vi.unstubAllGlobals();
  });

  it('shows loading, error and empty states with the class header', () => {
    mocks.results.CompetitorsByClassUpdated = { loading: true };
    const view = render(<EventResultsView t={t} event={event()} />);
    expect(screen.getByText('Pages.Event.Results.Loading')).toBeInTheDocument();

    mocks.results.CompetitorsByClassUpdated = {
      loading: false,
      error: new Error('offline'),
    };
    view.rerender(<EventResultsView t={t} event={event({ id: 'evt2' })} />);
    expect(screen.getByText('offline')).toBeInTheDocument();
    expect(
      screen.getAllByText('Pages.Event.Results.Reconnecting').length
    ).toBeGreaterThan(0);

    mocks.results.CompetitorsByClassUpdated = {
      loading: false,
      data: { competitorsByClassUpdated: [] },
    };
    view.rerender(<EventResultsView t={t} event={event({ id: 'evt3' })} />);
    expect(
      screen.getByText('Pages.Event.Alert.EventDataNotAvailableTitle')
    ).toBeInTheDocument();
  });

  it('warns when the selected class is unknown', () => {
    window.history.replaceState(null, '', '/events/evt/results?class=X');
    render(<EventResultsView t={t} event={event()} />);
    expect(
      screen.getByText('Pages.Event.Alert.EventDataNotAvailableTitle')
    ).toBeInTheDocument();
  });
});

describe('EventResultsView club results', () => {
  it('lists club runners grouped by class and opens another class', () => {
    mocks.results.OrganisationNames = {
      data: {
        organisationNames: [
          {
            id: 1,
            name: 'SK Praga',
            countryCode: 'CZE',
            country: 'Czechia',
            competitors: 2,
          },
        ],
      },
    };
    const klass = (id: number, name: string) => ({
      id,
      name,
      resultListMode: null,
      competitors: [
        { id: '1', time: 810, status: 'OK' },
        { id: '2', time: 820, status: 'OK' },
      ],
    });
    mocks.results.CompetitorsByOrganisation = {
      data: {
        competitorsByOrganisation: [
          { ...competitor(1), class: klass(1, 'H21E') },
          {
            ...competitor(2, { status: 'MissingPunch' }),
            class: klass(2, 'D21E'),
          },
        ],
      },
    };
    const onSelect = vi.fn();
    render(<EventResultsView t={t} event={event()} />);
    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Club' })
    );
    expect(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Club' })
    ).toHaveAttribute('aria-pressed', 'true');

    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('data-results-table', 'club');
    expect(table).toHaveTextContent('Runner1');
    expect(
      table.querySelector('tr[data-status="MissingPunch"]')
    ).not.toBeNull();
    expect(
      screen.getByText('Pages.Event.Results.RunnersCount:2')
    ).toBeInTheDocument();

    // Desktop club sidebar, same as the category sidebar.
    const clubSidebar = screen.getByRole('navigation', {
      name: 'Pages.Event.Tabs.Club',
    });
    expect(
      within(clubSidebar).getByRole('button', { name: /SK Praga/ })
    ).toHaveAttribute('aria-current', 'true');

    // Mobile club picker sheet.
    const sheetTrigger = screen
      .getAllByRole('button', { name: /SK Praga/ })
      .find(button => button.getAttribute('aria-haspopup') === 'dialog');
    if (!sheetTrigger) throw new Error('Club sheet trigger not rendered');
    fireEvent.click(sheetTrigger);
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('button', { name: /SK Praga/ })
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: /SK Praga/ }));

    fireEvent.click(within(table).getByRole('button', { name: 'D21E' }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(
      within(views()).getByRole('button', {
        name: 'Pages.Event.Results.View.Category',
      })
    ).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('EventResultsView live feed', () => {
  const feedRow = (
    id: number,
    overrides: Partial<LiveFeedRow> = {}
  ): LiveFeedRow => ({
    id,
    firstname: 'Eva',
    lastname: `Feed${id}`,
    organisation: 'OK Brno',
    organisationId: 7,
    status: 'OK',
    time: 600 + id,
    finishTime: `2026-12-04T10:0${id}:00Z`,
    updatedAt: '2026-12-04T10:00:00Z',
    class: { id: 1, name: 'H21E' },
    ...overrides,
  });

  it('renders feed items with kind, class, time and place', () => {
    mocks.feed.rows = new Map([
      [1, feedRow(1)],
      [2, feedRow(2, { status: 'DidNotStart', time: null, finishTime: null })],
      [3, feedRow(3, { status: 'MissingPunch', organisationId: null })],
    ]);
    mocks.feed.highlighted = new Set([1]);
    render(<EventResultsView t={t} event={event()} />);
    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Live' })
    );

    const feed = screen.getByRole('list', { name: 'Pages.Event.Live.Title' });
    const items = within(feed).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    const result = items.find(item => item.textContent?.includes('Feed1'))!;
    expect(result).toHaveAttribute('data-updated', 'true');
    expect(result).toHaveTextContent('Pages.Event.Live.Kind.Result');
    expect(result).toHaveTextContent('Pages.Event.Live.Place');
    const dns = items.find(item => item.textContent?.includes('Feed2'))!;
    expect(dns).toHaveTextContent('Pages.Event.Live.Kind.DidNotStart');
    expect(dns.querySelector('time')).toHaveAttribute(
      'title',
      'Pages.Event.Live.ReadoutTimeHint'
    );
    const mp = items.find(item => item.textContent?.includes('Feed3'))!;
    expect(mp).toHaveTextContent('Pages.Event.Live.Kind.StatusChange');
    expect(mp).toHaveTextContent('MP');

    fireEvent.click(within(result).getByRole('button', { name: 'OK Brno' }));
    expect(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Club' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('filters, pages, and reports empty, loading and error feeds', () => {
    mocks.feed.rows = new Map(
      Array.from({ length: 55 }, (_, index) => [
        index + 1,
        feedRow(index + 1, { lastname: `Feed${index + 1}` }),
      ])
    );
    const view = render(<EventResultsView t={t} event={event()} />);
    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Live' })
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(50);
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Live.ShowMore' })
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(55);
    fireEvent.change(
      screen.getByRole('textbox', {
        name: 'Pages.Event.Live.SearchPlaceholder',
      }),
      { target: { value: 'nobody' } }
    );
    expect(
      screen.getByText('Pages.Event.Live.NoMatchesTitle')
    ).toBeInTheDocument();
    mocks.feed.rows = new Map();
    view.rerender(<EventResultsView t={t} event={event({ id: 'e2' })} />);
    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Live' })
    );
    expect(
      screen.getByText('Pages.Event.Live.Description')
    ).toBeInTheDocument();

    mocks.feed.loading = true;
    view.rerender(<EventResultsView t={t} event={event({ id: 'e3' })} />);
    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Live' })
    );
    expect(screen.getByText('Pages.Event.Results.Loading')).toBeInTheDocument();

    mocks.feed.loading = false;
    mocks.feed.error = new Error('feed down');
    view.rerender(<EventResultsView t={t} event={event({ id: 'e4' })} />);
    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Live' })
    );
    expect(screen.getByText('feed down')).toBeInTheDocument();
  });
});

describe('EventResultsView relay results', () => {
  it('shows the overall standing, leg tables and auto-follow', () => {
    const relayRunner = (
      id: number,
      leg: number,
      teamId: number,
      time: number | null,
      status = 'OK'
    ) =>
      competitor(id, {
        leg,
        teamId,
        team: { id: teamId, name: `Team ${teamId}` },
        time,
        status,
        startTime: leg === 1 ? iso(-3000) : undefined,
      });
    mocks.results.CompetitorsByClassUpdated = {
      loading: false,
      data: {
        competitorsByClassUpdated: [
          relayRunner(1, 1, 1, 600),
          relayRunner(2, 2, 1, 700),
          relayRunner(3, 1, 2, 590),
          relayRunner(4, 2, 2, 800),
          relayRunner(5, 1, 3, null, 'Active'),
          relayRunner(6, 2, 3, null, 'Inactive'),
        ],
      },
    };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<EventResultsView t={t} event={event({ relay: true })} />);

    expect(screen.getByRole('table')).toHaveAttribute(
      'data-results-table',
      'relay'
    );
    expect(screen.getByRole('table')).toHaveTextContent('Team 1');

    const legButtons = screen.getAllByRole('button', {
      name: 'Pages.Event.Results.Relay.Leg',
    });
    expect(legButtons).toHaveLength(2);
    fireEvent.click(legButtons[0]!);
    expect(screen.getByRole('table')).toHaveAttribute(
      'data-results-table',
      'relay-leg'
    );
    fireEvent.click(legButtons[1]!);
    expect(screen.getByRole('table')).toHaveTextContent(
      'Pages.Event.Results.Relay.Cumul'
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Results.Relay.AutoFollow',
      })
    );
    act(() => {
      vi.advanceTimersByTime(1100);
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Event.Results.Relay.Overall/ })
    );
    expect(screen.getByRole('table')).toHaveAttribute(
      'data-results-table',
      'relay'
    );
  });
});

describe('EventResultsView favorites mode', () => {
  const favoritesButton = () =>
    within(views()).queryByRole('button', { name: 'Favorites.Title' });

  it('offers favorites only when a competitor is selected', () => {
    const { rerender } = render(<EventResultsView t={t} event={event()} />);
    expect(favoritesButton()).not.toBeInTheDocument();

    mocks.favorites.value = { ids: new Set([1]) };
    rerender(<EventResultsView t={t} event={event()} />);
    expect(favoritesButton()).toBeInTheDocument();
  });

  it('shows the favorites table and records the mode in the URL', () => {
    mocks.favorites.value = { ids: new Set([1]) };
    render(<EventResultsView t={t} event={event()} />);
    fireEvent.click(favoritesButton() as HTMLElement);
    expect(favoritesButton()).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('favorites-table')).toBeInTheDocument();
    expect(mocks.navigate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        search: expect.objectContaining({ view: 'favorites' }),
        replace: true,
      })
    );

    fireEvent.click(
      within(views()).getByRole('button', { name: 'Pages.Event.Tabs.Club' })
    );
    expect(screen.queryByTestId('favorites-table')).not.toBeInTheDocument();
    const last = mocks.navigate.mock.calls.at(-1)?.[0] as {
      search: Record<string, string>;
    };
    expect(last.search).not.toHaveProperty('view');
  });

  it('opens in favorites mode and keeps it after the last favorite is removed', () => {
    mocks.favorites.value = { ids: new Set([1]) };
    const { rerender } = render(
      <EventResultsView t={t} event={event()} initialViewMode="favorites" />
    );
    expect(favoritesButton()).toHaveAttribute('aria-pressed', 'true');

    mocks.favorites.value = { ids: new Set() };
    rerender(
      <EventResultsView t={t} event={event()} initialViewMode="favorites" />
    );
    expect(favoritesButton()).toBeInTheDocument();
    expect(screen.getByTestId('favorites-table')).toBeInTheDocument();
  });
});
