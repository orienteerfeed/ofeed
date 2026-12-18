import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  snapshotDetail: vi.fn(),
  eventDetail: vi.fn(),
  upload: vi.fn(),
  sync: vi.fn(),
  clearSnapshots: vi.fn(),
  clearEvents: vi.fn(),
  invalidate: vi.fn(),
  toast: vi.fn(),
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
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidate }),
}));
vi.mock('@/utils', () => ({ toast: mocks.toast }));
vi.mock(
  '@/components/ui/select',
  async () => (await import('./admin-test-support')).selectModule
);
vi.mock('@/components/ui/tabs', () => ({
  Tabs: ({
    children,
    onValueChange,
  }: {
    children: ReactNode;
    onValueChange: (value: string) => void;
  }) => (
    <div>
      <button type="button" onClick={() => onValueChange('eventResults')}>
        switch tab
      </button>
      {children}
    </div>
  ),
  TabsList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  TabsTrigger: ({ children }: { children: ReactNode }) => (
    <span>{children}</span>
  ),
  TabsContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/molecules', async importOriginal => ({
  ...(await importOriginal<typeof import('@/components/molecules')>()),
  DragDropContainer: ({
    onUpload,
    onDelete,
  }: {
    onUpload: (files: Array<{ name: string; blob: Blob }>) => void;
    onDelete: (index: number) => void;
  }) => (
    <div>
      <button
        type="button"
        onClick={() =>
          onUpload([
            { name: 'ranking.csv', blob: new Blob(['a;b']) },
            { name: 'extra.csv', blob: new Blob(['c']) },
          ])
        }
      >
        add file
      </button>
      <button type="button" onClick={() => onDelete(0)}>
        remove file
      </button>
    </div>
  ),
}));
vi.mock('@/pages/Admin/admin.hooks', () => ({
  useAdminCzechRankingOverviewQuery: mocks.overview,
  useAdminCzechRankingSnapshotDetailQuery: mocks.snapshotDetail,
  useAdminCzechRankingEventDetailQuery: mocks.eventDetail,
  useAdminCzechRankingSnapshotUploadMutation: () => ({
    mutateAsync: mocks.upload,
    isPending: false,
  }),
  useAdminCzechRankingOrisSyncMutation: () => ({
    mutateAsync: mocks.sync,
    isPending: false,
  }),
  useAdminCzechRankingClearSnapshotsMutation: () => ({
    mutateAsync: mocks.clearSnapshots,
  }),
  useAdminCzechRankingClearEventResultsMutation: () => ({
    mutateAsync: mocks.clearEvents,
  }),
}));

import { AdminCzechRankingPage } from '@/pages/Admin/AdminCzechRankingPage';
import { pickMonth } from '../../utils/pickers';

const snapshot = {
  rankingType: 'FOREST' as const,
  rankingCategory: 'M' as const,
  validForMonth: '2026-11-01T00:00:00.000Z',
  entriesCount: 900,
  updatedAt: '2026-11-02T10:00:00.000Z',
  leaderName: 'Petr Svoboda',
  leaderRegistration: 'ZBM8001',
};
const eventDataset = {
  externalEventId: '8123',
  localEventId: 'evt-1',
  localEventName: 'Sprint Cup',
  eventDate: '2026-10-04T00:00:00.000Z',
  rankingType: 'SPRINT' as const,
  rankingCategory: 'F' as const,
  resultCount: 40,
  syncedAt: '2026-10-05T10:00:00.000Z',
};

beforeEach(() => {
  mocks.overview.mockReturnValue({
    data: {
      summary: {
        snapshotDatasetCount: 1,
        snapshotEntryCount: 900,
        eventDatasetCount: 2,
        eventResultCount: 40,
      },
      snapshotDatasets: [snapshot],
      eventResultDatasets: [
        eventDataset,
        {
          ...eventDataset,
          externalEventId: '9000',
          localEventId: null,
          localEventName: null,
        },
      ],
    },
    isLoading: false,
    error: null,
  });
  mocks.snapshotDetail.mockImplementation(params => ({
    data: params
      ? {
          dataset: snapshot,
          items: [
            {
              id: 1,
              ...snapshot,
              place: 1,
              firstName: 'Petr',
              lastName: 'Svoboda',
              registration: 'ZBM8001',
              points: 1200,
              rankIndex: 1,
            },
          ],
        }
      : undefined,
    isLoading: false,
    error: null,
  }));
  mocks.eventDetail.mockImplementation(params => ({
    data: params
      ? {
          dataset: eventDataset,
          items: [
            {
              id: 1,
              externalEventId: '8123',
              eventDate: eventDataset.eventDate,
              rankingType: 'SPRINT',
              rankingCategory: 'F',
              className: 'D21E',
              competitorName: 'Eva Mala',
              registration: 'ZBM9051',
              place: null,
              time: null,
              rankingPoints: 1100,
              rankingReferenceValue: null,
              syncedAt: eventDataset.syncedAt,
            },
          ],
        }
      : undefined,
    isLoading: false,
    error: null,
  }));
  mocks.upload.mockResolvedValue({ importedEntries: 900 });
  mocks.sync.mockResolvedValue({ syncedEvents: 3 });
  mocks.clearSnapshots.mockResolvedValue({ deletedCount: 1 });
  mocks.clearEvents.mockResolvedValue({ deletedCount: 2 });
});
afterEach(() => vi.clearAllMocks());

