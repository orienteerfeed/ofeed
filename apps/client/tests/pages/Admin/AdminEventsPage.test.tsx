import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { adminEvent } from './admin-test-support';

const mocks = vi.hoisted(() => ({
  events: vi.fn(),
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
vi.mock('@/components/organisms', async importOriginal => {
  const support = await import('./admin-test-support');
  return {
    ...(await importOriginal<typeof import('@/components/organisms')>()),
    AdminEventsTableHeader: support.EventsHeaderStub,
    AppRowsPerPage: support.RowsPerPageStub,
  };
});
vi.mock('@/pages/Admin/admin.hooks', () => ({
  useAdminEventsQuery: mocks.events,
}));

import { AdminEventsPage } from '@/pages/Admin/AdminEventsPage';

const items = [
  adminEvent(),
  adminEvent({
    id: 'evt-2',
    name: 'Autumn Sprint',
    date: '2026-10-04T09:00:00.000Z',
    organizer: 'SK Praha',
    authorName: 'Jan Dvorak',
  }),
  adminEvent({
    id: 'evt-3',
    name: 'Long Forest',
    discipline: 'LONG',
    organizer: null,
    authorName: null,
    published: false,
    ranking: false,
  }),
];

afterEach(() => vi.clearAllMocks());

const rowNames = () =>
  screen
    .getAllByRole('link')
    .map(link => link.textContent)
    .filter(Boolean);

describe('AdminEventsPage', () => {
  it('lists events and reacts to sort, filter and paging controls', () => {
    mocks.events.mockReturnValue({
      data: { total: 120, items },
      isLoading: false,
      error: null,
    });
    render(<AdminEventsPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Admin.Events.Title',
      })
    ).toBeInTheDocument();
    expect(rowNames()).toEqual(['Sprint Cup', 'Long Forest', 'Autumn Sprint']);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);

    fireEvent.click(
      screen.getByRole('button', { name: 'sort events by name' })
    );
    expect(rowNames()).toEqual(['Autumn Sprint', 'Long Forest', 'Sprint Cup']);
    fireEvent.click(
      screen.getByRole('button', { name: 'sort events by name' })
    );
    expect(rowNames()).toEqual(['Sprint Cup', 'Long Forest', 'Autumn Sprint']);
    fireEvent.click(
      screen.getByRole('button', { name: 'sort events by date' })
    );

    fireEvent.click(screen.getByRole('button', { name: 'rows 50' }));
    fireEvent.click(screen.getByRole('button', { name: '2' }));
    expect(mocks.events).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, limit: 50 })
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'filter events by flags' })
    );
    expect(mocks.events).toHaveBeenLastCalledWith(
      expect.objectContaining({
        discipline: 'SPRINT',
        published: 'true',
        ranking: 'true',
        dateFrom: expect.any(String),
        dateTo: expect.any(String),
      })
    );
    expect(rowNames()).toEqual(['Autumn Sprint', 'Sprint Cup']);

    fireEvent.click(
      screen.getByRole('button', { name: 'filter events by text' })
    );
    // Both remaining events match "Sprint", "SK" and "Jan"; Long Forest stays out.
    expect(rowNames()).toEqual(['Autumn Sprint', 'Sprint Cup']);
  });

  it('drops events that do not match text filters', () => {
    mocks.events.mockReturnValue({
      data: { total: 3, items },
      isLoading: false,
      error: null,
    });
    render(<AdminEventsPage />);
    fireEvent.click(
      screen.getByRole('button', { name: 'filter events to nothing' })
    );
    expect(screen.getByText('Pages.Admin.Table.Empty')).toBeInTheDocument();
  });

  it('filters out by organizer, author and flags individually', () => {
    mocks.events.mockReturnValue({
      data: {
        total: 3,
        items: [
          adminEvent({ id: 'a', name: 'Sprint A', organizer: 'Other' }),
          adminEvent({ id: 'b', name: 'Sprint B', authorName: 'Petr' }),
          adminEvent({
            id: 'c',
            name: 'Sprint C',
            date: '1990-01-01T00:00:00.000Z',
          }),
          adminEvent({ id: 'd', name: 'Sprint D', published: false }),
          adminEvent({ id: 'e', name: 'Sprint E', ranking: false }),
          adminEvent({ id: 'f', name: 'Sprint F', discipline: 'LONG' }),
        ],
      },
      isLoading: false,
      error: null,
    });
    render(<AdminEventsPage />);
    fireEvent.click(
      screen.getByRole('button', { name: 'filter events by flags' })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'filter events by text' })
    );
    expect(screen.getByText('Pages.Admin.Table.Empty')).toBeInTheDocument();
  });

  it('clamps the page when the total shrinks', () => {
    mocks.events.mockReturnValue({
      data: { total: 120, items },
      isLoading: false,
      error: null,
    });
    const { rerender } = render(<AdminEventsPage />);
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    mocks.events.mockReturnValue({
      data: { total: 10, items },
      isLoading: false,
      error: null,
    });
    rerender(<AdminEventsPage />);
    expect(mocks.events).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1 })
    );
  });
});
