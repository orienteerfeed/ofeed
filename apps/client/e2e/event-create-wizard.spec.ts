import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './support/mock-api';
import { organizerGraphql } from './support/organizer-fixtures';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

const CREATED_ID = 'evt-wizard';

async function fillGeneralStep(page: Page) {
  const dialog = page.getByRole('dialog');
  // The general form's inputs are named by their placeholders.
  await dialog.getByPlaceholder('My first event').fill('Spring sprint');
  await dialog.getByPlaceholder('Organizer name').fill('SK Brno');
  await dialog.getByPlaceholder('Venue').fill('Brno');
  await dialog
    .getByRole('combobox')
    .filter({ hasText: 'Select a sport' })
    .click();
  await page.getByRole('option', { name: 'Orienteering' }).click();
  await dialog.getByRole('button', { name: 'Select date' }).click();
  await page
    .locator('[data-radix-popper-content-wrapper] td[data-day$="-15"] button')
    .click();
  await dialog
    .getByRole('combobox')
    .filter({ hasText: 'Select country' })
    .click();
  await page.getByRole('option', { name: 'Czechia' }).click();
  const time = dialog.getByPlaceholder('HH:mm:ss');
  await time.fill('100000');
  await time.blur();
}

for (const viewport of viewports) {
  test(`creates an event with an explicit data source (${viewport.name})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const creates: { headers: Record<string, string>; body: unknown }[] = [];
    await mockApi(page, {
      signedIn: true,
      language: 'en',
      graphql: {
        ...organizerGraphql,
        SportsQuery: { sports: [{ id: 1, name: 'Orienteering' }] },
        CountriesQuery: {
          countries: [{ countryCode: 'CZ', countryName: 'Czech Republic' }],
        },
        CurrenciesQuery: { currencies: [{ iso4217Alpha3: 'CZK' }] },
      },
      rest: { '/my-events': { body: { results: { data: [] } } } },
    });
    await page.route(/\/rest\/v1\/events$/, async route => {
      if (route.request().method() !== 'POST') return route.fallback();
      creates.push({
        headers: route.request().headers(),
        body: route.request().postDataJSON(),
      });
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          results: { data: { id: CREATED_ID, dataSource: 'QUICKEVENT' } },
        }),
      });
    });

    await page.goto('/my-events');
    await page.getByRole('button', { name: 'Create event' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('[aria-current="step"]')).toContainText(
      'General information'
    );

    await fillGeneralStep(page);
    await dialog.getByRole('button', { name: 'Continue' }).click();

    await expect(
      dialog.getByRole('heading', {
        name: 'Where will the competition data be managed?',
      })
    ).toBeFocused();
    const create = dialog.getByRole('button', { name: 'Create event' });
    await expect(create).toBeDisabled();
    await expect(dialog.getByRole('radio', { name: /^ORIS/ })).toBeDisabled();

    await dialog.getByRole('radio', { name: /QuickEvent/ }).check();
    await expect(
      dialog.getByText(
        'The event is managed in QuickEvent; OFeed presents its data.'
      )
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    await create.click();
    await expect(page).toHaveURL(
      new RegExp(`/events/${CREATED_ID}/manage\\?created=true$`)
    );
    expect(creates).toHaveLength(1);
    expect(creates[0]?.headers['idempotency-key']).toBeTruthy();
    expect(creates[0]?.body).toMatchObject({
      name: 'Spring sprint',
      dataSource: 'QUICKEVENT',
    });
    await expect(
      page.getByRole('heading', { name: 'Your event has been created' })
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Continue with guided setup' })
    ).toBeVisible();
  });
}
