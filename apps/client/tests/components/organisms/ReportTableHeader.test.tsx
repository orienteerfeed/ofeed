import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

import { ReportTableHeader } from '@/components/organisms/ReportTableHeader';
import { Table } from '@/components/ui/table';
import { buildPrintTableCss, PRINT_PALETTE } from '@/lib/print-palette';
import type { ColumnFilter, SortColumn } from '@/types/reportTable';

const columnOrder: SortColumn[] = [
  'id',
  'createdAt',
  'origin',
  'type',
  'lastname',
  'firstname',
  'competitorId',
  'previousValue',
  'newValue',
];

describe('ReportTableHeader', () => {
  it('renders sortable, filterable columns and forwards filter input', () => {
    const onSort = vi.fn();
    const onColumnFilterChange = vi.fn();
    const onNumericFilterChange = vi.fn();
    const filters = Object.fromEntries(
      columnOrder.map(column => [column, ''])
    ) as Record<ColumnFilter, string>;
    render(
      <Table>
        <ReportTableHeader
          sortConfig={{ column: 'createdAt', direction: 'asc' }}
          onSort={onSort}
          columnOrder={columnOrder}
          onColumnOrderChange={vi.fn()}
          columnFilters={filters}
          onColumnFilterChange={onColumnFilterChange}
          onNumericFilterChange={onNumericFilterChange}
          dateRange={{ range: undefined, fromTime: '', toTime: '' }}
          onDateRangeChange={vi.fn()}
          typeFilters={[]}
          onTypeFiltersChange={vi.fn()}
          originFilters={['IT']}
          onOriginFiltersChange={vi.fn()}
          typeOptions={[{ value: 'note_change', label: 'Note' }]}
          originOptions={[{ value: 'IT', label: 'Integration' }]}
        />
      </Table>
    );

    expect(
      screen.getByText('Pages.Event.Report.Table.Processed')
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Pages.Event.Report.Table.Lastname/ })
    );
    expect(onSort).toHaveBeenCalledWith('lastname');

    const inputs = [
      ...screen.getAllByRole('textbox'),
      ...screen.queryAllByRole('spinbutton'),
    ];
    expect(inputs.length).toBeGreaterThan(0);
    for (const input of inputs) {
      fireEvent.change(input, { target: { value: '12' } });
    }
    expect(onNumericFilterChange).toHaveBeenCalledWith('id', '12');
    expect(onColumnFilterChange).toHaveBeenCalledWith('lastname', '12');
    expect(onColumnFilterChange).toHaveBeenCalledWith('newValue', '12');
  });
});

describe('print palette', () => {
  it('builds print CSS from the brand palette', () => {
    const css = buildPrintTableCss();
    expect(css).toContain(PRINT_PALETTE.ink);
    expect(css).toContain(PRINT_PALETTE.surface);
    expect(css).toContain('tabular-nums');
  });
});
