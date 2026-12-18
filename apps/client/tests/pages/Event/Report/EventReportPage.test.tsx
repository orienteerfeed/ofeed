import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChangelogEntry } from '@/types/reportTable';

const state = vi.hoisted(() => ({
  get: vi.fn(),
  patch: vi.fn(),
  toast: vi.fn(() => 'toast-id'),
  dismiss: vi.fn(),
}));

vi.mock('@/hooks', () => ({
  useApi: () => ({ get: state.get, patch: state.patch }),
  useEvent: () => ({ event: { name: 'Mistrovství ČR ve sprintu' } }),
}));
vi.mock('@/utils/toast', () => ({ toast: state.toast }));
vi.mock('sonner', () => ({ toast: { dismiss: state.dismiss } }));
vi.mock('@tanstack/react-router', () => ({
  useParams: () => ({ eventId: 'event' }),
  Link: ({ children }: { children: ReactNode }) => <a href="#x">{children}</a>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: unknown) =>
      typeof options === 'object' &&
      options !== null &&
      'defaultValue' in options &&
      key.includes('.Missing')
        ? String((options as { defaultValue: unknown }).defaultValue)
        : key,
    i18n: { language: 'cs' },
  }),
}));
vi.mock('@/templates/MainPageLayout', () => ({
  MainPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/molecules', () => ({ BackLink: () => null }));
vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DropdownMenuItem: ({
    children,
    onSelect,
  }: {
    children: ReactNode;
    onSelect?: () => void;
  }) => <button onClick={onSelect}>{children}</button>,
}));

type Row = ChangelogEntry;

// The organisms are owned and tested elsewhere; light stubs expose their
// callbacks so the page logic (filters, sorting, processing) is exercised.
vi.mock('@/components/organisms', () => ({
  getDisplayPreviousValue: (item: Row) => item.previousValue ?? '-',
  getDisplayNewValue: (item: Row) => item.newValue ?? '-',
  AppDataTable: ({
    data,
    renderHeader,
    renderRow,
    renderToolbar,
    renderPagination,
    emptyState,
  }: {
    data: Row[];
    renderHeader: ReactNode;
    renderRow: (item: Row) => ReactNode;
    renderToolbar: ReactNode;
    renderPagination: ReactNode;
    emptyState: ReactNode;
  }) => (
    <div>
      {renderToolbar}
      <table aria-label="changelog">
        {renderHeader}
        <tbody>{data.map(renderRow)}</tbody>
      </table>
      {data.length === 0 ? emptyState : null}
      {renderPagination}
    </div>
  ),
  AppTableEmptyState: () => <p>empty</p>,
  AppPagination: ({
    page,
    onPageChange,
  }: {
    page: number;
    onPageChange: (page: number) => void;
  }) => (
    <button onClick={() => onPageChange(page + 1)}>next-page:{page}</button>
  ),
  AppRowsPerPage: ({
    onPageSizeChange,
  }: {
    onPageSizeChange: (size: number) => void;
  }) => <button onClick={() => onPageSizeChange(1)}>page-size-1</button>,
  ReportFilters: ({
    presetFilters,
    onTogglePresetFilter,
    onRefresh,
    onClearFilters,
    onToggleProcessedVisibility,
    refreshLabel,
  }: {
    presetFilters: Array<{ key: string; label: string }>;
    onTogglePresetFilter: (key: string) => void;
    onRefresh: () => void;
    onClearFilters: () => void;
    onToggleProcessedVisibility: () => void;
    refreshLabel: string;
  }) => (
    <div>
      {presetFilters.map(filter => (
        <button
          key={filter.key}
          onClick={() => onTogglePresetFilter(filter.key)}
        >
          preset:{filter.key}
        </button>
      ))}
      <button onClick={onRefresh}>{refreshLabel}</button>
      <button onClick={onClearFilters}>clear</button>
      <button onClick={onToggleProcessedVisibility}>toggle-processed</button>
    </div>
  ),
  ReportTableHeader: ({
    onSort,
    onColumnFilterChange,
    onNumericFilterChange,
    onTypeFiltersChange,
    onOriginFiltersChange,
    onDateRangeChange,
  }: {
    onSort: (column: string) => void;
    onColumnFilterChange: (column: string, value: string) => void;
    onNumericFilterChange: (column: string, value: string) => void;
    onTypeFiltersChange: (value: string[]) => void;
    onOriginFiltersChange: (value: string[]) => void;
    onDateRangeChange: (value: unknown) => void;
  }) => (
    <thead>
      <tr>
        <th>
          {[
            'id',
            'createdAt',
            'origin',
            'type',
            'competitorId',
            'lastname',
            'firstname',
            'previousValue',
            'newValue',
          ].map(column => (
            <button key={column} onClick={() => onSort(column)}>
              sort:{column}
            </button>
          ))}
          <input
            aria-label="filter-lastname"
            onChange={event =>
              onColumnFilterChange('lastname', event.target.value)
            }
          />
          <input
            aria-label="filter-id"
            onChange={event => onNumericFilterChange('id', event.target.value)}
          />
          <button onClick={() => onTypeFiltersChange(['note_change'])}>
            type-note
          </button>
          <button onClick={() => onOriginFiltersChange(['FINISH'])}>
            origin-finish
          </button>
          <button
            onClick={() =>
              onDateRangeChange({
                range: {
                  from: new Date('2026-12-04T00:00:00'),
                  to: new Date('2026-12-04T00:00:00'),
                },
                fromTime: '14:00:00',
                toTime: '',
              })
            }
          >
            date-range
          </button>
        </th>
      </tr>
    </thead>
  ),
  ReportTableRow: ({
    item,
    onToggleProcessed,
    onRowClick,
  }: {
    item: Row;
    onToggleProcessed: (id: number, checked: boolean) => void;
    onRowClick: () => void;
  }) => (
    <tr>
      <td>row-{item.id}</td>
      <td>{item.competitor.lastname}</td>
      <td>
        <input
          type="checkbox"
          aria-label={`processed-${item.id}`}
          checked={item.processed}
          onChange={event => onToggleProcessed(item.id, event.target.checked)}
        />
        <button onClick={onRowClick}>open-{item.id}</button>
      </td>
    </tr>
  ),
  AppTableHeader: ({
    columns,
    onSort,
  }: {
    columns: Array<{ id: string; label: string }>;
    onSort: (id: string) => void;
  }) => (
    <thead>
      <tr>
        {columns.map(column => (
          <th key={column.id}>
            <button onClick={() => onSort(column.id)}>
              dialog-sort:{column.id}
            </button>
          </th>
        ))}
      </tr>
    </thead>
  ),
}));

