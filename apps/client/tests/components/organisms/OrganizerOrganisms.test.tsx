import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string } | string) =>
      typeof options === 'object' && options?.defaultValue
        ? `${key}|${options.defaultValue}`
        : key,
    i18n: { language: 'en' },
  }),
}));

vi.mock('@tanstack/react-form', () => {
  let value = '';
  return {
    useForm: () => ({}),
    useField: ({
      validators,
    }: {
      validators: {
        onChange: (arg: { value: unknown }) => string | undefined;
        onBlur: (arg: { value: unknown }) => string | undefined;
      };
    }) => ({
      get state() {
        const error =
          validators.onBlur({ value }) ?? validators.onChange({ value });
        return { value, meta: { errors: error ? [error] : [] } };
      },
      handleChange: (next: string) => {
        value = next;
      },
      handleBlur: () => undefined,
    }),
  };
});

import { Alert } from '@/components/organisms/Alert';
import { AppDataTable } from '@/components/organisms/AppDataTable';
import { AppPagination } from '@/components/organisms/AppPagination';
import { AppTableHeader } from '@/components/organisms/AppTableHeader';
import { AppTableRow } from '@/components/organisms/AppTableRow';
import { AutoCompleteField } from '@/components/organisms/AutoCompleteField';
import { CountdownTimer } from '@/components/organisms/CountdownTimer';
import { FloatingBadge } from '@/components/organisms/FloatingBadge';
import {
  ReportFilters,
  type PresetFilter,
} from '@/components/organisms/ReportFilters';
import {
  getDisplayNewValue,
  getDisplayPreviousValue,
  ReportTableRow,
} from '@/components/organisms/ReportTableRow';
import { SportIdentReader } from '@/components/organisms/SportIdentReader';
import { Table, TableBody } from '@/components/ui/table';
import type { ChangelogEntry, SortColumn } from '@/types/reportTable';

afterEach(() => {
  vi.useRealTimers();
});

describe('Alert', () => {
  it.each(['success', 'info', 'warning', 'error'] as const)(
    'renders a %s alert with an icon, title and description',
    severity => {
      const { container } = render(
        <Alert severity={severity} variant="outlined" title="Heads up">
          Body text
        </Alert>
      );
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Heads up');
      expect(alert).toHaveTextContent('Body text');
      expect(container.querySelector('svg')).toHaveAttribute(
        'aria-hidden',
        'true'
      );
    }
  );

  it('supports filled and default variants without a title', () => {
    const { rerender } = render(<Alert variant="filled">Only body</Alert>);
    expect(screen.getByRole('alert')).toHaveTextContent('Only body');
    rerender(<Alert title="Only title" />);
    expect(screen.getByRole('alert')).toHaveTextContent('Only title');
  });
});

describe('AppDataTable', () => {
  const header = (
    <thead>
      <tr>
        <th>Name</th>
      </tr>
    </thead>
  );

  it('shows loading, error and empty states', () => {
    const base = {
      data: [] as string[],
      columnCount: 1,
      renderHeader: header,
      renderRow: (item: string) => (
        <tr key={item}>
          <td>{item}</td>
        </tr>
      ),
    };
    const { rerender } = render(<AppDataTable {...base} isLoading />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Organisms.AppDataTable.Loading'
    );
    rerender(<AppDataTable {...base} isLoading={false} error="boom" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Organisms.AppDataTable.Error'
    );
    rerender(<AppDataTable {...base} isLoading={false} />);
    expect(
      screen.getByText(/Organisms\.AppDataTable\.Empty/)
    ).toBeInTheDocument();
  });

  it('renders rows, toolbar and pagination and restores column order', () => {
    localStorage.setItem('order-key', JSON.stringify(['b', 'a']));
    const onColumnOrderChange = vi.fn();
    render(
      <AppDataTable
        data={['Alpha', 'Beta']}
        isLoading={false}
        columnCount={1}
        renderHeader={header}
        renderRow={item => (
          <tr key={item}>
            <td>{item}</td>
          </tr>
        )}
        renderToolbar={<span>Toolbar</span>}
        renderPagination={<span>Pager</span>}
        columnOrder={['a', 'b']}
        onColumnOrderChange={onColumnOrderChange}
        columnOrderStorageKey="order-key"
      />
    );
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.getByText('Toolbar')).toBeInTheDocument();
    expect(screen.getByText('Pager')).toBeInTheDocument();
    expect(onColumnOrderChange).toHaveBeenCalledWith(['b', 'a']);
  });
});

