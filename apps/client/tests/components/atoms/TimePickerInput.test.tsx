import { fireEvent, render, screen, within } from '@testing-library/react';
import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: 'en' },
  }),
}));

import {
  TimePickerInput,
  maskTimeInput,
} from '@/components/atoms/TimePickerInput';
import { typeTime } from '../../utils/pickers';

function Harness(props: {
  initial?: string;
  step?: number | string;
  popover?: boolean;
  clearable?: boolean;
  min?: string;
  onChange?: (value: string) => void;
  onBlur?: () => void;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = React.useState(props.initial ?? '');
  return (
    <>
      <label htmlFor="t">Start</label>
      <TimePickerInput
        id="t"
        value={value}
        step={props.step}
        popover={props.popover}
        clearable={props.clearable}
        min={props.min}
        disabled={props.disabled}
        aria-invalid={props.invalid || undefined}
        onBlur={props.onBlur}
        onValueChange={next => {
          setValue(next);
          props.onChange?.(next);
        }}
      />
    </>
  );
}

const field = () => screen.getByLabelText('Start') as HTMLInputElement;

describe('maskTimeInput', () => {
  it('masks digits and keeps typed groups', () => {
    expect(maskTimeInput('1230', false)).toBe('12:30');
    expect(maskTimeInput('12', false)).toBe('12');
    expect(maskTimeInput('945', false)).toBe('09:45');
    expect(maskTimeInput('9:3', false)).toBe('9:3');
    expect(maskTimeInput('abc', false)).toBe('');
    expect(maskTimeInput('123045', true)).toBe('12:30:45');
    expect(maskTimeInput('12:30:45:99', true)).toBe('12:30:45');
  });
});

describe('TimePickerInput', () => {
  it('is labelled and uses a text field with numeric input mode', () => {
    render(<Harness initial="09:30" />);
    expect(field()).toHaveValue('09:30');
    expect(field()).toHaveAttribute('inputmode', 'numeric');
    expect(field().getAttribute('type')).toBe('text');
  });

  it('emits once the typed time is complete and normalises on blur', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.change(field(), { target: { value: '0930' } });
    expect(field()).toHaveValue('09:30');
    expect(onChange).toHaveBeenLastCalledWith('09:30');

    typeTime(field(), '7');
    expect(field()).toHaveValue('07:00');
    expect(onChange).toHaveBeenLastCalledWith('07:00');

    typeTime(field(), '945');
    expect(field()).toHaveValue('09:45');
  });

  it('reverts impossible input on blur and reports blur', () => {
    const onBlur = vi.fn();
    render(<Harness initial="10:15" onBlur={onBlur} />);
    typeTime(field(), '99:99');
    expect(field()).toHaveValue('10:15');
    expect(onBlur).toHaveBeenCalled();
  });

  it('clears the value when the text is emptied', () => {
    const onChange = vi.fn();
    render(<Harness initial="10:15" onChange={onChange} />);
    typeTime(field(), '');
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(field()).toHaveValue('');
  });

  it('changes segments with the arrow keys and wraps', () => {
    render(<Harness initial="23:59" />);
    field().setSelectionRange(0, 0);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field()).toHaveValue('00:59');
    field().setSelectionRange(4, 4);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field()).toHaveValue('00:00');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(field()).toHaveValue('00:59');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(field()).toHaveValue('00:59');
  });

  it('supports seconds when step is below 60', () => {
    const onChange = vi.fn();
    render(<Harness initial="08:00" step="1" onChange={onChange} />);
    expect(field()).toHaveValue('08:00:00');
    typeTime(field(), '081530');
    expect(onChange).toHaveBeenLastCalledWith('08:15:30');
    field().setSelectionRange(7, 7);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field()).toHaveValue('08:15:31');
  });

  it('opens a popover with hour and minute lists and picks values', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} clearable />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Components.DatePicker.OpenTime' })
    );
    const dialog = screen.getByRole('dialog');
    const hours = within(dialog).getByRole('listbox', {
      name: 'Components.DatePicker.Hours',
    });
    const minutes = within(dialog).getByRole('listbox', {
      name: 'Components.DatePicker.Minutes',
    });
    expect(
      within(dialog).queryByRole('listbox', {
        name: 'Components.DatePicker.Seconds',
      })
    ).toBeNull();
    fireEvent.click(within(hours).getByRole('option', { name: '14' }));
    fireEvent.click(within(minutes).getByRole('option', { name: '45' }));
    expect(onChange).toHaveBeenLastCalledWith('14:45');
    expect(within(hours).getByRole('option', { name: '14' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Clear'));
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a seconds list, disables hours before min, closes on Done', () => {
    const onBlur = vi.fn();
    render(<Harness step="1" min="08:00" onBlur={onBlur} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Components.DatePicker.OpenTime' })
    );
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('listbox', {
        name: 'Components.DatePicker.Seconds',
      })
    ).toBeInTheDocument();
    const hours = within(dialog).getByRole('listbox', {
      name: 'Components.DatePicker.Hours',
    });
    expect(within(hours).getByRole('option', { name: '07' })).toBeDisabled();
    expect(within(hours).getByRole('option', { name: '08' })).toBeEnabled();
    fireEvent.click(within(dialog).getByText('Components.DatePicker.Done'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onBlur).toHaveBeenCalled();
  });

  it('closes with Escape', () => {
    render(<Harness />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Components.DatePicker.OpenTime' })
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('can hide the popover trigger', () => {
    render(<Harness popover={false} />);
    expect(
      screen.queryByRole('button', { name: 'Components.DatePicker.OpenTime' })
    ).toBeNull();
  });

  it('exposes invalid and disabled states', () => {
    const { rerender } = render(<Harness invalid />);
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    rerender(<Harness disabled />);
    expect(field()).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Components.DatePicker.OpenTime' })
    ).toBeDisabled();
  });
});