import { EventReportPage } from '@/pages/Event/Report/EventReportPage';

function entry(id: number, type: string, overrides: Partial<Row> = {}): Row {
  return {
    id,
    competitorId: 100 + (id % 3),
    competitor: {
      lastname: `Novák${id}`,
      firstname: 'Jan',
      classId: 1,
      class: { name: 'H21E' },
    },
    origin: id % 2 ? 'START' : 'FINISH',
    type,
    previousValue: `old${id}`,
    newValue: `new${id}`,
    createdAt: `2026-12-04T1${id % 10}:00:00Z`,
    processed: false,
    processedAt: null,
    ...overrides,
  };
}

const rows: Row[] = [
  entry(1, 'si_card_change'),
  entry(2, 'note_change'),
  entry(3, 'late_start_change'),
  entry(4, 'status_change', { newValue: 'DidNotStart', competitorId: 104 }),
  entry(5, 'class_change', { processed: true }),
];

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <EventReportPage />
    </QueryClientProvider>
  );
}

const visibleRows = () =>
  screen
    .queryAllByText(/^row-\d+$/)
    .map(element => element.textContent?.replace('row-', ''));

beforeEach(() => {
  vi.clearAllMocks();
  state.get.mockResolvedValue({ data: rows });
  state.patch.mockResolvedValue({});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('EventReportPage', () => {
  it('loads the changelog and renders the heading and rows newest first', async () => {
    renderPage();
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Pages.Event.Report.Title',
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Mistrovství ČR ve sprintu')).toBeInTheDocument();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    expect(visibleRows()[0]).toBe('5');
    expect(state.get).toHaveBeenCalledTimes(1);
  });

  it('filters by presets, hides processed rows and clears filters', async () => {
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    fireEvent.click(screen.getByText('preset:si_card_change'));
    expect(visibleRows()).toEqual(['1']);
    fireEvent.click(screen.getByText('preset:note_change'));
    expect(visibleRows()).toEqual(['2', '1']);
    fireEvent.click(screen.getByText('preset:note_change'));
    fireEvent.click(screen.getByText('preset:si_card_change'));
    expect(visibleRows()).toHaveLength(5);
    fireEvent.click(screen.getByText('preset:late_start_change'));
    expect(visibleRows()).toEqual(['3']);
    fireEvent.click(screen.getByText('preset:did_not_start'));
    expect(visibleRows()).toEqual(['4', '3']);
    fireEvent.click(screen.getByText('preset:all'));
    expect(visibleRows()).toHaveLength(5);
    fireEvent.click(screen.getByText('toggle-processed'));
    expect(visibleRows()).not.toContain('5');
    fireEvent.click(screen.getByText('toggle-processed'));
    fireEvent.click(screen.getByText('type-note'));
    expect(visibleRows()).toEqual(['2']);
    fireEvent.click(screen.getByText('clear'));
    fireEvent.click(screen.getByText('origin-finish'));
    expect(visibleRows()).toEqual(['4', '2']);
    fireEvent.click(screen.getByText('clear'));
    fireEvent.change(screen.getByLabelText('filter-lastname'), {
      target: { value: 'NOVÁK3' },
    });
    expect(visibleRows()).toEqual(['3']);
    fireEvent.click(screen.getByText('clear'));
    fireEvent.change(screen.getByLabelText('filter-id'), {
      target: { value: '#2x' },
    });
    expect(visibleRows()).toEqual(['2']);
    fireEvent.click(screen.getByText('clear'));
    fireEvent.click(screen.getByText('date-range'));
    expect(visibleRows().length).toBeLessThan(5);
  });

  it('sorts by each column in both directions', async () => {
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    fireEvent.click(screen.getByText('sort:id'));
    expect(visibleRows()).toEqual(['1', '2', '3', '4', '5']);
    fireEvent.click(screen.getByText('sort:id'));
    expect(visibleRows()).toEqual(['5', '4', '3', '2', '1']);
    for (const column of [
      'createdAt',
      'origin',
      'type',
      'competitorId',
      'lastname',
      'firstname',
      'previousValue',
      'newValue',
    ]) {
      fireEvent.click(screen.getByText(`sort:${column}`));
      expect(visibleRows()).toHaveLength(5);
    }
    fireEvent.click(screen.getByText('sort:lastname'));
    expect(visibleRows()[0]).toBe('1');
    fireEvent.click(screen.getByText('sort:lastname'));
    expect(visibleRows()[0]).toBe('5');
  });

  it('marks a change as processed and lets the user undo it', async () => {
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    fireEvent.click(screen.getByLabelText('processed-1'));
    expect(screen.getByLabelText('processed-1')).toBeChecked();
    await waitFor(() =>
      expect(state.patch).toHaveBeenCalledWith(expect.any(String), {
        processed: true,
      })
    );
    const call = state.toast.mock.calls.at(-1) as unknown as [
      { action: { onClick: () => void } },
    ];
    call[0].action.onClick();
    expect(state.dismiss).toHaveBeenCalledWith('toast-id');
    await waitFor(() =>
      expect(state.patch).toHaveBeenCalledWith(expect.any(String), {
        processed: false,
      })
    );
    expect(screen.getByLabelText('processed-1')).not.toBeChecked();
  });

  it('reverts the optimistic update when saving fails', async () => {
    state.patch.mockRejectedValue(new Error('offline'));
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    fireEvent.click(screen.getByLabelText('processed-2'));
    await waitFor(() =>
      expect(screen.getByLabelText('processed-2')).not.toBeChecked()
    );
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Pages.Event.Report.ProcessedToast.Error',
      })
    );
    fireEvent.click(screen.getByLabelText('processed-5'));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Pages.Event.Report.ProcessedToast.UndoError',
        })
      )
    );
  });

  it('opens the competitor history dialog and sorts it', async () => {
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    fireEvent.click(screen.getByText('open-1'));
    const dialog = await screen.findByRole('dialog');
    expect(
      within(dialog).getByText('Pages.Event.Report.CompetitorChangesTitle')
    ).toBeInTheDocument();
    expect(within(dialog).getByText('H21E')).toBeInTheDocument();
    for (const column of [
      'createdAt',
      'type',
      'origin',
      'previousValue',
      'newValue',
    ]) {
      fireEvent.click(within(dialog).getByText(`dialog-sort:${column}`));
      fireEvent.click(within(dialog).getByText(`dialog-sort:${column}`));
    }
    expect(within(dialog).getAllByText(/^new\d$/).length).toBeGreaterThan(0);
  });

  it('exports CSV and prints a branded report', async () => {
    const createObjectURL = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    const doc = { open: vi.fn(), write: vi.fn(), close: vi.fn() };
    const popup = { document: doc, focus: vi.fn(), print: vi.fn() };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    fireEvent.click(
      screen.getAllByText('Pages.Event.Report.Buttons.ExportCsv')[0]!
    );
    expect(click).toHaveBeenCalled();
    expect(createObjectURL).toHaveBeenCalled();
    fireEvent.click(
      screen.getAllByText('Pages.Event.Report.Buttons.ExportPdf')[0]!
    );
    const html = String(doc.write.mock.calls[0]?.[0]);
    expect(html).toContain('lang="cs"');
    expect(html).toContain('Novák1');
    expect(popup.print).toHaveBeenCalled();
  });

  it('labels the mobile actions menu and pages results', async () => {
    renderPage();
    await waitFor(() => expect(visibleRows()).toHaveLength(5));
    expect(
      screen.getByRole('button', {
        name: 'Pages.Event.Report.Buttons.MoreActions',
      })
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText('page-size-1'));
    expect(visibleRows()).toHaveLength(1);
    fireEvent.click(screen.getByText('next-page:1'));
    expect(screen.getByText('next-page:2')).toBeInTheDocument();
    // Requests closer than 300 ms reuse the previous response.
    await new Promise(resolve => setTimeout(resolve, 350));
    fireEvent.click(screen.getByText('Pages.Event.Report.AutoRefresh'));
    await waitFor(() => expect(state.get).toHaveBeenCalledTimes(2));
  });

  it('shows the empty state when no changes exist', async () => {
    state.get.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByText('empty')).toBeInTheDocument();
  });
});