describe('AppPagination', () => {
  it('navigates pages and marks the current page', () => {
    const onPageChange = vi.fn();
    render(
      <AppPagination
        page={5}
        pageSize={10}
        totalItems={200}
        onPageChange={onPageChange}
      />
    );
    const nav = screen.getByRole('navigation', {
      name: 'Pages.Event.Report.Pagination.Label',
    });
    expect(within(nav).getByRole('button', { name: '5' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(nav).getAllByText('…')).toHaveLength(2);
    fireEvent.click(
      screen.getByRole('button', { name: 'Pages.Event.Report.Pagination.Next' })
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Pages.Event.Report.Pagination.Previous',
      })
    );
    fireEvent.click(screen.getByRole('button', { name: '20' }));
    expect(onPageChange.mock.calls).toEqual([[6], [4], [20]]);
  });

  it('disables navigation on a single page', () => {
    render(
      <AppPagination
        page={1}
        pageSize={10}
        totalItems={3}
        onPageChange={vi.fn()}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Pages.Event.Report.Pagination.Next' })
    ).toBeDisabled();
  });
});

describe('AppTableHeader and AppTableRow', () => {
  it('sorts, reorders by drag and drop and renders a clickable row', () => {
    const onSort = vi.fn();
    const onColumnOrderChange = vi.fn();
    const onRowClick = vi.fn();
    render(
      <Table>
        <AppTableHeader
          columns={[
            { id: 'a', label: 'Col A', sortable: true, filter: <span>F</span> },
            { id: 'b', label: 'Col B', sortable: true },
            { id: 'c', label: 'Col C' },
          ]}
          columnOrder={['a', 'b']}
          onColumnOrderChange={onColumnOrderChange}
          sortConfig={{ column: 'a', direction: 'desc' }}
          onSort={onSort}
          leadingCell={<span>Lead</span>}
        />
        <TableBody>
          <AppTableRow
            leadingCell={<span>check</span>}
            columnOrder={['a', 'b']}
            cellByColumn={{ a: 'Cell A', b: 'Cell B' }}
            onRowClick={onRowClick}
          />
        </TableBody>
      </Table>
    );
    fireEvent.click(screen.getByRole('button', { name: /Col A/ }));
    fireEvent.click(screen.getByRole('button', { name: /Col B/ }));
    expect(onSort.mock.calls).toEqual([['a'], ['b']]);
    expect(screen.getByText('Col C')).toBeInTheDocument();

    const handles = screen.getAllByLabelText('Components.Table.DragColumn');
    const headers = screen.getAllByRole('columnheader');
    const dataTransfer = {
      setData: vi.fn(),
      getData: vi.fn(() => 'a'),
      effectAllowed: '',
      dropEffect: '',
    };
    fireEvent.dragStart(handles[0]!, { dataTransfer });
    fireEvent.dragOver(headers[2]!, { dataTransfer });
    fireEvent.drop(headers[2]!, { dataTransfer });
    fireEvent.dragEnd(handles[0]!, { dataTransfer });
    expect(onColumnOrderChange).toHaveBeenCalledWith(['b', 'a']);

    const row = screen.getByRole('button', { name: /Cell A/ });
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: 'x' });
    expect(onRowClick).toHaveBeenCalledTimes(2);
  });
});

describe('CountdownTimer', () => {
  it('counts down to the expiry date with labelled units', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    render(<CountdownTimer expiryDate="2026-01-02T03:04:05Z" />);
    expect(screen.getByText('Timer.Days')).toHaveTextContent('01');
    expect(screen.getByText('Timer.Hours')).toHaveTextContent('03');
    expect(screen.getByText('Timer.Minutes')).toHaveTextContent('04');
    expect(screen.getByText('Timer.Seconds')).toHaveTextContent('05');
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.getByText('Timer.Seconds')).toHaveTextContent('04');
  });

  it('shows zeros after expiry', () => {
    render(<CountdownTimer expiryDate={new Date(0)} />);
    expect(screen.getByText('Timer.Days')).toHaveTextContent('00');
  });
});

