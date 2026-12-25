import { fireEvent, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EventPage } from '@/pages/Event/EventPage';
import type { Event } from '@/types/event';
import { renderWithRouter } from '../../utils/router';

const mocks = vi.hoisted(() => ({
  useEvent: vi.fn(),
  useAuth: vi.fn(),
  navigate: vi.fn(),
  boardUrl: { value: null as string | null },
  favorites: { value: null as unknown },
  permissions: { value: [] as string[] },
  roles: { value: [] as string[] },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      if (options && typeof options === 'object') {
        const values = Object.entries(options)
          .filter(([name]) => !['ns', 'defaultValue'].includes(name))
          .map(([, value]) => String(value));
        if (values.length) return `${key}(${values.join(',')})`;
      }
      return key;
    },
    i18n: { language: 'cs' },
  }),
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => mocks.navigate,
}));
vi.mock('@/hooks/useEvent', () => ({ useEvent: mocks.useEvent }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: mocks.useAuth }));
vi.mock('@/hooks/useEventAccess', () => ({
  useEventAccess: (_eventId: string, enabled: boolean) => ({
    roles: enabled ? mocks.roles.value : [],
    can: (permission: string) =>
      enabled && mocks.permissions.value.includes(permission),
  }),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/pages/Event/EventDetailTabs', () => ({
  EventDetailTabs: ({
    defaultTab,
    resultsViewMode,
  }: {
    defaultTab?: string;
    resultsViewMode?: string;
  }) => (
    <div data-testid="tabs" data-results-view={resultsViewMode ?? ''}>
      {defaultTab}
    </div>
  ),
}));
vi.mock('@/pages/Event/EventFavoritesView', () => ({
  EventFavoritesView: () => <div>favorites list</div>,
}));
vi.mock('@/pages/Event/EventFavoritesProvider', () => ({
  EventFavoritesProvider: ({ children }: { children: ReactNode }) => (
    <>{children}</>
  ),
  useEventFavorites: () => mocks.favorites.value,
}));
vi.mock('@/lib/paths/externalLinks', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/paths/externalLinks')>()),
  buildBoardEventUrl: () => mocks.boardUrl.value,
}));

function buildEvent(overrides: Partial<Event> = {}): Event {
  return {
    id: 'event-1',
    slug: null,
    name: 'Mistrovství ČR ve sprintu',
    date: '2026-12-05T09:00:00.000Z',
    timezone: 'Europe/Prague',
    organizer: 'SK Žabovřesky Brno',
    location: 'Brno, Lesná',
    country: { countryCode: 'CZ', countryName: 'Česká republika' },
    sportId: 1,
    sport: { id: 1, name: 'orienteering' },
    discipline: 'SPRINT',
    externalSource: 'ORIS',
    externalEventId: '9123',
    relay: false,
    ranking: false,
    published: true,
    status: 'ongoing',
    createdById: 7,
    user: null,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    statusSummary: {
      primary: 'LIVE',
      lifecycle: 'LIVE',
      results: 'LIVE',
      entries: 'CLOSED',
      entriesConfigured: false,
    },
    ...overrides,
  } as Event;
}

function signedIn(owner: boolean) {
  mocks.roles.value = owner ? ['OWNER'] : [];
  mocks.useAuth.mockReturnValue({
    user: { id: owner ? 7 : 8 },
    isAuthenticated: true,
    isAdmin: () => false,
  });
}

const renderPage = (props: { tab?: string; showFavorites?: boolean } = {}) =>
  renderWithRouter(<EventPage eventId="event-1" {...props} />, {
    initialPath: '/events/event-1',
  });

beforeEach(() => {
  mocks.useEvent.mockReturnValue({
    event: buildEvent(),
    loading: false,
    error: undefined,
  });
  mocks.useAuth.mockReturnValue({
    user: null,
    isAuthenticated: false,
    isAdmin: () => false,
  });
  mocks.boardUrl.value = null;
  mocks.favorites.value = null;
  mocks.permissions.value = [];
});
afterEach(() => vi.restoreAllMocks());

