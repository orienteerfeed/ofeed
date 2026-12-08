import { expect, test } from '@playwright/test';
import { HomePage } from './pages/home.page';
import { mockDiscovery } from './support/discovery-events';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jf2kAAAAASUVORK5CYII=',
  'base64'
);

test('masks only desktop tiles and keeps the map usable through a tile outage', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockDiscovery(page);
  let unavailable = true;
  await page.route(/\/maps\/tiles\/session$/, route =>
    route.fulfill({ status: 204 })
  );
  await page.route(/\/maps\/tiles\/raster\//, route =>
    unavailable
      ? route.fulfill({ status: 503, body: '' })
      : route.fulfill({ status: 200, contentType: 'image/png', body: PIXEL })
  );

  const home = new HomePage(page);
  await home.goto();
  await home.switchTab('ALL');
  await page.getByRole('button', { name: 'Mapa', exact: true }).click();

  const map = page.getByTestId('event-map-view');
  const tilePane = map.locator('.leaflet-tile-pane');
  const notice = map
    .getByRole('status', {
      name: '',
    })
    .filter({ hasText: 'Mapový podklad je dočasně nedostupný' });
  await expect(notice).toBeVisible();
  await expect(tilePane).toHaveCSS('mask-image', /linear-gradient/);
  await expect(map.locator('.leaflet-container')).toHaveCSS(
    'mask-image',
    'none'
  );
  await expect(map.locator('.leaflet-container').locator('..')).toHaveCSS(
    'mask-image',
    'none'
  );
  await expect(map.locator('.react-mapy-provider-branding')).toBeVisible();
  await expect(map.locator('.leaflet-marker-icon').first()).toBeVisible();
  await expect(map.locator('.leaflet-marker-pane')).toHaveCSS(
    'mask-image',
    'none'
  );

  unavailable = false;
  await map.getByRole('button', { name: 'Přiblížit' }).click();
  await expect(tilePane.locator('.leaflet-tile-loaded').first()).toBeVisible();
  await expect(notice).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(tilePane).toHaveCSS('mask-image', 'none');
});
