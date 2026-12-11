import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Calendar } from '@/components/ui/calendar';

const may2026 = new Date(2026, 4, 1);

describe('Calendar', () => {
  it('selects a day', () => {
    const onSelect = vi.fn();
    render(
      <Calendar mode="single" defaultMonth={may2026} onSelect={onSelect} />
    );
    expect(screen.getByRole('grid')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /May 15th, 2026/ }));

    expect(onSelect).toHaveBeenCalledTimes(1);
    const selected: unknown = onSelect.mock.calls[0]?.[0];
    expect(selected).toBeInstanceOf(Date);
    expect((selected as Date).getDate()).toBe(15);
  });

  it('marks the selected day and moves focus to it', () => {
    render(
      <Calendar
        mode="single"
        defaultMonth={may2026}
        selected={new Date(2026, 4, 20)}
        autoFocus
      />
    );
    const day = screen.getByRole('button', { name: /May 20th, 2026/ });
    expect(day).toHaveAttribute('data-selected-single', 'true');
    expect(day).toHaveFocus();
  });

  it('highlights a selected range', () => {
    render(
      <Calendar
        mode="range"
        defaultMonth={may2026}
        selected={{ from: new Date(2026, 4, 10), to: new Date(2026, 4, 12) }}
      />
    );
    expect(
      screen.getByRole('button', { name: /May 10th, 2026/ })
    ).toHaveAttribute('data-range-start', 'true');
    expect(
      screen.getByRole('button', { name: /May 11th, 2026/ })
    ).toHaveAttribute('data-range-middle', 'true');
    expect(
      screen.getByRole('button', { name: /May 12th, 2026/ })
    ).toHaveAttribute('data-range-end', 'true');
  });

  it('navigates between months', () => {
    render(<Calendar defaultMonth={may2026} />);
    expect(screen.getByText('May 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /next ?month/i }));
    expect(screen.getByText('June 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /previous ?month/i }));
    expect(screen.getByText('May 2026')).toBeInTheDocument();
  });

  it('supports dropdown captions and week numbers', () => {
    render(
      <Calendar
        defaultMonth={may2026}
        captionLayout="dropdown"
        startMonth={new Date(2025, 0, 1)}
        endMonth={new Date(2027, 11, 1)}
        showWeekNumber
      />
    );
    const month = screen.getByRole('combobox', { name: /month/i });
    // Month labels use the runtime default locale (short month name).
    expect(month).toHaveTextContent(
      may2026.toLocaleString('default', { month: 'short' })
    );
    expect(screen.getByRole('combobox', { name: /year/i })).toHaveTextContent(
      '2026'
    );
    expect(screen.getAllByRole('rowheader').length).toBeGreaterThan(3);
  });
});