describe('EventPage header', () => {
  it('shows date with start, badges and subtitle without a status badge', async () => {
    await renderPage();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Mistrovství ČR ve sprintu',
      })
    ).toBeInTheDocument();
    const header = screen
      .getByRole('heading', { level: 1 })
      .closest('section') as HTMLElement;
    expect(
      within(header).queryByText('Pages.Event.Detail.Status.Primary.LIVE')
    ).not.toBeInTheDocument();
    expect(
      within(header).getByText(/Pages\.Event\.Detail\.StartAt\(10:00\)/)
    ).toBeInTheDocument();
    expect(
      within(header).getByText(
        'Brno, Lesná, Česká republika · Pages.Event.Form.DisciplineOptions.SPRINT · Pages.Event.Detail.OrganizedByName(SK Žabovřesky Brno)'
      )
    ).toBeInTheDocument();
    expect(
      within(header).getByRole('button', { name: 'Pages.Event.Share.Trigger' })
    ).toBeInTheDocument();
    expect(
      within(header).getByRole('link', {
        name: 'Pages.Event.Detail.OpenInExternalSystem(ORIS)',
      })
    ).toHaveAttribute('target', '_blank');
    expect(within(header).getByRole('link', { name: 'Back' })).toHaveAttribute(
      'href',
      '/'
    );
    expect(screen.getByTestId('tabs')).toBeInTheDocument();
  });

  it('shares the slug URL and hides ORIS for other sources', async () => {
    mocks.useEvent.mockReturnValue({
      event: buildEvent({
        slug: 'mcr-sprint-2026',
        externalSource: 'EVENTOR',
        organizer: '',
        date: 'not-a-date',
      }),
      loading: false,
    });
    await renderPage();
    expect(
      screen.queryByRole('link', { name: /OpenInExternalSystem/ })
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/StartAt/)).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Share.Trigger' })
    );
    expect(await screen.findByTestId('event-share-url')).toHaveTextContent(
      /\/e\/mcr-sprint-2026$/
    );
  });

  it('shows only public actions to visitors', async () => {
    await renderPage();
    const actions = screen.getByRole('group', {
      name: 'Pages.Event.Detail.Actions',
    });
    expect(
      within(actions).getByRole('button', {
        name: 'Pages.Event.Notifications.Sound',
      })
    ).toBeInTheDocument();
    expect(
      within(actions).queryByRole('link', { name: 'Pages.Manage.Title' })
    ).not.toBeInTheDocument();
    expect(
      within(actions).queryByRole('button', { name: 'Favorites.Title' })
    ).not.toBeInTheDocument();
  });

  it('gives the owner management actions and the board link', async () => {
    signedIn(true);
    mocks.boardUrl.value = 'https://board.test/events/ofeed/event-1';
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    await renderPage();
    const actions = screen.getByRole('group', {
      name: 'Pages.Event.Detail.Actions',
    });
    const click = (name: string) =>
      fireEvent.click(within(actions).getByRole('button', { name }));

    click('Pages.Event.Detail.OpenBoard');
    expect(open).toHaveBeenCalledWith(
      'https://board.test/events/ofeed/event-1',
      '_blank',
      'noopener,noreferrer'
    );
    expect(
      within(actions).getByRole('link', { name: 'Pages.Manage.Title' })
    ).toHaveAttribute('href', '/events/event-1/manage');
    expect(within(actions).getAllByRole('link')).toHaveLength(1);
  });

  it('offers the event management to staff with event.read', async () => {
    signedIn(false);
    mocks.permissions.value = ['event.read'];
    await renderPage();
    expect(
      screen.getByRole('link', { name: 'Pages.Manage.Title' })
    ).toHaveAttribute('href', '/events/event-1/manage');
  });

  it('keeps every action in the mobile overflow menu', async () => {
    signedIn(true);
    mocks.boardUrl.value = 'https://board.test/events/ofeed/event-1';
    mocks.favorites.value = { ids: new Set([1]) };
    vi.spyOn(window, 'open').mockReturnValue(null);
    await renderPage();
    fireEvent.keyDown(screen.getByRole('button', { name: 'OpenMenu' }), {
      key: 'Enter',
    });
    const menu = await screen.findByRole('menu');
    const items = within(menu)
      .getAllByRole('menuitem')
      .map(item => item.textContent);
    expect(items).toEqual([
      'Pages.Event.Detail.OpenBoard',
      'Pages.Manage.Title',
    ]);
    expect(
      within(menu).getByRole('button', {
        name: 'Pages.Event.Notifications.Push',
      })
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitem', { name: 'Pages.Manage.Title' })
    ).toHaveAttribute('href', '/events/event-1/manage');
  });

  it('has no favorites dialog or header button', async () => {
    mocks.favorites.value = { ids: new Set([1]) };
    await renderPage({ tab: 'results' });
    expect(
      within(
        screen.getByRole('group', { name: 'Pages.Event.Detail.Actions' })
      ).queryByRole('button', { name: 'Favorites.Title' })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens favorites in the results tab from view=favorites', async () => {
    mocks.favorites.value = { ids: new Set([1]) };
    await renderPage({ tab: 'info', showFavorites: true });
    const tabs = screen.getByTestId('tabs');
    expect(tabs).toHaveTextContent('results');
    expect(tabs).toHaveAttribute('data-results-view', 'favorites');
  });

  it('maps the legacy tab=favorites link to the results tab', async () => {
    await renderPage({ tab: 'favorites' });
    const tabs = screen.getByTestId('tabs');
    expect(tabs).toHaveTextContent('results');
    expect(tabs).toHaveAttribute('data-results-view', 'favorites');
  });
});

describe('EventPage states', () => {
  it('shows a loading status', async () => {
    mocks.useEvent.mockReturnValue({ event: undefined, loading: true });
    await renderPage();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Pages.Event.Detail.Loading'
    );
  });

  it('shows the load error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.useEvent.mockReturnValue({
      event: undefined,
      loading: false,
      error: new Error('Network down'),
    });
    await renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('Network down');
  });

  it('redirects a slug URL to the canonical id', async () => {
    mocks.useEvent.mockReturnValue({
      event: buildEvent({ id: 'event-2' }),
      loading: false,
    });
    await renderPage();
    expect(mocks.navigate).toHaveBeenCalledWith(
      expect.objectContaining({
        to: '/events/$eventId',
        params: { eventId: 'event-2' },
        replace: true,
      })
    );
  });
});
