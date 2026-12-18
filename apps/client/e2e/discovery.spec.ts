import { expect, test, type Page } from '@playwright/test';
import {
  LONG_NAME,
  liveEvents,
  mockDiscovery,
  upcomingEvents,
} from './support/discovery-events';

const SHOTS_DIR = process.env.DISCOVERY_SHOTS_DIR;

async function shot(page: Page, name: string) {
  if (!SHOTS_DIR) return;
  await page.screenshot({ path: `${SHOTS_DIR}/${name}.png`, fullPage: true });
}

async function selectView(page: Page, name: RegExp) {
  await page
    .getByRole('group', { name: 'Zobrazení' })
    .first()
    .getByRole('button', { name })
    .click();
}

for (const width of [1440, 390]) {
  test.describe(`Landing at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('prioritises LIVE events, then upcoming and recent results', async ({
      page,
    }) => {
      await mockDiscovery(page);
      await page.goto('/');

      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Každé ražení. Každá změna. Živě.',
        })
      ).toBeVisible();

      const live = page.getByTestId('live-now-panel');
      await expect(
        live.getByRole('heading', { name: 'Živě teď' })
      ).toBeVisible();
      await expect(
        live.getByRole('heading', { name: 'Mistrovství ČR ve sprintu' })
      ).toBeVisible();
      await expect(
        live.getByRole('link', { name: 'Sledovat živě' })
      ).toHaveAttribute('href', '/events/live-1?tab=results');
      await expect(
        live
          .getByRole('list', { name: 'Další živé akce' })
          .getByRole('link', { name: /Oblastní žebříček Vysočina/ })
      ).toBeVisible();

      const upcoming = page.getByRole('region', { name: 'Nejbližší akce' });
      await expect(
        upcoming.getByRole('link', { name: /Pražský žebříček – noční/ })
      ).toBeVisible();
      await expect(
        upcoming.getByText('Přihlášky otevřeny').first()
      ).toBeVisible();

      const recent = page.getByRole('region', { name: 'Nedávné výsledky' });
      await expect(
        recent.getByRole('link', { name: /Podzimní Praha – 2. etapa/ })
      ).toHaveAttribute('href', '/events/done-1?tab=results');

      // The illustration scene is gone (AC-04a).
      await expect(page.locator('img[src*="illustrations"]')).toHaveCount(0);
      await shot(page, `landing-${width}-light`);
    });

    test('landing in dark theme', async ({ page }) => {
      await mockDiscovery(page, {}, { theme: 'dark' });
      await page.goto('/');
      await expect(page.locator('html')).toHaveClass(/dark/);
      await expect(page.getByTestId('live-now-panel')).toBeVisible();
      await shot(page, `landing-${width}-dark`);
    });
  });
}

test.describe('Landing LIVE edge cases', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('features the next event when nothing is LIVE', async ({ page }) => {
    await mockDiscovery(page, { live: [] });
    await page.goto('/');
    const panel = page.getByTestId('live-now-panel');
    await expect(
      panel.getByRole('heading', { name: 'Právě neprobíhá žádná akce' })
    ).toBeVisible();
    await expect(
      panel.getByRole('heading', { name: 'Pražský žebříček – noční' })
    ).toBeVisible();
    await expect(
      panel.getByRole('link', { name: 'Sledovat živě' })
    ).toHaveCount(0);
  });

  test('shows one LIVE event without the other-live list', async ({ page }) => {
    await mockDiscovery(page, { live: liveEvents.slice(0, 1) });
    await page.goto('/');
    const panel = page.getByTestId('live-now-panel');
    await expect(
      panel.getByRole('heading', { name: 'Mistrovství ČR ve sprintu' })
    ).toBeVisible();
    await expect(panel.getByRole('list')).toHaveCount(0);
  });

  test('shows an empty state without any events', async ({ page }) => {
    await mockDiscovery(page, { live: [], upcoming: [], recent: [] });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'Právě neprobíhá žádná akce' })
    ).toBeVisible();
    await expect(page.getByText('Žádné nedávné akce').first()).toBeVisible();
  });
});

test.describe('Event discovery at 1440px', () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test('cards show status, generated cover for broken images and actions', async ({
    page,
  }) => {
    await mockDiscovery(page);
    await page.goto('/');
    const events = page.getByRole('region', { name: 'Akce', exact: true });
    await events.getByRole('tab', { name: 'Plánované' }).click();
    await selectView(page, /Dlaždice/);

    const card = page
      .getByTestId('event-card')
      .filter({ hasText: 'Pražský žebříček – noční' })
      .first();
    await expect(card.getByText(/^nadcházející$/i)).toBeVisible();
    await expect(card.getByTestId('event-cover-generated')).toBeVisible();
    await expect(card.getByText('Přihlášky otevřeny')).toBeVisible();
    await expect(
      card.getByRole('link', { name: 'Dohlásit se' })
    ).toHaveAttribute('href', '/events/up-1?tab=info#entries');
    const closed = page
      .getByTestId('event-card')
      .filter({ hasText: 'Zimní liga Brno' })
      .first();
    await expect(closed.getByRole('link', { name: 'Detail' })).toHaveAttribute(
      'href',
      '/events/up-2?tab=info'
    );
    await shot(page, 'cards-1440-light');
  });

  test('table view lists date, event, place, discipline, status and entries', async ({
    page,
  }) => {
    await mockDiscovery(page);
    await page.goto('/');
    const events = page.getByRole('region', { name: 'Akce', exact: true });
    await events.getByRole('tab', { name: 'Všechny' }).click();
    await selectView(page, /Seznam/);

    const table = page.getByRole('table');
    await expect(
      table.getByRole('columnheader', { name: 'Datum' })
    ).toBeVisible();
    await expect(
      table.getByRole('columnheader', { name: 'Disciplína' })
    ).toBeVisible();
    const liveRow = table.getByRole('row', {
      name: /Mistrovství ČR ve sprintu/,
    });
    await expect(liveRow.getByText(/^probíhá$/i)).toBeVisible();
    await expect(
      table
        .getByRole('row', { name: /Zimní liga Brno/ })
        .getByText('Přihlášky uzavřeny')
    ).toBeVisible();
    await shot(page, 'table-1440-light');
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`map view is full-bleed with the list and controls (${theme})`, async ({
      page,
    }) => {
      await mockDiscovery(page, {}, { theme });
      await page.goto('/');
      await selectView(page, /Mapa/);

      const map = page.getByTestId('event-map-view');
      await expect(map).toBeVisible();
      const list = map.getByRole('list', { name: 'Akce na mapě' });
      // LIVE events come first in the side list.
      await expect(list.getByRole('link').first()).toContainText(
        'Mistrovství ČR ve sprintu'
      );
      await expect(
        map.getByRole('button', { name: 'Přiblížit' })
      ).toBeVisible();
      await expect(
        map.getByRole('button', { name: 'Zobrazit moji polohu' })
      ).toBeVisible();
      await expect(page.locator('.leaflet-control-attribution')).toBeVisible();
      await expect(
        page.locator('.event-map-marker--live').first()
      ).toBeAttached();

      // The map reaches the content edges (full-bleed inside the page frame).
      const box = await map.boundingBox();
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(1400);

      // "Search this area" filters the list to the visible map bounds.
      await page.mouse.move(1000, 700);
      for (let i = 0; i < 6; i += 1) {
        await map.getByRole('button', { name: 'Přiblížit' }).click();
      }
      await map.getByRole('button', { name: 'Hledat v této oblasti' }).click();
      await expect(
        map.getByRole('button', { name: 'Zobrazit všechny akce' })
      ).toBeVisible();
      await map.getByRole('button', { name: 'Zobrazit všechny akce' }).click();
      await expect(list.getByRole('link')).toHaveCount(7);
      await shot(page, `map-1440-${theme}`);
    });
  }
});

test.describe('Event discovery at 390px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('list view groups events by month and wraps long names', async ({
    page,
  }) => {
    await mockDiscovery(page, { live: [], recent: [] });
    await page.goto('/');
    const events = page.getByRole('region', { name: 'Akce', exact: true });
    await events.getByRole('tab', { name: 'Plánované' }).click();
    await selectView(page, /Seznam/);

    await expect(
      page.getByRole('region', { name: /prosinec 2026/i })
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: /leden 2027/i })
    ).toBeVisible();
    const longRow = page
      .getByRole('region', { name: /leden 2027/i })
      .getByRole('link', { name: new RegExp(LONG_NAME.slice(0, 20)) });
    await expect(longRow).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await shot(page, 'discovery-390-light');
  });

  test('cards fit 320px without horizontal scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await mockDiscovery(page, { upcoming: upcomingEvents });
    await page.goto('/');
    await selectView(page, /Dlaždice/);
    await expect(page.getByTestId('event-card').first()).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
