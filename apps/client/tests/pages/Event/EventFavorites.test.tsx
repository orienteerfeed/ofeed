import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EventFavoritesView } from '@/pages/Event/EventFavoritesView';
import { FavoriteCompetitorButton } from '@/pages/Event/FavoriteCompetitorButton';

const { useQuery, useSubscription, favoritesState } = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useSubscription: vi.fn(),
  favoritesState: { value: null as unknown },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@apollo/client/react', () => ({ useQuery, useSubscription }));
vi.mock('@/pages/Event/EventFavoritesProvider', () => ({
  useEventFavorites: () => favoritesState.value,
}));

type Favorites = {
  eventId: string;
  ids: ReadonlySet<number>;
  authenticated: boolean;
  loading: boolean;
  pending: boolean;
  toggle: ReturnType<typeof vi.fn>;
};

function setFavorites(overrides: Partial<Favorites> = {}): Favorites {
  const value: Favorites = {
    eventId: 'event-1',
    ids: new Set([1, 2]),
    authenticated: false,
    loading: false,
    pending: false,
    toggle: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  favoritesState.value = value;
  return value;
}

const row = (id: number, overrides: Record<string, unknown> = {}) => ({
  id,
  firstname: `Runner${id}`,
  lastname: 'Test',
  registration: `TST900${id}`,
  organisation: 'Club',
  status: 'OK',
  startTime: '2026-12-05T09:10:00.000Z',
  finishTime: null,
  time: 845,
  class: { id: 1, name: 'H21E', resultListMode: null },
  radioSplits: [
    { controlCode: 31, time: 112 },
    { controlCode: 57, time: null },
  ],
  ...overrides,
});

const refetch = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  useSubscription.mockReturnValue({});
  useQuery.mockReturnValue({
    loading: false,
    error: undefined,
    data: { eventFavoriteCompetitors: [row(1), row(2)] },
    refetch,
  });
});
afterEach(() => {
  favoritesState.value = null;
});

describe('FavoriteCompetitorButton', () => {
  it('toggles a favorite with a pressed state', () => {
    const favorites = setFavorites();
    render(<FavoriteCompetitorButton competitorId={1} />);
    const button = screen.getByRole('button', { name: 'Favorites.Remove' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(favorites.toggle).toHaveBeenCalledWith(1);
  });

  it('shows an add label for other competitors and hides invalid ids', () => {
    setFavorites({ ids: new Set() });
    const { rerender } = render(
      <FavoriteCompetitorButton competitorId="5" showLabel />
    );
    expect(
      screen.getByRole('button', { name: 'Favorites.Add' })
    ).toHaveTextContent('Favorites.Add');
    rerender(<FavoriteCompetitorButton competitorId="nope" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

describe('EventFavoritesView', () => {
  it('lists favorite competitors in a table with start, time and splits', () => {
    setFavorites();
    render(<EventFavoritesView />);
    expect(
      screen.getByRole('region', { name: 'Favorites.Title' })
    ).toBeInTheDocument();
    expect(screen.getByText('Favorites.GuestHint')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('data-results-table', 'favorites');
    // Header row + one row per favorite.
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(
      screen.getAllByRole('columnheader').map(cell => cell.textContent)
    ).toEqual([
      'Favorites.Title',
      'Pages.Event.Results.Relay.Name',
      'Pages.Event.Live.Columns.Class',
      'Pages.Event.Tabs.Club',
      'Favorites.Start',
      'Favorites.Time',
      'Pages.Event.Live.Columns.Status',
      'Favorites.Radio',
    ]);
    expect(screen.getAllByText('31: 1:52 · 57: —')).toHaveLength(2);
  });

  it('hides times and splits for classes without result times', () => {
    setFavorites({ ids: new Set([1]) });
    useQuery.mockReturnValue({
      loading: false,
      data: {
        eventFavoriteCompetitors: [
          row(1, {
            class: { id: 1, name: 'HDR', resultListMode: 'UnorderedNoTimes' },
          }),
        ],
      },
      refetch,
    });
    render(<EventFavoritesView />);
    expect(screen.queryByText('14:05')).not.toBeInTheDocument();
    expect(screen.queryByText(/31: 1:52/)).not.toBeInTheDocument();
  });

  it('removes unavailable guest favorites', async () => {
    const favorites = setFavorites({ ids: new Set([1, 2, 3]) });
    render(<EventFavoritesView />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Favorites.RemoveUnavailable' })
    );
    await waitFor(() => expect(favorites.toggle).toHaveBeenCalledWith(3));
    expect(favorites.toggle).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state and the account hint', () => {
    setFavorites({ ids: new Set(), authenticated: true });
    render(<EventFavoritesView />);
    expect(screen.getByText('Favorites.Empty')).toBeInTheDocument();
    expect(screen.getByText('Favorites.AccountHint')).toBeInTheDocument();
  });

  it('shows loading, error with retry and unavailable states', () => {
    setFavorites();
    useQuery.mockReturnValue({ loading: true, refetch });
    const { rerender } = render(<EventFavoritesView />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Notifications.Loading'
    );

    useQuery.mockReturnValue({
      loading: false,
      error: new Error('boom'),
      refetch,
    });
    rerender(<EventFavoritesView />);
    expect(screen.getByRole('alert')).toHaveTextContent('Favorites.LoadError');
    fireEvent.click(
      screen.getByRole('button', { name: 'Notifications.Retry' })
    );
    expect(refetch).toHaveBeenCalled();

    useQuery.mockReturnValue({
      loading: false,
      data: { eventFavoriteCompetitors: [] },
      refetch,
    });
    rerender(<EventFavoritesView />);
    expect(screen.getByText('Favorites.Unavailable')).toBeInTheDocument();
  });

  it('reconciles on focus and on live updates', () => {
    setFavorites();
    render(<EventFavoritesView />);
    window.dispatchEvent(new Event('focus'));
    expect(refetch).toHaveBeenCalled();
    const options = useSubscription.mock.calls.at(-1)?.[1] as {
      onData: () => void;
    };
    refetch.mockClear();
    options.onData();
    expect(refetch).toHaveBeenCalled();
  });

  it('renders nothing without a favorites provider', () => {
    favoritesState.value = null;
    const { container } = render(<EventFavoritesView />);
    expect(container).toBeEmptyDOMElement();
  });
});
