import { expect, test, type Page } from '@playwright/test';
import { mockApi, type MockApiOptions } from './support/mock-api';

const NATIVE_INPUTS =
  'input[type=date], input[type=time], input[type=datetime-local], input[type=month]';

const popover = (page: Page) =>
  page.locator('[data-radix-popper-content-wrapper] [role=dialog]');

const adminOptions = (
  language: 'en' | 'cs',
  theme: 'light' | 'dark' = 'light'
): MockApiOptions => ({
  signedIn: true,
  user: { role: 'ADMIN' },
  language,
  theme,
  rest: {
    '/admin/system-messages': {
      body: { results: { total: 0, items: [] } },
    },
    '/admin/ranking/czech': {
      body: {
        results: {
          snapshotDatasets: [],
          events: [],
          eventResults: [],
          totals: {},
        },
      },
    },
    '/my-events': { body: { results: { data: [] } } },
  },
});

async function openSystemMessageDialog(page: Page, name: string) {
  await page.goto('/admin/system-messages');
  await page.getByRole('button', { name }).click();
  return page.getByRole('dialog');
}

test.describe('app date and time pickers', () => {
  test('datetime picker: choose a day, type a time, clear (English)', async ({
    page,
  }) => {
    await mockApi(page, adminOptions('en'));
    const dialog = await openSystemMessageDialog(page, 'Add message');
    const trigger = dialog.getByLabel('Expires at');
    await expect(trigger).toHaveText('Select date and time');

    await trigger.click();
    await popover(page).locator('td[data-day$="-15"] button').click();
    await popover(page).getByRole('textbox').fill('1430');
    await popover(page).getByRole('textbox').blur();
    await expect(popover(page).getByRole('textbox')).toHaveValue('14:30');
    await popover(page).getByRole('button', { name: 'Done' }).click();
    await expect(popover(page)).toBeHidden();
    await expect(trigger).toContainText('15');
    await expect(trigger).toContainText('14:30');
    await expect(page.locator(NATIVE_INPUTS)).toHaveCount(0);

    await trigger.click();
    await popover(page).getByRole('button', { name: 'Clear' }).click();
    await expect(trigger).toHaveText('Select date and time');
  });

  test('keyboard: Enter opens, arrows move, Escape closes and restores focus', async ({
    page,
  }) => {
    await mockApi(page, adminOptions('en'));
    const dialog = await openSystemMessageDialog(page, 'Add message');
    const trigger = dialog.getByLabel('Expires at');
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(popover(page)).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(popover(page).locator('td[data-focused=true]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(popover(page)).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(dialog).toBeVisible();
    await expect(page.locator(NATIVE_INPUTS)).toHaveCount(0);
  });

  test('month picker and Czech labels inside the upload dialog', async ({
    page,
  }) => {
    await mockApi(page, adminOptions('cs'));
    await page.goto('/admin/ranking/czech');
    await page.getByRole('button', { name: 'Nahrát snapshot' }).first().click();
    const dialog = page.getByRole('dialog');
    const trigger = dialog.getByLabel('Platí pro měsíc');
    await trigger.click();
    const card = popover(page);
    await card.getByRole('button', { name: 'Předchozí rok' }).click();
    await card.getByRole('group').getByRole('button').first().click();
    await expect(card).toBeHidden();
    await expect(trigger).toContainText(/leden \d{4}/i);
    await expect(page.locator(NATIVE_INPUTS)).toHaveCount(0);
  });

  test('date and typed time in the create event dialog (Czech)', async ({
    page,
  }) => {
    await mockApi(page, adminOptions('cs'));
    await page.goto('/my-events');
    await page.getByRole('button', { name: 'Přidat akci' }).click();
    const dialog = page.getByRole('dialog');
    const date = dialog.getByRole('button', { name: /Vyberte datum/ });
    await date.click();
    await popover(page).locator('td[data-day$="-15"] button').click();
    await expect(popover(page)).toBeHidden();
    await expect(
      dialog.getByRole('button', { name: /^15\. \d+\. \d{4}$/ })
    ).toBeVisible();

    const time = dialog.getByPlaceholder('HH:mm:ss');
    await time.fill('093000');
    await time.blur();
    await expect(time).toHaveValue('09:30:00');
    await time.press('ArrowUp');
    await expect(time).toHaveValue('10:30:00');
    await expect(page.locator(NATIVE_INPUTS)).toHaveCount(0);
  });

  test('calendar controls are localized and use app dropdowns (Czech)', async ({
    page,
  }) => {
    await mockApi(page, adminOptions('cs'));
    await page.goto('/admin/system-messages');
    await page.getByRole('button', { name: 'Přidat zprávu' }).click();
    await page.getByRole('dialog').getByLabel('Platí do').click();
    const card = popover(page);
    await expect(
      card.getByRole('button', { name: 'Předchozí měsíc' })
    ).toBeVisible();
    await expect(
      card.getByRole('button', { name: 'Další měsíc' })
    ).toBeVisible();
    await expect(card.locator('select:visible')).toHaveCount(0);
    await expect(card).toHaveCSS('opacity', '1');

    await card.getByRole('combobox', { name: 'Rok' }).click();
    // Radix focuses the selected year once the list is open; step with arrows
    // (a mouse click is unreliable while the list auto-scrolls under the pointer).
    await expect(page.getByRole('option', { name: '2026' })).toBeFocused();
    for (const year of ['2027', '2028', '2029', '2030']) {
      await page.keyboard.press('ArrowDown');
      await expect(page.getByRole('option', { name: year })).toBeFocused();
    }
    await page.keyboard.press('Enter');
    await expect(card.getByRole('combobox', { name: 'Rok' })).toHaveText(
      '2030'
    );
    await expect(card).toBeVisible();
  });

  test('time lists live inside the same popover', async ({ page }) => {
    await mockApi(page, adminOptions('en'));
    const dialog = await openSystemMessageDialog(page, 'Add message');
    const trigger = dialog.getByLabel('Expires at');
    await trigger.click();
    await popover(page).locator('td[data-day$="-15"] button').click();
    await popover(page)
      .getByRole('listbox', { name: 'Hours' })
      .getByRole('option', { name: '14', exact: true })
      .click();
    await popover(page)
      .getByRole('listbox', { name: 'Minutes' })
      .getByRole('option', { name: '45', exact: true })
      .click();
    await expect(popover(page).getByRole('textbox')).toHaveValue('14:45');
    await expect(
      page.locator('[data-radix-popper-content-wrapper]')
    ).toHaveCount(1);
    await popover(page).getByRole('button', { name: 'Done' }).click();
    await expect(trigger).toContainText('14:45');
  });

  test('keyboard moves through hours and tabs directly to minutes', async ({
    page,
  }) => {
    await mockApi(page, adminOptions('en'));
    const dialog = await openSystemMessageDialog(page, 'Add message');
    await dialog.getByLabel('Expires at').click();

    const hours = popover(page).getByRole('listbox', { name: 'Hours' });
    const minutes = popover(page).getByRole('listbox', { name: 'Minutes' });
    await hours.getByRole('option', { name: '00' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(hours.getByRole('option', { name: '01' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(hours.getByRole('option', { name: '01' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await page.keyboard.press('Tab');
    await expect(minutes.getByRole('option', { name: '00' })).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.press('Space');
    await expect(popover(page).getByRole('textbox')).toHaveValue('01:59');
  });

  test('dark theme renders an opaque popover card', async ({ page }) => {
    await mockApi(page, adminOptions('en', 'dark'));
    const dialog = await openSystemMessageDialog(page, 'Add message');
    await dialog.getByLabel('Expires at').click();
    const card = popover(page);
    await expect(card).toBeVisible();
    await expect(card).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(card).toHaveCSS('border-top-width', '1px');
    await expect(page.locator(NATIVE_INPUTS)).toHaveCount(0);
  });

  test('390px mobile: 44px trigger and popover fits the viewport', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, adminOptions('en'));
    const dialog = await openSystemMessageDialog(page, 'Add message');
    const trigger = dialog.getByLabel('Expires at');
    await expect
      .poll(async () => (await trigger.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(44);
    await trigger.click();
    const card = popover(page);
    await expect(card).toBeVisible();
    const cardBox = await card.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(cardBox!.x).toBeGreaterThanOrEqual(0);
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(390);
    await expect(page.locator(NATIVE_INPUTS)).toHaveCount(0);
  });
});
