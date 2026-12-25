import { expect, test } from '@playwright/test';

import {
  managementGraphql,
  startListServer,
} from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

const url = `/events/${EVENT_ID}/manage/start-list`;

test.describe('organizer start list', () => {
  test('places a competitor with the keyboard and publishes', async ({
    page,
  }) => {
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);
    await expect(page.getByText('Závodník nemá start')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publikovat' })).toHaveCount(
      0
    );

    await page
      .getByRole('button', { name: 'Upravit start: Beneš Jakub' })
      .focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByLabel('Volný slot', { exact: true })
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Uložit změnu' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Změna uložena.')).toBeVisible();
    expect(server.calls[0]).toMatchObject({
      name: 'update',
      variables: {
        contentHash: 'hash-1',
        changes: [{ competitorId: 8, startTime: '2026-12-04T09:16:00.000Z' }],
      },
    });

    await page.getByRole('button', { name: 'Publikovat' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Publikovat' })
      .click();
    await expect(
      page.getByText('Startovní listina je publikovaná.')
    ).toBeVisible();
    expect(server.calls[1]).toMatchObject({
      name: 'publish',
      variables: { contentHash: 'hash-2', replaceLocked: false },
    });
    await expect(page.getByRole('button', { name: 'Zamknout' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Upravit/ })).toHaveCount(0);
  });

  test('swaps two starts of a class by dragging a row', async ({ page }) => {
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);
    const row = (name: string) =>
      page.getByRole('table').getByRole('row', { name: new RegExp(name) });
    await expect(row('Horáková Adéla')).toHaveAttribute('draggable', 'true');

    // The same class: the times of the two competitors are swapped.
    await row('Horáková Adéla').dragTo(row('Králová Ema'));
    await expect(page.getByText('Změna uložena.')).toBeVisible();
    expect(server.calls[0]).toMatchObject({
      name: 'update',
      variables: {
        changes: [
          { competitorId: 1, startTime: '2026-12-04T09:16:00.000Z' },
          { competitorId: 4, startTime: '2026-12-04T09:10:00.000Z' },
        ],
      },
    });

    // Another class: nothing happens.
    await row('Králová Ema').dragTo(row('Dvořák Filip'));
    expect(server.calls).toHaveLength(1);
  });

  test('moves a start to a vacant slot by dragging a row', async ({ page }) => {
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);
    const rows = page.getByRole('table').getByRole('row');
    const row = (name: string) => rows.filter({ hasText: name });
    const slots = rows.filter({ hasText: 'volný slot' });
    await expect(slots).toHaveCount(2);

    // A vacant slot of another class does not take the start.
    await row('Horáková Adéla').dragTo(slots.first());
    expect(server.calls).toHaveLength(0);

    // The same class: only the competitor changes; the old time becomes vacant.
    await row('Dvořák Filip').dragTo(slots.first());
    await expect(page.getByText('Změna uložena.')).toBeVisible();
    expect(server.calls[0]).toMatchObject({
      name: 'update',
      variables: {
        changes: [{ competitorId: 5, startTime: '2026-12-04T09:16:00.000Z' }],
      },
    });
    expect(server.calls[0]?.variables.changes).toHaveLength(1);
  });

  test('filters the table from the timeline', async ({ page }) => {
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);
    const rows = page.getByRole('table').getByRole('row');
    await expect(rows).toHaveCount(11);
    await page.getByRole('button', { name: /^D21: startujících 4/ }).click();
    await expect(rows).toHaveCount(5);
    await expect(page.getByLabel('Kategorie')).toHaveValue('1');
  });

  test('shows the overview by interval and class and prints it', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      (window as unknown as { printed: number }).printed = 0;
      window.print = () => {
        (window as unknown as { printed: number }).printed += 1;
      };
    });
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);

    await page.getByRole('tab', { name: 'Po intervalech' }).click();
    await expect(
      page.getByRole('heading', { name: 'Startovní listina po intervalech' })
    ).toBeVisible();
    await expect(page.getByRole('table')).toBeVisible();
    await page.getByLabel('Jen s upozorněním').check();
    await page.getByLabel('Jen s upozorněním').uncheck();
    await page.getByRole('button', { name: 'Tisk' }).click();
    await expect
      .poll(() =>
        page.evaluate(() => (window as unknown as { printed: number }).printed)
      )
      .toBe(1);

    await page.getByRole('tab', { name: 'Po kategoriích' }).click();
    await expect(
      page.getByRole('heading', { name: 'Startovní listina po kategoriích' })
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'D21' })).toBeVisible();
  });

  test('draws with the entered configuration', async ({ page }) => {
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);
    await page.getByRole('button', { name: 'Nové losování' }).click();
    await page.getByLabel('Interval (min): D21').fill('x');
    await expect(
      page.getByRole('button', { name: 'Losovat', exact: true })
    ).toBeDisabled();
    await page.getByLabel('Interval (min): D21').fill('1:30');
    await page.getByLabel('První start: D21').fill('10:30');
    // The seed is an advanced setting: hidden until the section is opened.
    await expect(page.getByLabel('Seed')).toBeHidden();
    await page.getByText('Pokročilé nastavení').click();
    await page.getByLabel('Seed').fill('moje-losovani');
    await page.getByRole('button', { name: 'Losovat', exact: true }).click();
    await expect(page.getByText(/^Vylosováno/)).toBeVisible();
    expect(server.calls[0]).toMatchObject({
      name: 'generate',
      variables: {
        input: {
          rulesetId: 'recreational',
          seed: 'moje-losovani',
          classes: [
            {
              classId: 1,
              intervalSeconds: 90,
              firstStart: '2026-12-04T09:30:00.000Z',
            },
            { classId: 2, intervalSeconds: 120, vacantSlotsAfter: 2 },
          ],
        },
      },
    });
  });

  test('does not offer the draw for a start list of another application', async ({
    page,
  }) => {
    const server = startListServer();
    const { startListSetup } = server.graphql.StartListSetup;
    await mockApi(page, {
      signedIn: true,
      graphql: {
        ...managementGraphql,
        ...server.graphql,
        StartListRevisions: { startListRevisions: [] },
        StartListSetup: {
          startListSetup: {
            ...startListSetup,
            canPublish: false,
            blockedBy: 'EXTERNAL_START_LIST',
          },
        },
      },
    });
    await page.goto(url);
    await expect(
      page.getByText('Startovní listina byla vytvořena jinou aplikací')
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Nové losování' })
    ).toBeDisabled();
    await expect(
      page.getByText('Startovní listina ještě nebyla losována.')
    ).toHaveCount(0);
  });

  test('fits a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const server = startListServer();
    await mockApi(page, {
      signedIn: true,
      graphql: { ...managementGraphql, ...server.graphql },
    });
    await page.goto(url);
    await expect(page.getByRole('table')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
  });
});
