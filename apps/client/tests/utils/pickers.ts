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
  const currentDay = (): HTMLButtonElement | null =>
    dialog.querySelector(
      `td[data-day="${value}"]:not([data-outside=true]) button`
    );
  const visibleDay = currentDay();
  if (visibleDay) {
    fireEvent.click(visibleDay);
    return;
  }
  const choose = async (
    name: RegExp,
    pick: (options: HTMLElement[]) => HTMLElement | undefined
  ): Promise<void> => {
    const labelled = within(dialog).getByLabelText(name);
    const isRadix = labelled.dataset.slot === 'calendar-dropdown';
    let options: HTMLElement[];
    if (isRadix) {
      // The portal hides the calendar while closing. Wait for the next
      // combobox to return to the accessibility tree before opening it.
      const trigger = await within(dialog).findByRole('combobox', { name });
      fireEvent.pointerDown(trigger, {
        button: 0,
        ctrlKey: false,
        pointerType: 'mouse',
      });
      options = await screen.findAllByRole('option');
    } else {
      // Page tests that stub `ui/select` render every option inline.
      const holder = labelled.parentElement;
      if (!holder) throw new Error(`Calendar dropdown ${name} missing`);
      options = within(holder).getAllByRole('option');
    }
    const option = pick(options);
    if (!option) throw new Error(`Calendar option for ${name} missing`);
    fireEvent.click(option);
    if (isRadix) {
      await within(dialog).findByRole('combobox', { name, expanded: false });
    }
  };
  await choose(/(^|\.)year(label)?$/i, options =>
    options.find(option => option.textContent === String(Number(year)))
  );
  if (!currentDay()) {
    await choose(
      /(^|\.)month(label)?$/i,
      options => options[Number(month) - 1]
    );
  }
  const cell = currentDay();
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
