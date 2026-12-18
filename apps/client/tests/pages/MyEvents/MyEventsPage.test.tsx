import { fireEvent, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';

const state = vi.hoisted(() => ({ get: vi.fn() }));

vi.mock('@/hooks/useApi', () => ({ useApi: () => ({ get: state.get }) }));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/pages/Event/Settings/EventForm', () => ({
  EventForm: ({
    renderSubmitButton,
  }: {
    renderSubmitButton: (s: {
      isSubmitting: boolean;
      canSubmit: boolean;
    }) => ReactNode;
  }) => (
    <form>{renderSubmitButton({ isSubmitting: false, canSubmit: true })}</form>
  ),
}));

const { MyEventsPage } = await import('@/pages/MyEvents/MyEventsPage');

const events = [
  {
    id: 'e1',
    name: 'Sprint Championship',
    date: '2026-12-04T10:00:00Z',
    location: 'Brno, Lesná',
    organizer: 'SK Brno',
    published: true,
    relay: false,
    statusSummary: { primary: 'LIVE' },
  },
  {
    id: 'e2',
    name: 'Christmas relay',
    date: '2026-12-19T10:00:00Z',
    location: 'Olomouc',
    organizer: 'OK Olomouc',
    published: false,
    relay: true,
    statusSummary: { primary: 'DRAFT' },
  },
];

async function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return renderWithRouter(
    <QueryClientProvider client={client}>
      <MyEventsPage />
    </QueryClientProvider>,
    { initialPath: '/my-events' }
  );
}

beforeEach(() => vi.clearAllMocks());

describe('MyEventsPage', () => {
  it('renders the desktop table with status badges and visibility', async () => {
    state.get.mockResolvedValue({ data: events });
    await renderPage();
    const table = await screen.findByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map(cell => cell.textContent)
    ).toEqual([
      'Name',
      'Date',
      'Location',
      'Organizer',
      'Format',
      'Status',
      'Visibility',
      'Actions',
    ]);
    const live = within(table).getByRole('row', {
      name: /Sprint Championship/,
    });
    expect(within(live).getByText('LIVE')).toBeInTheDocument();
    expect(within(live).getByText('Public')).toBeInTheDocument();
    expect(within(live).getByText('Individual')).toBeInTheDocument();
    const draft = within(table).getByRole('row', { name: /Christmas relay/ });
    expect(within(draft).getByText('DRAFT')).toBeInTheDocument();
    expect(within(draft).getByText('Private')).toBeInTheDocument();
    expect(within(draft).getByText('Relay')).toBeInTheDocument();
    expect(
      within(live).getByRole('link', { name: 'Sprint Championship' })
    ).toHaveAttribute('href', '/events/e1');
    expect(screen.getByText('2 events')).toBeInTheDocument();
  });

  it('renders the mobile list with the same events', async () => {
    state.get.mockResolvedValue({ data: events });
    await renderPage();
    const lists = await screen.findAllByRole('list');
    const mobile = lists.find(list =>
      within(list).queryByText('Sprint Championship')
    )!;
    expect(within(mobile).getAllByRole('listitem')).toHaveLength(2);
    expect(
      within(mobile).getAllByRole('button', { name: /Actions for/ })
    ).toHaveLength(2);
  });

  it('filters events by the search query', async () => {
    state.get.mockResolvedValue({ data: events });
    await renderPage();
    const table = await screen.findByRole('table');
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'olomouc' },
    });
    expect(within(table).queryByText('Sprint Championship')).toBeNull();
    expect(within(table).getByText('Christmas relay')).toBeInTheDocument();
    expect(screen.getByText('1 event')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'nothing' },
    });
    expect(
      screen.getAllByText('No events match your search.').length
    ).toBeGreaterThan(0);
  });

  it('shows the empty and error states', async () => {
    state.get.mockResolvedValue({ data: [] });
    const { unmount } = await renderPage();
    expect(
      (await screen.findAllByText('You have no events yet.')).length
    ).toBeGreaterThan(0);
    unmount();
    state.get.mockRejectedValue(new Error('offline'));
    await renderPage();
    expect(
      (await screen.findAllByText('Events could not be loaded: offline')).length
    ).toBeGreaterThan(0);
  });

  it('opens the create-event dialog', async () => {
    state.get.mockResolvedValue({ data: [] });
    await renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Create event' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('MyEventsPage loading', () => {
  it('shows a loading status', async () => {
    state.get.mockReturnValue(new Promise(() => {}));
    await renderPage();
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0);
  });
});
