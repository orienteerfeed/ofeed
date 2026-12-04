import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  registrations: vi.fn(),
  clubs: vi.fn(),
  sync: vi.fn(),
  invalidate: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
}));
vi.mock('@/templates', async () => ({
  AdminPageLayout: (await import('./admin-test-support')).AdminPageLayoutStub,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock(
  '@/components/ui/select',
  async () => (await import('./admin-test-support')).selectModule
);
vi.mock('@/components/molecules', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/molecules')>()),
  // Render both tab panels so each table can be exercised directly.
  Tabs: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/organisms', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/organisms')>()),
  AppRowsPerPage: (await import('./admin-test-support')).RowsPerPageStub,
}));
vi.mock('@/pages/Admin/admin.hooks', () => ({
  useAdminRegistrationSyncStatusQuery: mocks.status,
  useAdminRegistrationsQuery: mocks.registrations,
  useAdminRegistrationClubsQuery: mocks.clubs,
  useAdminRegistrationOrisSyncMutation: () => ({
    mutateAsync: mocks.sync,
    isPending: false,
  }),
}));

import { AdminRegistrationsPage } from '@/pages/Admin/AdminRegistrationsPage';

beforeEach(() => {
  mocks.status.mockReturnValue({
    data: {
      registrations: [
        {
          source: 'ORIS',
          sport: 'OB',
          year: 2026,
          lastCheckedAt: '2026-12-01T10:00:00.000Z',
          lastSuccessfulSyncAt: '2026-12-01T10:00:00.000Z',
          lastStatus: 'SUCCESS',
          lastError: null,
          recordCount: 15000,
        },
      ],
      clubs: {
        source: 'ORIS',
        lastCheckedAt: null,
        lastSuccessfulSyncAt: null,
        lastStatus: 'ERROR',
        lastError: 'ORIS timeout',
        recordCount: null,
      },
    },
  });
  mocks.registrations.mockReturnValue({
    data: {
      total: 60,
      items: [
        {
          id: 1,
          source: 'ORIS',
          registration: 'ZBM8001',
          firstname: 'Petr',
          lastname: 'Svoboda',
          birthYear: null,
          license: 'A',
          gender: 'M',
          organisation: null,
          card: 123456,
          sport: 'OB',
          year: 2026,
          syncedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    },
    isLoading: false,
    error: null,
  });
  mocks.clubs.mockReturnValue({
    data: {
      total: 60,
      items: [
        {
          id: 1,
          source: 'ORIS',
          externalId: '205',
          name: 'SK Brno',
          abbr: 'ZBM',
          region: 'JM',
          syncedAt: '2026-12-01T10:00:00.000Z',
        },
      ],
    },
    isLoading: false,
    error: null,
  });
  mocks.sync.mockResolvedValue({
    scope: 'CLUBS',
    sport: 'OB',
    year: 2026,
    registrationsSynced: null,
    clubsSynced: 12,
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:01:00.000Z',
  });
});
afterEach(() => {
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe('AdminRegistrationsPage', () => {
  it('shows sync state cards and both tables', () => {
    render(<AdminRegistrationsPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Admin.Registrations.Title',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Admin.Registrations.Status.SUCCESS')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Admin.Registrations.Status.ERROR')
    ).toBeInTheDocument();
    expect(screen.getByText('ORIS timeout')).toBeInTheDocument();
    expect(
      screen.getByText('Pages.Admin.Registrations.NeverSynced')
    ).toBeInTheDocument();
    expect(screen.getByText('ZBM8001')).toBeInTheDocument();
    expect(screen.getByText('Petr Svoboda')).toBeInTheDocument();
    expect(screen.getByText('SK Brno')).toBeInTheDocument();
  });

  it('debounces searches and pages both tables', async () => {
    vi.useFakeTimers();
    render(<AdminRegistrationsPage />);

    fireEvent.change(
      screen.getByPlaceholderText(
        'Pages.Admin.Registrations.SearchPlaceholder'
      ),
      { target: { value: 'Svo' } }
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        'Pages.Admin.Registrations.ClubSearchPlaceholder'
      ),
      { target: { value: 'Brno' } }
    );
    await act(async () => {
      vi.advanceTimersByTime(300);
    });
    expect(mocks.registrations).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'Svo' })
    );
    expect(mocks.clubs).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'Brno' })
    );

    const [registrationRows, clubRows] = screen.getAllByRole('button', {
      name: 'rows 50',
    });
    fireEvent.click(registrationRows!);
    fireEvent.click(clubRows!);
    const pageTwo = screen.getAllByRole('button', { name: '2' });
    fireEvent.click(pageTwo[0]!);
    fireEvent.click(pageTwo[1]!);
    expect(mocks.registrations).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, limit: 50 })
    );
    expect(mocks.clubs).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, limit: 50 })
    );
  });

  it('forces an ORIS sync with the chosen scope', async () => {
    render(<AdminRegistrationsPage />);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.Registrations.Actions.ForceSync',
      })
    );
    expect(
      await screen.findByText('Pages.Admin.Registrations.SyncDialog.Title')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('option', {
        name: 'Pages.Admin.Registrations.SyncDialog.ScopeClubs',
      })
    );
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Registrations.Actions.ForceSync',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.sync).toHaveBeenCalledWith({ scope: 'CLUBS', sport: 'OB' })
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'success' })
      )
    );
    expect(mocks.invalidate).toHaveBeenCalledWith({
      queryKey: ['admin', 'registrations'],
    });
  });

  it('reports a failed sync and can be cancelled', async () => {
    mocks.sync.mockRejectedValue('boom');
    render(<AdminRegistrationsPage />);
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.Registrations.Actions.ForceSync',
      })
    );
    await screen.findByText('Pages.Admin.Registrations.SyncDialog.Title');
    fireEvent.click(
      screen
        .getAllByRole('button', {
          name: 'Pages.Admin.Registrations.Actions.ForceSync',
        })
        .at(-1)!
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Pages.Admin.Registrations.Toast.UnknownError',
        })
      )
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Admin.Registrations.Actions.Cancel',
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    );
  });

  it('clamps pages when totals shrink and handles missing status', () => {
    mocks.status.mockReturnValue({ data: undefined });
    const { rerender } = render(<AdminRegistrationsPage />);
    const pageThree = screen.getAllByRole('button', { name: '3' });
    fireEvent.click(pageThree[0]!);
    fireEvent.click(pageThree[1]!);
    mocks.registrations.mockReturnValue({
      data: { total: 1, items: [] },
      isLoading: false,
      error: null,
    });
    mocks.clubs.mockReturnValue({
      data: { total: 1, items: [] },
      isLoading: false,
      error: null,
    });
    rerender(<AdminRegistrationsPage />);
    expect(mocks.registrations).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1 })
    );
    expect(mocks.clubs).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 1 })
    );
  });
});
