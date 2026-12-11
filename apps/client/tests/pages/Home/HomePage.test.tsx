import { act, fireEvent, screen, within } from '@testing-library/react';
import type { DocumentNode } from 'graphql';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventsData } from '../../../src/pages/Home/eventsGql';
import { HomePage } from '../../../src/pages/Home/HomePage';
import { VIEW_MODE_KEY } from '../../../src/pages/Home/eventListUtils';
import { renderWithRouter } from '../../utils/router';
import {
  connection,
  DONE,
  LIVE,
  LIVE_2,
  UPCOMING,
  UPCOMING_2,
} from './fixtures';

const { t, state, fetchMore, messages } = vi.hoisted(() => ({
  t: (key: string, options?: { count?: number }) =>
    options?.count === undefined ? key : `${key}:${options.count}`,
  state: { current: {} as QueryState },
  fetchMore: vi.fn(async () => ({ data: undefined })),
  messages: {
    activeSystemMessages: [
      {
        id: 'm1',
        title: 'Maintenance',
        message: 'Tonight',
        severity: 'WARNING',
      },
    ],
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));
vi.mock('i18next', () => ({
  default: { language: 'en', resolvedLanguage: 'en', t },
  t,
}));
vi.mock('react-intersection-observer', () => ({
  useInView: () => ({ ref: () => undefined, inView: false }),
}));
vi.mock('../../../src/templates', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/molecules', async () => ({
  ...(await import('../../../src/components/molecules/Tabs')),
  EventSearchDialog: () => <div data-testid="search" />,
}));
vi.mock('../../../src/components/molecules', async () => ({
  ...(await import('../../../src/components/molecules/Tabs')),
  EventSearchDialog: () => <div data-testid="search" />,
}));
vi.mock('@/components/atoms', async () => ({
  ...(await import('../../../src/components/atoms/EventCover')),
  ...(await import('../../../src/components/atoms/StatusBadge')),
  CountryFlag: () => null,
}));
vi.mock('../../../src/pages/Home/EventMapView', () => ({
  EventMapView: ({ events }: { events: { name: string }[] }) => (
    <div data-testid="event-map">{events.map(e => e.name).join(',')}</div>
  ),
}));
vi.mock('../../../src/components/organisms', () => ({
  Alert: ({ children, title }: { children: ReactNode; title?: string }) => (
    <div role="alert">
      {title}
      {children}
    </div>
  ),
}));

interface QueryState {
  today: EventsData;
  upcoming: EventsData;
  recent: EventsData;
  all: EventsData;
  messagesError?: Error;
  eventsError?: Error;
  loading?: boolean;
}

vi.mock('@apollo/client/react', () => ({
  useQuery: (
    query: DocumentNode,
    options?: { variables?: { filter: string | null } }
  ) => {
    const definition = query.definitions[0];
    const name =
      definition && 'name' in definition ? definition.name?.value : undefined;
    if (name !== 'Events') {
      return state.current.messagesError
        ? { data: undefined, error: state.current.messagesError }
        : { data: messages, error: undefined };
    }
    const filter = options?.variables?.filter;
    const data =
      filter === 'TODAY'
        ? state.current.today
        : filter === 'UPCOMING'
          ? state.current.upcoming
          : filter === 'RECENT'
            ? state.current.recent
            : state.current.all;
    return {
      data: state.current.loading ? undefined : data,
      loading: Boolean(state.current.loading),
      error: state.current.eventsError,
      fetchMore,
    };
  },
}));

