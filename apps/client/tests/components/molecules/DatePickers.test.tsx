import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const i18n = vi.hoisted(() => ({ language: 'en' }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: i18n.language },
  }),
}));

import {
  DatePicker,
  DateTimePicker,
  InputWithHelper,
  MonthPicker,
} from '@/components/molecules';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  chooseCalendarDay,
  openPicker,
  pickDate,
  pickDateTime,
  pickMonth,
} from '../../utils/pickers';

type PickerProps = {
  initial?: string;
  min?: string;
  max?: string;
  clearable?: boolean;
  disabled?: boolean;
  invalid?: boolean;
  name?: string;
  onChange?: (value: string) => void;
  onBlur?: () => void;
};

function make(
  Picker: typeof DatePicker | typeof DateTimePicker | typeof MonthPicker
) {
  return function Harness(props: PickerProps) {
    const [value, setValue] = React.useState(props.initial ?? '');
    return (
      <>
        <label htmlFor="p">Picker</label>
        <Picker
          id="p"
          value={value}
          min={props.min}
          max={props.max}
          clearable={props.clearable}
          disabled={props.disabled}
          name={props.name}
          aria-invalid={props.invalid || undefined}
          onBlur={props.onBlur}
          onValueChange={next => {
            setValue(next);
            props.onChange?.(next);
          }}
        />
      </>
    );
  };
}

const DateHarness = make(DatePicker);
const DateTimeHarness = make(DateTimePicker);
const MonthHarness = make(MonthPicker);
const trigger = () => screen.getByLabelText('Picker');

beforeEach(() => {
  i18n.language = 'en';
});

describe('DatePicker', () => {
  it('shows the placeholder and works with a label', () => {
    render(<DateHarness />);
    expect(trigger()).toHaveTextContent('Components.DatePicker.Placeholder');
    expect(trigger().tagName).toBe('BUTTON');
    expect(
      document.querySelectorAll(
        'input[type=date],input[type=time],input[type=datetime-local],input[type=month]'
      )
    ).toHaveLength(0);
  });

  it('formats the value in the active locale (en and cs)', () => {
    const { unmount } = render(<DateHarness initial="2026-12-07" />);
    expect(trigger()).toHaveTextContent('7 Dec 2026');
    unmount();
    i18n.language = 'cs';
    render(<DateHarness initial="2026-12-07" />);
    expect(trigger()).toHaveTextContent('7. 12. 2026');
  });

  it('picks a day, emits YYYY-MM-DD and closes', async () => {
    const onChange = vi.fn();
    // Exercise both dropdowns without depending on the runner's current date
    // or querying the full range of years from DayPicker.
    render(
      <DateHarness
        initial="2026-12-07"
        min="2026-01-01"
        max="2027-12-31"
        onChange={onChange}
      />
    );
    await pickDate(trigger(), '2027-02-14');
    expect(onChange).toHaveBeenCalledWith('2027-02-14');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(trigger()).toHaveTextContent('14 Feb 2027');
  });

  it('picks today and clears when clearable', async () => {
    const onChange = vi.fn();
    render(<DateHarness initial="2026-12-07" clearable onChange={onChange} />);
    let dialog = await openPicker(trigger());
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Clear'));
    expect(onChange).toHaveBeenLastCalledWith('');
    dialog = await openPicker(trigger());
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Today'));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
    );
  });

  it('disables days outside min and max', async () => {
    render(
      <DateHarness initial="2026-06-15" min="2026-06-10" max="2026-06-20" />
    );
    const dialog = await openPicker(trigger());
    const day = (d: string) =>
      dialog.querySelector(`td[data-day="${d}"] button`) as HTMLButtonElement;
    expect(day('2026-06-09')).toBeDisabled();
    expect(day('2026-06-10')).toBeEnabled();
    expect(day('2026-06-20')).toBeEnabled();
    expect(day('2026-06-21')).toBeDisabled();
  });

  it('opens with Enter/Space semantics and closes on Escape', async () => {
    render(<DateHarness initial="2026-12-07" />);
    trigger().focus();
    expect(trigger()).toHaveAttribute('aria-haspopup', 'dialog');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    await openPicker(trigger());
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it('moves between days with the arrow keys', async () => {
    const onChange = vi.fn();
    render(<DateHarness initial="2026-12-07" onChange={onChange} />);
    const dialog = await openPicker(trigger());
    const selected = dialog.querySelector(
      'td[data-day="2026-12-07"] button'
    ) as HTMLButtonElement;
    await waitFor(() => expect(selected).toHaveFocus());
    fireEvent.keyDown(selected, { key: 'ArrowRight' });
    const next = dialog.querySelector(
      'td[data-day="2026-12-08"] button'
    ) as HTMLButtonElement;
    await waitFor(() => expect(next).toHaveFocus());
    fireEvent.click(next);
    expect(onChange).toHaveBeenCalledWith('2026-12-08');
  });

  it('reports blur on close but not when only opening', async () => {
    const onBlur = vi.fn();
    render(<DateHarness onBlur={onBlur} />);
    fireEvent.blur(trigger());
    expect(onBlur).toHaveBeenCalledTimes(1);
    onBlur.mockClear();
    const dialog = await openPicker(trigger());
    fireEvent.blur(trigger());
    expect(onBlur).not.toHaveBeenCalled();
    await chooseCalendarDay(dialog, '2026-12-09');
    expect(onBlur).toHaveBeenCalledTimes(1);
    fireEvent.blur(trigger());
    expect(onBlur).toHaveBeenCalledTimes(1);
  });

  it('renders disabled, invalid and hidden form value', () => {
    const { container } = render(
      <DateHarness initial="2026-12-07" disabled invalid name="date" />
    );
    expect(trigger()).toBeDisabled();
    expect(trigger()).toHaveAttribute('aria-invalid', 'true');
    expect(
      container.querySelector('input[type=hidden][name=date]')
    ).toHaveValue('2026-12-07');
  });

  it('is clickable inside a Dialog', async () => {
    const onChange = vi.fn();
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Description</DialogDescription>
          <DateHarness initial="2026-12-07" onChange={onChange} />
        </DialogContent>
      </Dialog>
    );
    const dialogs = await screen.findAllByRole('dialog');
    expect(dialogs.length).toBeGreaterThan(0);
    fireEvent.click(trigger());
    await waitFor(() =>
      expect(document.querySelector('td[data-day="2026-12-10"]')).not.toBeNull()
    );
    fireEvent.click(
      document.querySelector('td[data-day="2026-12-10"] button') as Element
    );
    expect(onChange).toHaveBeenCalledWith('2026-12-10');
  });
});

