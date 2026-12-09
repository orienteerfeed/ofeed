import { fireEvent, render, screen } from '@testing-library/react';
import type { TFunction } from 'i18next';
import { describe, expect, it, vi } from 'vitest';
import { renderWithRouter } from '../../utils/router';
import {
  EventCollection,
  EventListEndState,
  EventListErrorState,
  EventViewModeSwitcher,
  EventListEmptyState,
  EventListInitialLoadingState,
  EventListPaginationState,
} from '../../../src/pages/Home/EventListDisplay';
import type { HomeEventListItem } from '../../../src/pages/Home/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
}));

vi.mock('../../../src/components/atoms', () => ({
  CountryFlag: () => null,
}));

vi.mock('../../../src/pages/Home/EventCard', () => ({
  EventCard: ({ event }: { event: HomeEventListItem }) => (
    <article data-testid="event-card">{event.name}</article>
  ),
}));

vi.mock('../../../src/pages/Home/EventTableRow', () => ({
  EventTableRow: ({ event }: { event: HomeEventListItem }) => (
    <tr data-testid="event-row">
      <td>{event.name}</td>
    </tr>
  ),
}));

vi.mock('../../../src/pages/Home/EventMapView', () => ({
  EventMapView: ({ events }: { events: HomeEventListItem[] }) => (
    <div data-testid="event-map">
      {events.map(event => event.name).join(',')}
    </div>
  ),
}));

const t = ((key: string) => key) as TFunction;

const event = (id: string, name: string): HomeEventListItem => ({
  discipline: 'SPRINT',
  entriesConfigured: true,
  entriesStatus: 'OPEN',
  id,
  name,
  date: '1. 5. 2026',
  relay: false,
  slug: name.toLowerCase().replaceAll(' ', '-'),
  sport: { id: 1, name: 'Orienteering' },
  status: 'UPCOMING',
});

describe('EventListDisplay', () => {
  it('renders the same event items in card, list, and map modes', async () => {
    const events = [
      { ...event('1', 'City Sprint'), dateValue: '2026-12-07T00:00:00.000Z' },
      { ...event('2', 'Forest Cup'), dateValue: '2027-01-09T00:00:00.000Z' },
    ];

    const { unmount } = await renderWithRouter(
      <EventCollection events={events} mapViewEnabled t={t} viewMode="card" />
    );
    expect(screen.getAllByTestId('event-card')).toHaveLength(2);
    unmount();

    const list = await renderWithRouter(
      <EventCollection events={events} mapViewEnabled t={t} viewMode="list" />
    );
    // Desktop table rows and the mobile month-grouped list.
    expect(screen.getAllByTestId('event-row')).toHaveLength(2);
    expect(
      screen.getByRole('region', { name: 'December 2026' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'January 2027' })
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: /City Sprint/ }).length
    ).toBeGreaterThan(0);
    list.unmount();

    await renderWithRouter(
      <EventCollection events={events} mapViewEnabled t={t} viewMode="map" />
    );
    expect(screen.getByTestId('event-map')).toHaveTextContent(
      'City Sprint,Forest Cup'
    );
  });

  it('hides the map when the map view flag is off', () => {
    const { container } = render(
      <EventCollection
        events={[event('1', 'City Sprint')]}
        mapViewEnabled={false}
        t={t}
        viewMode="map"
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('switches view modes with pressed state and map behind the flag', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <EventViewModeSwitcher
        mapViewEnabled
        onViewModeChange={onChange}
        t={t}
        viewMode="card"
      />
    );
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Tabs.Cards' })
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Tabs.Map' })
    );
    expect(onChange).toHaveBeenCalledWith('map');
    rerender(
      <EventViewModeSwitcher
        mapViewEnabled={false}
        onViewModeChange={onChange}
        t={t}
        viewMode="list"
      />
    );
    expect(
      screen.queryByRole('button', { name: 'Pages.Event.Tabs.Map' })
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Tabs.List' })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders error and end states', () => {
    const { rerender } = render(<EventListErrorState message="boom" t={t} />);
    expect(
      screen.getByText('Pages.Home.Infinite.LoadError')
    ).toBeInTheDocument();
    rerender(<EventListEndState count={3} t={t} />);
    expect(
      screen.getByText('Pages.Home.Infinite.AllLoaded')
    ).toBeInTheDocument();
    rerender(<EventListInitialLoadingState t={t} />);
    rerender(
      <EventListPaginationState
        isLoadingMore={false}
        sentinelRef={() => undefined}
        t={t}
      />
    );
    expect(
      screen.getByText('Pages.Home.Infinite.ScrollMore')
    ).toBeInTheDocument();
  });

  it('renders shared empty, loading, and pagination states', () => {
    const { rerender } = render(<EventListEmptyState t={t} />);

    expect(
      screen.getByText('Pages.Home.Infinite.NoEvents')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Home.Infinite.NoEventsHint')
    ).toBeInTheDocument();
    const illustration = screen.getByTestId('events-empty-illustration');
    expect(illustration).toHaveAttribute('aria-hidden', 'true');
    expect(illustration.style.maskImage).toContain(
      '2025_orienteerfeed_v03_all.svg'
    );

    rerender(<EventListInitialLoadingState showLabel t={t} />);
    expect(
      screen.getByText('Pages.Home.Infinite.LoadingInitial')
    ).toBeInTheDocument();

    rerender(
      <EventListPaginationState
        isLoadingMore
        sentinelRef={() => undefined}
        t={t}
      />
    );
    expect(
      screen.getByText('Pages.Home.Infinite.LoadingMore')
    ).toBeInTheDocument();
  });
});