describe('FloatingBadge', () => {
  it('appears when scrolling back up and hides at the top', () => {
    vi.useFakeTimers();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      window.setTimeout(() => cb(0), 0);
      return 0;
    });
    const onShow = vi.fn();
    const onHide = vi.fn();
    render(
      <FloatingBadge
        title="Back to top"
        variant="success"
        position="bottom"
        duration={500}
        onShow={onShow}
        onHide={onHide}
      />
    );
    expect(screen.getByText('Back to top')).toBeInTheDocument();
    for (const value of [800, 400]) {
      act(() => {
        Object.defineProperty(window, 'scrollY', {
          value,
          configurable: true,
        });
        window.dispatchEvent(new Event('scroll'));
        vi.advanceTimersByTime(1);
      });
    }
    expect(onShow).toHaveBeenCalledTimes(1);
    act(() => {
      Object.defineProperty(window, 'scrollY', {
        value: 300,
        configurable: true,
      });
      window.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(1);
    });
    act(() => {
      Object.defineProperty(window, 'scrollY', {
        value: 0,
        configurable: true,
      });
      window.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(1);
    });
    expect(onHide).toHaveBeenCalled();
  });

  it('renders without an icon for the warning variant', () => {
    render(<FloatingBadge title="Note" variant="warning" showIcon={false} />);
    expect(screen.getByText('Note')).toBeInTheDocument();
  });
});

describe('SportIdentReader', () => {
  const originalUsb = Object.getOwnPropertyDescriptor(navigator, 'usb');

  afterEach(() => {
    if (originalUsb) Object.defineProperty(navigator, 'usb', originalUsb);
    else delete (navigator as { usb?: unknown }).usb;
  });

  it('shows the unsupported state without WebUSB', () => {
    delete (navigator as { usb?: unknown }).usb;
    render(<SportIdentReader />);
    expect(
      screen.getByRole('heading', { name: 'Organisms.SportIdentReader.Title' })
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Organisms.SportIdentReader.Status.Disconnected'
    );
    expect(
      screen.getByRole('button', {
        name: 'Organisms.SportIdentReader.NotSupported',
      })
    ).toBeDisabled();
  });

  it('connects, reads a punch and disconnects', async () => {
    const device = {
      opened: true,
      configuration: null,
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
      transferIn: vi.fn(async () => ({
        data: new DataView(new TextEncoder().encode('PUNCH 31').buffer),
      })),
    };
    Object.defineProperty(navigator, 'usb', {
      configurable: true,
      value: { requestDevice: vi.fn(async () => device) },
    });
    render(<SportIdentReader />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Organisms.SportIdentReader.Connect',
        })
      );
    });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Organisms.SportIdentReader.Status.Connected'
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Organisms.SportIdentReader.Disconnect',
        })
      );
    });
    expect(device.close).toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Organisms.SportIdentReader.Status.Disconnected'
    );
  });

  it('closes an open device on unmount and logs read errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const device = {
      opened: true,
      configuration: {},
      open: vi.fn(async () => undefined),
      selectConfiguration: vi.fn(async () => undefined),
      claimInterface: vi.fn(async () => undefined),
      close: vi.fn(async () => {
        throw new Error('close failed');
      }),
      transferIn: vi.fn(async () => {
        throw new Error('read failed');
      }),
    };
    Object.defineProperty(navigator, 'usb', {
      configurable: true,
      value: { requestDevice: vi.fn(async () => device) },
    });
    const { unmount } = render(<SportIdentReader />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Organisms.SportIdentReader.Connect',
        })
      );
    });
    await act(async () => {
      unmount();
    });
    expect(device.close).toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('reports connection errors', async () => {
    Object.defineProperty(navigator, 'usb', {
      configurable: true,
      value: {
        requestDevice: vi.fn(async () => {
          throw new Error('No device selected');
        }),
      },
    });
    render(<SportIdentReader />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Organisms.SportIdentReader.Connect',
        })
      );
    });
    expect(screen.getByRole('alert')).toHaveTextContent('No device selected');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Organisms.SportIdentReader.Status.Error'
    );
  });
});

