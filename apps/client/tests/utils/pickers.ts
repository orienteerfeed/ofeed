import { fireEvent, screen, within } from '@testing-library/react';

/** Opens a picker trigger and resolves with its popover dialog. */
export async function openPicker(trigger: HTMLElement): Promise<HTMLElement> {
  fireEvent.click(trigger);
  return screen.findByRole('dialog');
}

/** Navigates the open calendar to `value` (YYYY-MM-DD) via its caption dropdowns. */
export async function chooseCalendarDay(
  dialog: HTMLElement,
  value: string
): Promise<void> {
  const [year, month] = value.split('-');
  const dropdown = (selector: string): HTMLSelectElement => {
    const element = dialog.querySelector<HTMLSelectElement>(selector);
    if (!element) throw new Error(`Calendar dropdown ${selector} missing`);
    return element;
  };
  fireEvent.change(dropdown('.rdp-years_dropdown'), {
    target: { value: String(Number(year)) },
  });
  fireEvent.change(dropdown('.rdp-months_dropdown'), {
    target: { value: String(Number(month) - 1) },
  });
  const cell = dialog.querySelector(`td[data-day="${value}"] button`);
  if (!cell) throw new Error(`Day ${value} not found in the calendar`);
  fireEvent.click(cell);
}

/** Opens a date picker trigger and picks `value` (YYYY-MM-DD) like a user. */
export async function pickDate(
  trigger: HTMLElement,
  value: string
): Promise<void> {
  const dialog = await openPicker(trigger);
  await chooseCalendarDay(dialog, value);
}

/** Picks a "YYYY-MM-DDTHH:mm" value in a DateTimePicker and closes it. */
export async function pickDateTime(
  trigger: HTMLElement,
  value: string
): Promise<void> {
  const [date = '', time = ''] = value.split('T');
  const dialog = await openPicker(trigger);
  await chooseCalendarDay(dialog, date);
  typeTime(within(dialog).getByRole('textbox'), time);
  const done = within(dialog)
    .getAllByRole('button')
    .find(button => /done$/i.test(button.textContent ?? ''));
  if (!done) throw new Error('Done button not found');
  fireEvent.click(done);
}

/** Types into a time field and blurs it, like a user would. */
export function typeTime(input: HTMLElement, value: string): void {
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

/** Opens a MonthPicker trigger and picks `value` (YYYY-MM) using the year arrows. */
export async function pickMonth(
  trigger: HTMLElement,
  value: string
): Promise<void> {
  const [year = '', month = ''] = value.split('-');
  const dialog = await openPicker(trigger);
  const shown = (): number =>
    Number(dialog.querySelector('[aria-live="polite"]')?.textContent);
  const target = Number(year);
  const name = shown() < target ? /next year/i : /previous year/i;
  const arrow = within(dialog)
    .getAllByRole('button')
    .find(
      button =>
        name.test(button.getAttribute('aria-label') ?? '') ||
        name.test(
          (button.getAttribute('aria-label') ?? '')
            .replace(/\./g, ' ')
            .replace(/([a-z])([A-Z])/g, '$1 $2')
        )
    );
  while (shown() !== target) {
    if (!arrow) throw new Error('Year arrows not found');
    fireEvent.click(arrow);
  }
  const grid = within(dialog).getByRole('group');
  const buttons = within(grid).getAllByRole('button');
  const button = buttons[Number(month) - 1];
  if (!button) throw new Error(`Month ${value} not found`);
  fireEvent.click(button);
}
