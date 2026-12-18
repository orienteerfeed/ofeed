import { expect, test, type Page } from '@playwright/test';
import type {} from './fixtures/results-refresh';

// Designed results screens (issue #705): category results, live feed and
// splits. Assertions use roles, text and data attributes, never palette classes.
const fixture = (params: string, dark = false) =>
  `/e2e/fixtures/results-refresh.html?${params}&catalog${dark ? '&dark' : ''}`;

const shot = (page: Page, name: string) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

for (const dark of [false, true]) {
  const theme = dark ? 'dark' : 'light';

  test(`desktop category results (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.clock.install();
    await page.goto(
      fixture('view=category&sticky&radioProgress&class=H21', dark)
    );
    const table = page.locator('[data-results-table="category"]');
    await expect(table.locator('tbody tr').first()).toBeVisible();

    // Kategorie | Klub | Živě switch stays, with pressed state.
    const views = page.getByRole('group', { name: 'Results view' });
    await expect(views.getByRole('button')).toHaveText([
      'Category',
      'Club',
      'Live',
    ]);
    await expect(
      views.getByRole('button', { name: 'Category' })
    ).toHaveAttribute('aria-pressed', 'true');

    // Category sidebar with filter and the current class.
    const sidebar = page.getByRole('navigation', { name: 'Categories' });
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByRole('button', { name: /^H21/ })).toHaveAttribute(
      'aria-current',
      'true'
    );
    await sidebar.getByRole('searchbox', { name: 'Filter' }).fill('d3');
    await expect(sidebar.getByRole('listitem')).toHaveText(['D35']);
    await sidebar.getByRole('searchbox', { name: 'Filter' }).fill('');

    // Class header with course facts, freshness and print.
    await expect(page.getByRole('heading', { name: 'H21' })).toBeVisible();
    await expect(page.locator('[data-results-header]')).toContainText(
      '3.2 km · 18 controls · 80 competitors'
    );
    await expect(page.locator('[data-freshness="live"]')).toContainText(
      'Live · updated'
    );
    await expect(page.getByRole('button', { name: 'Print' })).toBeVisible();

    // Headers show control codes only, never R1-style labels.
    const headers = await table
      .locator('thead th')
      .evaluateAll(cells => cells.map(cell => cell.textContent?.trim()));
    expect(headers).toContain('31');
    expect(headers).toContain('32');
    expect(headers.some(text => /^R\d/.test(text ?? ''))).toBe(false);

    // Radio cell: time, rank in parentheses and loss; fastest emphasised.
    const leader = table.locator('tbody tr').first();
    const firstRadio = leader.locator('td[data-col="radio"]').first();
    await expect(firstRadio).toHaveAttribute('data-fastest', 'true');
    await expect(firstRadio.locator('[data-radio-rank]')).toHaveText('(1)');
    await expect(firstRadio.locator('[data-radio-loss]')).toHaveText('+0:00');
    await expect(
      table.locator('tbody tr').nth(1).locator('td[data-col="radio"]').first()
    ).not.toHaveAttribute('data-fastest');

    // A running competitor shows the running clock at the next control.
    const running = table
      .locator('tbody tr')
      .filter({ has: page.getByTitle('Runner 2 Jan', { exact: true }) });
    await expect(
      running
        .locator('td[data-col="radio"]')
        .first()
        .locator('[data-running-time]')
    ).toBeVisible();
    await expect(running).toContainText('running');

    await shot(page, `desktop-category-${theme}`);
  });

  test(`mobile category results (${theme})`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.clock.install();
    await page.goto(
      fixture('view=category&sticky&radioProgress&class=H21', dark)
    );
    const table = page.locator('[data-results-table="category"]');
    await expect(table.locator('tbody tr').first()).toBeVisible();

    const chips = page.getByRole('group', { name: 'Categories' });
    await expect(chips.getByRole('button', { name: 'H21' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(
      page.getByRole('navigation', { name: 'Categories' })
    ).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'All categories' })
    ).toBeVisible();
    await expect(page.locator('[data-freshness]')).toContainText('finished');

    // Every radio control plus the finish side by side; finish and loss share
    // a column, so the separate loss column is hidden.
    await expect(table.locator('thead th[data-col="radio"]')).toHaveCount(2);
    await expect(table.locator('thead th[data-col="time"]')).toBeVisible();

    // Horizontal scroll keeps rank and name pinned.
    const pinned = await table.evaluate(element => {
      const scroller = element.parentElement!;
      scroller.scrollLeft = scroller.scrollWidth;
      const left = scroller.getBoundingClientRect().left;
      const row = element.querySelector('tbody tr')!;
      return {
        scrolled: scroller.scrollLeft > 0,
        offsets: [...row.children]
          .slice(0, 2)
          .map(cell => Math.round(cell.getBoundingClientRect().left - left)),
        rankWidth: Math.round(row.children[0]!.getBoundingClientRect().width),
      };
    });
    expect(pinned.scrolled).toBe(true);
    expect(pinned.offsets).toEqual([0, pinned.rankWidth]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBeLessThanOrEqual(391);

    await chips.getByRole('button', { name: 'D21' }).click();
    await expect(chips.getByRole('button', { name: 'D21' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await page.goto(
      fixture('view=category&sticky&radioProgress&class=H21', dark)
    );
    await expect(table.locator('tbody tr').first()).toBeVisible();
    await shot(page, `mobile-category-${theme}`);
  });

  test(`mobile live feed (${theme})`, async ({ page }) => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(fixture('view=live&sticky&compact&class=H21', dark));
      await page
        .getByRole('group', { name: 'Results view' })
        .getByRole('button', { name: 'Live' })
        .click();
      const feed = page.getByRole('list', { name: 'Live Feed' });
      const items = feed.locator('[data-feed-item]');
      await expect(items.first()).toBeVisible();
      await expect(page.locator('[data-sync="synced"]')).toContainText(
        'Synchronised'
      );
      await expect(items.first()).toContainText('Result');
      await expect(
        items.first().getByRole('button', { name: 'D35C' })
      ).toBeVisible();
      await expect(items.first().locator('[data-feed-summary]')).toContainText(
        /\d+:\d{2}/
      );
      // Feed texts never use R1-style control labels.
      await expect(feed).not.toContainText(/\bR\d+\b/);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBeLessThanOrEqual(width + 1);
      if (width === 390) await shot(page, `mobile-live-${theme}`);
    }
  });
}

test('mobile splits table and chart use control codes and chart tokens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(fixture('view=splits&sticky&class=H21'));
  const table = page.getByRole('table');
  await expect(table.locator('tbody tr').first()).toBeVisible();
  const headers = await table
    .locator('thead th')
    .evaluateAll(cells => cells.map(cell => cell.textContent?.trim()));
  expect(headers.some(text => text?.startsWith('31'))).toBe(true);
  expect(headers.some(text => /^\d+ \(\d+\)/.test(text ?? ''))).toBe(false);
  await expect(
    table.locator('[data-split-time="leg"][data-state="fastest"]').first()
  ).toBeAttached();
  await shot(page, 'mobile-splits-table');

  await page.getByRole('tab', { name: 'Chart' }).click();
  const lines = page.locator('.recharts-wrapper path[stroke^="var(--chart-"]');
  await expect(lines.first()).toBeAttached();
  expect(await lines.count()).toBeGreaterThanOrEqual(3);
  await expect(page.locator('.recharts-wrapper path[stroke^="#"]')).toHaveCount(
    0
  );
  await shot(page, 'mobile-splits-chart');
});

test('print output keeps the whole category table', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(fixture('view=category&sticky&radioProgress&class=H21'));
  const table = page.locator('[data-results-table="category"]');
  await expect(table.locator('tbody tr').first()).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden();
  await expect(page.getByRole('group', { name: 'Results view' })).toBeHidden();
  const overflow = await table.evaluate(element => ({
    position: getComputedStyle(element.querySelector('tbody td')!).position,
    clipped:
      element.parentElement!.scrollWidth >
      element.parentElement!.clientWidth + 1,
  }));
  expect(overflow).toEqual({ position: 'static', clipped: false });
});

test('print respects a category configured without times', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(fixture('view=category&pending&class=H21&noTimes'));

  const report = page.getByTestId('category-print-report');
  await expect(report).toBeAttached();
  await expect(report).toBeHidden();
  await page.emulateMedia({ media: 'print' });
  await expect(report).toBeVisible();
  await expect(report.locator('thead th')).toHaveText([
    '#',
    'Name',
    'Club',
    'Status',
  ]);

  const finished = report
    .locator('tbody tr')
    .filter({ hasText: 'Runner 1 Jan' });
  await expect(finished.locator('td').last()).toHaveText('OK');
  const pending = report
    .locator('tbody tr')
    .filter({ hasText: 'Runner 2 Jan' });
  await expect(pending.locator('td').last()).not.toBeEmpty();
  await expect(report.locator('tbody')).not.toContainText(/\d{1,2}:\d{2}/);
});