describe('AutoCompleteField', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it('suggests clubs, selects one and clears the value', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        Data: {
          '1': { ID: '1', Name: 'SK Brno', Abbr: 'SKB', Region: 'JM' },
          '2': { ID: '2', Name: 'OK Olomouc', Abbr: 'OOL' },
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    render(<AutoCompleteField name="club" label="Club" required />);
    const input = screen.getByPlaceholderText(
      'Organisms.AutoCompleteField.Placeholder'
    );
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'brno' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    fireEvent.click(screen.getByRole('button', { name: /SK Brno/ }));
    expect(input).toHaveValue('SK Brno (SKB)');
    expect(
      screen.getByText('Organisms.AutoCompleteField.Selected')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Organisms.AutoCompleteField.Clear' })
    );
    expect(input).toHaveValue('');
    fireEvent.blur(input);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(screen.getByText('Validations.Required')).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('shows an error when suggestions fail to load', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 500 }))
    );
    render(<AutoCompleteField name="club2" placeholder="Club name" />);
    fireEvent.change(screen.getByPlaceholderText('Club name'), {
      target: { value: 'x' },
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    expect(
      screen.getByText('Organisms.AutoCompleteField.LoadError')
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('Report organisms', () => {
  const entry: ChangelogEntry = {
    id: 7,
    createdAt: '2026-01-01T10:00:00Z',
    origin: 'IT',
    type: 'si_card_change',
    competitorId: 3,
    previousValue: '1',
    newValue: '2',
    processed: false,
    competitor: { firstname: 'Jana', lastname: 'Nová' },
  } as unknown as ChangelogEntry;

  it('renders a changelog row with a processed checkbox', () => {
    const onToggle = vi.fn();
    const onRowClick = vi.fn();
    const columns: SortColumn[] = [
      'id',
      'createdAt',
      'origin',
      'type',
      'lastname',
      'firstname',
      'competitorId',
      'previousValue',
      'newValue',
    ] as SortColumn[];
    render(
      <Table>
        <TableBody>
          <ReportTableRow
            item={entry}
            isProcessed={false}
            onToggleProcessed={onToggle}
            columnOrder={columns}
            onRowClick={onRowClick}
          />
        </TableBody>
      </Table>
    );
    expect(screen.getByText('Nová')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onToggle).toHaveBeenCalledWith(7, true);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it.each([
    [
      {
        processed: true,
        processedByType: 'USER',
        processedByUser: { firstname: 'A', lastname: 'B' },
        processedBySource: 'ofeed-ui',
      },
      false,
    ],
    [
      {
        processed: true,
        processedByType: 'INTEGRATION',
        processedBySource: 'meos',
      },
      true,
    ],
    [{ processed: true, processedByType: 'SYSTEM' }, true],
    [{ processed: true, processedByType: 'OTHER' }, true],
    [
      { type: 'status_change', newValue: 'DidNotStart', processed: false },
      false,
    ],
    [
      { type: 'custom', newValueLabel: 'Label', previousValueLabel: 'Prev' },
      false,
    ],
  ])('handles processed state %#', (override, disabled) => {
    const item = { ...entry, ...override } as unknown as ChangelogEntry;
    render(
      <Table>
        <TableBody>
          <ReportTableRow
            item={item}
            isProcessed={Boolean(item.processed)}
            onToggleProcessed={vi.fn()}
            columnOrder={['type'] as SortColumn[]}
          />
        </TableBody>
      </Table>
    );
    const checkbox = screen.getByRole('checkbox');
    if (disabled) expect(checkbox).toBeDisabled();
    else expect(checkbox).not.toBeDisabled();
  });

  it('falls back to dashes for missing values', () => {
    const item = {
      ...entry,
      previousValue: null,
      newValue: null,
    } as unknown as ChangelogEntry;
    expect(getDisplayPreviousValue(item)).toBe('-');
    expect(getDisplayNewValue(item)).toBe('-');
  });

  it('toggles preset filters, visibility and refresh', () => {
    const onTogglePresetFilter = vi.fn();
    const onRefresh = vi.fn();
    const onClearFilters = vi.fn();
    const onToggleProcessedVisibility = vi.fn();
    const labels = {
      si_card_change: 'Cards',
      note_change: 'Notes',
      late_start_change: 'Late',
      did_not_start: 'DNS',
      all: 'All',
    } satisfies Record<PresetFilter, string>;
    render(
      <ReportFilters
        presetFilters={[
          { key: 'si_card_change', label: 'Cards', icon: null },
          { key: 'note_change', label: 'Notes', icon: null },
        ]}
        activePresetFilters={new Set<PresetFilter>(['si_card_change'])}
        filterLabels={labels}
        onTogglePresetFilter={onTogglePresetFilter}
        onRefresh={onRefresh}
        onClearFilters={onClearFilters}
        onToggleProcessedVisibility={onToggleProcessedVisibility}
        hideProcessed
        refreshLabel="Refresh"
        isFetching
      />
    );
    const cards = screen.getAllByRole('button', { name: 'Cards' })[0]!;
    expect(cards).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('button', { name: 'Notes' })[0]).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    fireEvent.click(cards);
    expect(onTogglePresetFilter).toHaveBeenCalledWith('si_card_change');
    for (const button of screen.getAllByRole('button')) {
      fireEvent.click(button);
    }
    expect(onRefresh).toHaveBeenCalled();
    expect(onToggleProcessedVisibility).toHaveBeenCalled();
  });
});
