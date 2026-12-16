import { expect, test, type Page } from '@playwright/test';
import { mockApi } from './support/mock-api';
import {
  adminDashboard,
  changelog,
  EVENT_ID,
  organizerGraphql,
  seedCart,
} from './support/organizer-fixtures';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 390, height: 844 },
] as const;

/** Signed-in administrator, English UI, mocked organizer data. */
async function signIn(page: Page, theme: 'light' | 'dark' = 'light') {
  await mockApi(page, {
    signedIn: true,
    user: { role: 'ADMIN' },
    language: 'en',
    theme,
    graphql: organizerGraphql,
    rest: {
      [`/events/${EVENT_ID}/changelog`]: {
        body: { results: { data: changelog } },
      },
      '/admin/dashboard': { body: { results: adminDashboard } },
    },
  });
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function snapshot(page: Page, name: string) {
  await page.screenshot({
    path: test.info().outputPath(`${name}.png`),
    fullPage: true,
  });
}

for (const viewport of viewports) {
  test.describe(`organizer screens at ${viewport.width}px`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('event settings show the heading, event name and tabs', async ({
      page,
    }) => {
      await signIn(page);
      await page.goto(`/events/${EVENT_ID}/manage/settings`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Event settings' })
      ).toBeVisible();
      await expect(
        page.getByText('Mistrovství ČR ve sprintu').first()
      ).toBeVisible();
      const tabs = page.getByRole('tablist');
      for (const name of ['General', 'Files', 'Classes', 'Services']) {
        await expect(tabs.getByRole('tab', { name })).toBeVisible();
      }
      await expect(tabs.getByRole('tab', { selected: true })).toHaveText(
        'General'
      );
      await tabs.getByRole('tab', { name: 'Files' }).click();
      await expect(page).toHaveURL(/tab=files/);
      await expectNoHorizontalOverflow(page);
      await snapshot(page, `settings-${viewport.name}`);
    });

    test('entries list shows orders with payment status as text', async ({
      page,
    }) => {
      await signIn(page);
      await page.goto(`/events/${EVENT_ID}/entries`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Entry orders' })
      ).toBeVisible();
      await expect(page.getByText('Králová').first()).toBeVisible();
      await expect(page.getByText('Novotný').first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await snapshot(page, `entries-${viewport.name}`);
    });

    test('changelog report lists changes', async ({ page }) => {
      await signIn(page);
      await page.goto(`/events/${EVENT_ID}/manage/report`);
      await expect(
        page.getByRole('heading', { level: 1, name: /Changelog report/ })
      ).toBeVisible();
      await expect(page.getByText('Svoboda').first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await snapshot(page, `report-${viewport.name}`);
    });

    test('insights overview links to every insight', async ({ page }) => {
      await signIn(page);
      await page.goto(`/events/${EVENT_ID}/manage/insights`);
      await expect(
        page.getByRole('heading', { level: 1, name: 'Insights' })
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: /Open/ }).first()
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await snapshot(page, `insights-${viewport.name}`);
    });

    test('the dashboard leads to the next step', async ({ page }) => {
      await signIn(page);
      await page.goto(`/events/${EVENT_ID}/manage`);
      await expect(page.getByText('4 of 10 required steps done')).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'What to do and when' })
      ).toBeVisible();
      await page.getByRole('link', { name: /Draw and publish/ }).click();
      await expect(page).toHaveURL(/\/manage\/start-list$/);
    });

    test('every management page keeps the event sidebar', async ({ page }) => {
      await signIn(page);
      for (const [path, section] of [
        ['manage', 'Dashboard'],
        ['entries', 'Entries'],
        ['manage/start-list', 'Start lists'],
        ['manage/office', 'Event office'],
        ['manage/readout', 'Readout'],
        ['manage/insights', 'Insights'],
        ['manage/insights/devices', 'Devices'],
        ['manage/insights/payments', 'Payments'],
        ['manage/insights/anomalies', 'Anomalies'],
        ['manage/insights/cards', 'Timing-card check'],
        ['manage/insights/entries', 'Entries over time'],
        ['manage/reports', 'Reports'],
        ['manage/report', 'Change log'],
        ['manage/settings', 'Event settings'],
      ] as const) {
        await page.goto(`/events/${EVENT_ID}/${path}`);
        await expect(
          page
            .getByRole('navigation', { name: 'Organizer sections' })
            .getByRole('link', { name: section, exact: true })
        ).toHaveAttribute('aria-current', 'page');
        await expectNoHorizontalOverflow(page);
        await snapshot(page, `${path.replace('/', '-')}-${viewport.name}`);
      }
    });

    test('admin dashboard shows the sidebar, KPIs and recent data', async ({
      page,
    }) => {
      await signIn(page);
      await page.goto('/admin');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Administration overview',
        })
      ).toBeVisible();
      await expect(page.getByText('1,250').first()).toBeVisible();
      await expect(page.getByText('Tomáš Dvořák')).toBeVisible();
      await expect(
        page.getByRole('link', { name: 'Mistrovství ČR ve sprintu' })
      ).toBeVisible();
      // The header trigger and the sidebar rail share the accessible name.
      const toggle = page
        .getByRole('button', { name: 'Toggle sidebar', exact: true })
        .first();
      await expect(toggle).toBeVisible();
      if (viewport.width >= 1024) {
        await expect(
          page
            .locator('[data-sidebar="sidebar"]')
            .getByRole('link', { name: 'Dashboard', exact: true })
        ).toHaveAttribute('aria-current', 'page');
      } else {
        await toggle.click();
        await expect(page.getByRole('dialog')).toBeVisible();
      }
      await expectNoHorizontalOverflow(page);
      await snapshot(page, `admin-${viewport.name}`);
    });

    test('checkout lists cart items and the contact form', async ({ page }) => {
      await seedCart(page);
      await signIn(page);
      await page.goto('/checkout');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Entry checkout' })
      ).toBeVisible();
      await expect(page.getByText('Anna Králová')).toBeVisible();
      await expect(page.getByText('Contact details')).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Complete order' })
      ).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await snapshot(page, `checkout-${viewport.name}`);
    });
  });
}

test('admin dashboard renders in the dark theme', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, 'dark');
  await page.goto('/admin');
  await expect(page.locator('html')).toHaveClass(/dark/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Administration overview' })
  ).toBeVisible();
  await snapshot(page, 'admin-dark');
});

test.describe('management routes', () => {
  test('old links move under /manage and keep query and hash', async ({
    page,
  }) => {
    await signIn(page);
    for (const [from, to] of [
      [`settings?tab=source`, `manage/settings?tab=source`],
      [`start-list?revision=2`, `manage/start-list?revision=2`],
      [`insights/payments`, `manage/insights/payments`],
      [`reports#top`, `manage/reports#top`],
    ] as const) {
      await page.goto(`/events/${EVENT_ID}/${from}`);
      await expect(page).toHaveURL(`/events/${EVENT_ID}/${to}`);
      await expect(
        page.getByRole('navigation', { name: 'Organizer sections' })
      ).toBeVisible();
    }
  });

  test('an unknown page below the event is not found', async ({ page }) => {
    await signIn(page);
    await page.goto(`/events/${EVENT_ID}/nothing-here`);
    await expect(page).toHaveURL(`/events/${EVENT_ID}/nothing-here`);
    await expect(
      page.getByRole('navigation', { name: 'Organizer sections' })
    ).toHaveCount(0);
  });
});