describe('DateTimePicker', () => {
  it('formats date and time', () => {
    render(<DateTimeHarness initial="2026-12-07T09:30" />);
    expect(trigger()).toHaveTextContent('7 Dec 2026 09:30');
  });

  it('picks a date and a typed time, then closes with Done', async () => {
    const onChange = vi.fn();
    render(<DateTimeHarness onChange={onChange} />);
    await pickDateTime(trigger(), '2026-12-24T18:45');
    expect(onChange).toHaveBeenCalledWith('2026-12-24T00:00');
    expect(onChange).toHaveBeenLastCalledWith('2026-12-24T18:45');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('keeps the time when another day is chosen and supports Now', async () => {
    const onChange = vi.fn();
    render(<DateTimeHarness initial="2026-12-07T09:30" onChange={onChange} />);
    const dialog = await openPicker(trigger());
    fireEvent.click(
      dialog.querySelector('td[data-day="2026-12-08"] button') as Element
    );
    expect(onChange).toHaveBeenLastCalledWith('2026-12-08T09:30');
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Now'));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    );
  });

  it('picks hours and minutes from the inline lists', async () => {
    const onChange = vi.fn();
    render(<DateTimeHarness initial="2026-12-07T09:30" onChange={onChange} />);
    const dialog = await openPicker(trigger());
    const hours = within(dialog).getByRole('listbox', {
      name: 'Components.DatePicker.Hours',
    });
    fireEvent.click(within(hours).getByRole('option', { name: '14' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07T14:30');
    const minutes = within(dialog).getByRole('listbox', {
      name: 'Components.DatePicker.Minutes',
    });
    fireEvent.click(within(minutes).getByRole('option', { name: '45' }));
    expect(onChange).toHaveBeenLastCalledWith('2026-12-07T14:45');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('uses today when only a time is typed and clears when clearable', async () => {
    const onChange = vi.fn();
    render(<DateTimeHarness clearable onChange={onChange} />);
    let dialog = await openPicker(trigger());
    const time = within(dialog).getByRole('textbox');
    fireEvent.change(time, { target: { value: '0815' } });
    expect(onChange).toHaveBeenLastCalledWith(
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}T08:15$/)
    );
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Clear'));
    expect(onChange).toHaveBeenLastCalledWith('');
    dialog = await openPicker(trigger());
    expect(within(dialog).getByRole('textbox')).toHaveValue('');
  });

  it('honours min and max days, disabled and invalid', async () => {
    const { rerender } = render(
      <DateTimeHarness
        initial="2026-06-15T10:00"
        min="2026-06-10T08:00"
        max="2026-06-20T20:00"
        invalid
      />
    );
    expect(trigger()).toHaveAttribute('aria-invalid', 'true');
    const dialog = await openPicker(trigger());
    expect(
      dialog.querySelector('td[data-day="2026-06-09"] button')
    ).toBeDisabled();
    expect(
      dialog.querySelector('td[data-day="2026-06-21"] button')
    ).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    rerender(<DateTimeHarness initial="2026-06-15T10:00" disabled />);
    expect(trigger()).toBeDisabled();
  });
});

describe('MonthPicker', () => {
  it('formats the month per locale', () => {
    const { unmount } = render(<MonthHarness initial="2026-12" />);
    expect(trigger()).toHaveTextContent('December 2026');
    unmount();
    i18n.language = 'cs';
    render(<MonthHarness initial="2026-12" />);
    expect(trigger()).toHaveTextContent(/prosinec 2026/i);
  });

  it('picks a month in another year and closes', async () => {
    const onChange = vi.fn();
    render(<MonthHarness initial="2026-12" onChange={onChange} />);
    await pickMonth(trigger(), '2024-03');
    expect(onChange).toHaveBeenCalledWith('2024-03');
    expect(screen.queryByRole('dialog')).toBeNull();
    await pickMonth(trigger(), '2027-05');
    expect(onChange).toHaveBeenLastCalledWith('2027-05');
  });

  it('disables months outside min and max, supports arrow keys and clear', async () => {
    const onChange = vi.fn();
    render(
      <MonthHarness
        initial="2026-06"
        min="2026-04"
        max="2026-08"
        clearable
        onChange={onChange}
      />
    );
    const dialog = await openPicker(trigger());
    const grid = within(dialog).getByRole('group');
    const buttons = within(grid).getAllByRole('button');
    expect(buttons).toHaveLength(12);
    expect(buttons[2]).toBeDisabled();
    expect(buttons[3]).toBeEnabled();
    expect(buttons[7]).toBeEnabled();
    expect(buttons[8]).toBeDisabled();
    expect(buttons[5]).toHaveAttribute('aria-pressed', 'true');
    act(() => buttons[5]!.focus());
    fireEvent.keyDown(buttons[5]!, { key: 'ArrowRight' });
    expect(buttons[6]).toHaveFocus();
    fireEvent.keyDown(buttons[6]!, { key: 'ArrowUp' });
    expect(buttons[3]).toHaveFocus();
    fireEvent.keyDown(buttons[3]!, { key: 'a' });
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Clear'));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('is disabled and invalid on request and emits a hidden value', () => {
    const { container } = render(
      <MonthHarness initial="2026-12" disabled invalid name="month" />
    );
    expect(trigger()).toBeDisabled();
    expect(trigger()).toHaveAttribute('aria-invalid', 'true');
    expect(
      container.querySelector('input[type=hidden][name=month]')
    ).toHaveValue('2026-12');
  });
});

describe('InputWithHelper picker types', () => {
  it('renders pickers for date, datetime-local, month and time with change events', async () => {
    const onChange = vi.fn();
    const onBlur = vi.fn();
    render(
      <>
        <InputWithHelper
          type="date"
          id="d"
          name="d"
          label="D"
          value="2026-12-07"
          onChange={onChange}
          onBlur={onBlur}
        />
        <InputWithHelper
          type="datetime-local"
          id="dt"
          label="DT"
          value=""
          error="Bad"
          onChange={onChange}
        />
        <InputWithHelper
          type="month"
          id="m"
          label="M"
          value="2026-12"
          onChange={onChange}
        />
        <InputWithHelper
          type="time"
          id="t"
          label="T"
          value="10:00:00"
          onChange={onChange}
        />
      </>
    );
    expect(screen.getByLabelText('DT')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('T')).toHaveValue('10:00:00');
    await pickDate(screen.getByLabelText('D'), '2026-12-09');
    const event = onChange.mock.calls[0]![0] as {
      target: { value: string; name: string };
    };
    expect(event.target).toEqual({ name: 'd', value: '2026-12-09' });
    expect(onBlur).toHaveBeenCalled();
    await pickMonth(screen.getByLabelText('M'), '2026-11');
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        target: expect.objectContaining({ value: '2026-11' }),
      })
    );
  });
});