function setData(next: Partial<QueryState>) {
  state.current = {
    today: connection([LIVE, LIVE_2]),
    upcoming: connection([UPCOMING, UPCOMING_2]),
    recent: connection([DONE]),
    all: connection([LIVE, UPCOMING, UPCOMING_2, DONE]),
    ...next,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.setItem(VIEW_MODE_KEY, 'card');
  window.scrollTo = vi.fn();
  setData({});
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe('HomePage', () => {
  it('shows the headline, LIVE events first, then upcoming and recent', async () => {
    await renderWithRouter(<HomePage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Home.Hero.Headline',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Pages.Home.Hero.Subtitle')).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: /forest/i })).toBeNull();

    const live = screen.getByTestId('live-now-panel');
    expect(
      within(live).getByRole('heading', { name: 'Championship Sprint' })
    ).toBeInTheDocument();
    expect(
      within(live).getByRole('link', { name: 'Pages.Home.Hero.WatchLive' })
    ).toHaveAttribute('href', '/events/live-1?tab=results');
    expect(
      within(live).getByRole('list', { name: 'Pages.Home.Hero.OtherLive' })
    ).toHaveTextContent('Regional Cup');

    const upcoming = screen.getByRole('region', {
      name: 'Pages.Home.Sections.Upcoming',
    });
    expect(
      within(upcoming).getByRole('link', { name: /Night Cup/ })
    ).toHaveAttribute('href', '/events/up-1');
    const recent = screen.getByRole('region', {
      name: 'Pages.Home.Sections.Recent',
    });
    expect(
      within(recent).getByRole('link', { name: /Autumn Prague/ })
    ).toHaveAttribute('href', '/events/done-1?tab=results');

    expect(screen.getByRole('alert')).toHaveTextContent('Maintenance');

    // Overview cards: LIVE events come first.
    const cards = screen.getAllByTestId('event-card');
    expect(cards[0]).toHaveTextContent('Championship Sprint');
  });

  it('switches discovery tabs from the landing links', async () => {
    await renderWithRouter(<HomePage />);

    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Home.Hero.ResultsArchive/ })
    );
    expect(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.Recent' })
    ).toHaveAttribute('aria-selected', 'true');
    await act(async () => {
      vi.advanceTimersByTime(100);
    });
    expect(window.scrollTo).toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Home.Hero.Calendar/ })
    );
    expect(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.Upcoming' })
    ).toHaveAttribute('aria-selected', 'true');
    expect(
      screen.getAllByText('Pages.Home.Infinite.EventsCount:2').length
    ).toBeGreaterThan(0);

    const recentSection = screen.getByRole('region', {
      name: 'Pages.Home.Sections.Recent',
    });
    fireEvent.click(
      within(recentSection).getByRole('button', {
        name: /Pages.Home.Sections.Archive/,
      })
    );
    expect(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.Recent' })
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('opens all events from the overview and switches view modes', async () => {
    await renderWithRouter(<HomePage />);

    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Event.Overview.SeeAll/ })
    );
    expect(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.All' })
    ).toHaveAttribute('aria-selected', 'true');

    const allPanel = screen.getByRole('tabpanel');
    fireEvent.click(
      within(allPanel).getByRole('button', { name: 'Pages.Event.Tabs.List' })
    );
    expect(within(allPanel).getByRole('table')).toBeInTheDocument();
    expect(
      within(allPanel).getAllByRole('row', { name: /Night Cup/ }).length
    ).toBeGreaterThan(0);

    fireEvent.click(
      within(allPanel).getByRole('button', { name: 'Pages.Event.Tabs.Map' })
    );
    expect(within(allPanel).getByTestId('event-map')).toHaveTextContent(
      'Championship Sprint'
    );
    expect(localStorage.getItem(VIEW_MODE_KEY)).toBe('map');
  });

  it('features the next event when nothing is LIVE', async () => {
    setData({ today: connection([]) });
    await renderWithRouter(<HomePage />);
    const live = screen.getByTestId('live-now-panel');
    expect(
      within(live).getByText('Pages.Home.Hero.NoLiveNow')
    ).toBeInTheDocument();
    expect(
      within(live).getByRole('heading', { name: 'Night Cup' })
    ).toBeInTheDocument();
    expect(
      within(live).queryByRole('link', { name: 'Pages.Home.Hero.WatchLive' })
    ).toBeNull();
  });

  it('shows empty states without events and hides failed system messages', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    setData({
      today: connection([]),
      upcoming: connection([]),
      recent: connection([]),
      all: connection([]),
      messagesError: new Error('down'),
    });
    await renderWithRouter(<HomePage />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      screen.getByText('Pages.Event.Overview.NoUpcoming')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Event.Overview.NoRecent')
    ).toBeInTheDocument();
    expect(
      screen.getAllByText('Pages.Home.Infinite.NoEvents').length
    ).toBeGreaterThan(0);
    const livePanel = screen.getByTestId('live-now-panel');
    expect(
      within(livePanel).getByText('Pages.Home.Hero.NoLiveNowTitle')
    ).toBeInTheDocument();
    expect(
      within(livePanel).getByText('Pages.Home.Hero.NoLiveNowHint')
    ).toBeInTheDocument();
    const scene = await within(livePanel).findByTestId('arena-scene');
    expect(scene.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(livePanel.querySelectorAll('.arena-scene__caption')).toHaveLength(6);
    consoleError.mockRestore();
  });

  it('shows loading and error states', async () => {
    setData({ loading: true });
    const { unmount } = await renderWithRouter(<HomePage />);
    expect(
      screen.getAllByLabelText('Pages.Home.Infinite.LoadingInitial').length
    ).toBeGreaterThan(0);
    unmount();

    setData({ eventsError: new Error('boom') });
    await renderWithRouter(<HomePage />);
    expect(
      screen.getAllByText('Pages.Home.Infinite.LoadError').length
    ).toBeGreaterThan(0);
  });

  it('loads more events when the list has another page', async () => {
    setData({ all: connection([UPCOMING, UPCOMING_2], true) });
    await renderWithRouter(<HomePage />);
    fireEvent.mouseDown(
      screen.getByRole('tab', { name: 'Pages.Event.Tabs.All' }),
      { button: 0 }
    );
    expect(
      screen.getAllByText(/Pages.Home.Infinite.LoadingMoreInline/).length
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByText('Pages.Home.Infinite.ScrollMore').length
    ).toBeGreaterThan(0);
  });
});
