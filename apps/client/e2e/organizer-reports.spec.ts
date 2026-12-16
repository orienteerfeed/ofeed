import { expect, test } from '@playwright/test';

import { managementGraphql } from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

const url = `/events/${EVENT_ID}/manage/reports`;

test.describe('organizer reports', () => {
  test('chooses a report and keeps it in the address', async ({ page }) => {
    await mockApi(page, { signedIn: true, graphql: managementGraphql });
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sestavy');
    const sheet = page.getByRole('article');
    await expect(sheet.getByRole('heading', { name: 'D21' })).toBeVisible();
    await expect(sheet.getByRole('table')).toHaveCount(2);

    await page.getByLabel('Seskupit podle').selectOption('club');
    await expect(
      sheet.getByRole('heading', { name: 'SK Žabovřesky' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Mezičasy' }).click();
    await expect(page).toHaveURL(/report=splits/);
    await expect(
      sheet.getByRole('columnheader', { name: /1 \(31\)/ }).first()
    ).toBeVisible();

    await page.getByRole('button', { name: 'Nedoplatky' }).click();
    await expect(sheet.getByText('Interní – nevyvěšovat')).toBeVisible();
    await page.reload();
    await expect(sheet.getByText('2026120401')).toBeVisible();
  });

  test('lays the sheet out in columns with vacant slots and relative times', async ({
    page,
  }) => {
    await mockApi(page, { signedIn: true, graphql: managementGraphql });
    await page.goto(url);
    const sheet = page.getByRole('article');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText('volný slot')).toHaveCount(0);

    await page.getByLabel('Sloupce').selectOption('2');
    await page.getByLabel('Zobrazit volné startovní sloty').check();
    await page.getByLabel('Formát startovního času').selectOption('relative');
    await page.getByLabel('Zalomení').selectOption('auto');
    await expect(page).toHaveURL(/breaks=auto/);
    await page.getByLabel('Zalomení').selectOption('column');
    await expect(page).toHaveURL(/columns=2/);
    await expect(page).toHaveURL(/vacant=true/);
    await expect(page).toHaveURL(/time=relative/);
    await expect(page).toHaveURL(/breaks=column/);
    await expect(sheet.getByText('volný slot')).toHaveCount(2);
    await expect(
      sheet.getByRole('cell', { name: '10:00' }).first()
    ).toBeVisible();

    // Two classes side by side: the second one starts in the second column.
    const [first, second] = await sheet
      .locator('.report-sheet__group')
      .evaluateAll(groups =>
        groups.map(group => group.getBoundingClientRect().left)
      );
    expect(second).toBeGreaterThan(first!);

    // A column that continues a group has no head: a head means a new group.
    const head = sheet.locator('thead').first();
    await expect(head).toHaveCSS('display', 'table-row-group');

    await page.reload();
    await expect(page.getByLabel('Sloupce')).toHaveValue('2');
    await expect(sheet.getByText('volný slot')).toHaveCount(2);

    await page.getByLabel('Sloupce').selectOption('1');
    // A new column in one column is a new page.
    await expect(page.getByLabel('Zalomení')).toHaveValue('page');
    // On pages the head repeats.
    await expect(head).toHaveCSS('display', 'table-header-group');
  });

  test('divides the list of the starter by start intervals', async ({
    page,
  }) => {
    await mockApi(page, { signedIn: true, graphql: managementGraphql });
    await page.goto(`${url}?by=start&vacant=true`);
    const sheet = page.getByRole('article');
    const interval = sheet.getByRole('rowheader', {
      name: /^10:00/,
    });
    await expect(interval).toBeVisible();
    await expect(interval).toContainText('00 · 1 závodník');
    await expect(
      sheet.getByRole('rowheader', { name: /^11:00.*Volné sloty: 1/ })
    ).toBeVisible();
    await page.getByLabel('Seskupit podle').selectOption('class');
    await expect(sheet.getByRole('rowheader')).toHaveCount(0);
  });

  test('prints only the sheet', async ({ page }, testInfo) => {
    await mockApi(page, { signedIn: true, graphql: managementGraphql });
    await page.goto(`${url}?report=splits`);
    const sheet = page.getByRole('article');
    await expect(sheet.getByRole('table')).toHaveCount(2);
    await page.emulateMedia({ media: 'print' });
    await expect(sheet).toBeVisible();
    await expect(page.locator('nav').first()).toBeHidden();
    await expect(page.locator('h1', { hasText: 'Sestavy' })).toBeHidden();
    if (testInfo.project.name === 'chromium') {
      // page.pdf exists only in Chromium.
      const pdf = await page.pdf({
        path: testInfo.outputPath('splits.pdf'),
        preferCSSPageSize: true,
      });
      expect(pdf.length).toBeGreaterThan(1000);
    }
  });

  test('works on a phone without sideways scrolling of the page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, {
      signedIn: true,
      graphql: managementGraphql,
      theme: 'dark',
    });
    await page.goto(`${url}?report=results`);
    await expect(page.getByRole('article')).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      )
    ).toBe(true);
  });
});