const click = (name: string, index = 0) =>
  fireEvent.click(screen.getAllByRole('button', { name })[index]!);
const clickLast = (name: string) =>
  fireEvent.click(screen.getAllByRole('button', { name }).at(-1)!);

describe('AdminCzechRankingPage', () => {
  it('renders summary cards and both dataset tables', () => {
    render(<AdminCzechRankingPage />);

    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Admin.CzechRanking.Title',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Petr Svoboda')).toBeInTheDocument();
    expect(screen.getByText('ORIS ID: 8123')).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'Pages.Admin.CzechRanking.Actions.OpenEvent',
      })
    ).toHaveAttribute('href', '/events/evt-1');
    fireEvent.click(screen.getByRole('button', { name: 'switch tab' }));
  });

  it('shows the overview error', () => {
    mocks.overview.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('ranking down'),
    });
    render(<AdminCzechRankingPage />);
    expect(screen.getAllByText('ranking down').length).toBeGreaterThan(0);
  });

  it('opens snapshot and event detail dialogs', async () => {
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.ViewData', 0);
    expect(
      await screen.findByText('Pages.Admin.CzechRanking.Detail.SnapshotTitle')
    ).toBeInTheDocument();
    expect(screen.getByText('1200')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('Pages.Admin.CzechRanking.Actions.ViewData', 1);
    expect(
      await screen.findByText(
        'Pages.Admin.CzechRanking.Detail.EventResultsTitle'
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Eva Mala')).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows detail loading and error states', async () => {
    mocks.snapshotDetail.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    });
    mocks.eventDetail.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: 'event detail failed',
    });
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.ViewData', 0);
    expect(
      await screen.findByText('Pages.Admin.CzechRanking.Detail.Loading')
    ).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('Pages.Admin.CzechRanking.Actions.ViewData', 1);
    expect(await screen.findByText('event detail failed')).toBeInTheDocument();
  });

  it('shows a snapshot detail error and event loading state', async () => {
    mocks.snapshotDetail.mockReturnValue({
      data: undefined,
      isLoading: false,
      error: new Error('snapshot detail failed'),
    });
    mocks.eventDetail.mockReturnValue({
      data: undefined,
      isLoading: true,
      error: null,
    });
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.ViewData', 0);
    expect(
      await screen.findByText('snapshot detail failed')
    ).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('Pages.Admin.CzechRanking.Actions.ViewData', 1);
    expect(
      await screen.findByText('Pages.Admin.CzechRanking.Detail.Loading')
    ).toBeInTheDocument();
  });

  it('uploads a snapshot after validating the file', async () => {
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.UploadSnapshot');
    expect(
      await screen.findByText('Pages.Admin.CzechRanking.UploadDialog.Title')
    ).toBeInTheDocument();

    clickLast('Pages.Admin.CzechRanking.Actions.UploadSnapshot');
    expect(mocks.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Pages.Admin.CzechRanking.UploadDialog.MissingFile',
      })
    );

    fireEvent.click(screen.getByRole('option', { name: 'SPRINT' }));
    fireEvent.click(screen.getByRole('option', { name: 'F' }));
    await pickMonth(
      screen.getByLabelText(
        'Pages.Admin.CzechRanking.UploadDialog.ValidForMonth'
      ),
      '2026-11'
    );
    fireEvent.click(screen.getByRole('button', { name: 'add file' }));
    clickLast('Pages.Admin.CzechRanking.Actions.UploadSnapshot');

    await waitFor(() =>
      expect(mocks.upload).toHaveBeenCalledWith(
        expect.objectContaining({
          rankingType: 'SPRINT',
          rankingCategory: 'F',
          validForMonth: '2026-11',
          fileName: 'ranking.csv',
        })
      )
    );
    await waitFor(() =>
      expect(mocks.invalidate).toHaveBeenCalledWith({
        queryKey: ['admin', 'czech-ranking'],
      })
    );
  });

  it('reports upload failures and resets on cancel', async () => {
    mocks.upload.mockRejectedValue(new Error('bad csv'));
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.UploadSnapshot');
    await screen.findByText('Pages.Admin.CzechRanking.UploadDialog.Title');
    fireEvent.click(screen.getByRole('button', { name: 'add file' }));
    clickLast('Pages.Admin.CzechRanking.Actions.UploadSnapshot');
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'bad csv' })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'remove file' }));
    clickLast('Pages.Admin.CzechRanking.Actions.Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    click('Pages.Admin.CzechRanking.Actions.UploadSnapshot');
    await screen.findByText('Pages.Admin.CzechRanking.UploadDialog.Title');
    // The first Escape may only dismiss a focused help tooltip.
    await waitFor(() => {
      const dialog = screen.queryByRole('dialog');
      if (dialog) fireEvent.keyDown(dialog, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('forces an ORIS sync and reports failures', async () => {
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.ForceSync');
    await screen.findByText('Pages.Admin.CzechRanking.SyncDialog.Title');
    fireEvent.click(
      screen.getByRole('option', {
        name: 'Pages.Admin.CzechRanking.SyncDialog.ScopeSprint',
      })
    );
    clickLast('Pages.Admin.CzechRanking.Actions.ForceSync');
    await waitFor(() => expect(mocks.sync).toHaveBeenCalledWith('SPRINT'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    mocks.sync.mockRejectedValue('offline');
    click('Pages.Admin.CzechRanking.Actions.ForceSync');
    await screen.findByText('Pages.Admin.CzechRanking.SyncDialog.Title');
    clickLast('Pages.Admin.CzechRanking.Actions.ForceSync');
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Admin.CzechRanking.Toast.SyncErrorTitle',
        })
      )
    );
    clickLast('Pages.Admin.CzechRanking.Actions.Cancel');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('clears one or all snapshot datasets', async () => {
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.Clear', 0);
    await screen.findByText(
      'Pages.Admin.CzechRanking.Confirm.ClearSnapshotDescription'
    );
    clickLast('Pages.Admin.CzechRanking.Actions.Clear');
    await waitFor(() =>
      expect(mocks.clearSnapshots).toHaveBeenCalledWith({
        rankingType: 'FOREST',
        rankingCategory: 'M',
        validForMonth: expect.stringMatching(/^2026-1[01]$/),
      })
    );

    click('Pages.Admin.CzechRanking.Actions.ClearAllSnapshots');
    await screen.findByText(
      'Pages.Admin.CzechRanking.Confirm.ClearAllSnapshotsDescription'
    );
    mocks.clearSnapshots.mockRejectedValueOnce(new Error('locked'));
    clickLast('Pages.Admin.CzechRanking.Actions.Clear');
    await waitFor(() =>
      expect(mocks.clearSnapshots).toHaveBeenLastCalledWith(undefined)
    );
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'locked' })
      )
    );
  });

  it('clears one or all event result datasets', async () => {
    render(<AdminCzechRankingPage />);
    click('Pages.Admin.CzechRanking.Actions.Clear', 1);
    await screen.findByText(
      'Pages.Admin.CzechRanking.Confirm.ClearEventResultsDescription'
    );
    clickLast('Pages.Admin.CzechRanking.Actions.Clear');
    await waitFor(() =>
      expect(mocks.clearEvents).toHaveBeenCalledWith({
        externalEventId: '8123',
        rankingType: 'SPRINT',
        rankingCategory: 'F',
      })
    );

    click('Pages.Admin.CzechRanking.Actions.ClearAllEventResults');
    await screen.findByText(
      'Pages.Admin.CzechRanking.Confirm.ClearAllEventResultsDescription'
    );
    mocks.clearEvents.mockRejectedValueOnce('nope');
    clickLast('Pages.Admin.CzechRanking.Actions.Clear');
    await waitFor(() =>
      expect(mocks.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Admin.CzechRanking.Toast.ClearEventResultsErrorTitle',
          description: 'Pages.Admin.CzechRanking.Toast.UnknownError',
        })
      )
    );
  });
});
