import { expect, test } from '@playwright/test';
import { HomePage, type HomeTab } from './pages/home.page';
import { mockDiscovery } from './support/discovery-events';

test.describe('Home page', () => {
  test.beforeEach(async ({ page }) => {
    await mockDiscovery(page);
  });

  test('loads without errors', async ({ page }) => {
    const home = new HomePage(page);
    await home.goto();

    await expect(home.getNavbar()).toBeVisible();
    await expect(home.getClaim()).toBeVisible();
    await expect(page).toHaveURL('/');
  });

  test('event tabs are visible', async ({ page }) => {
    const home = new HomePage(page);
    await home.goto();

    for (const tab of ['OVERVIEW', 'UPCOMING', 'RECENT', 'ALL'] as const) {
      await expect(home.getTab(tab)).toBeVisible();
    }
  });

  test('switching tabs does not crash the page', async ({ page }) => {
    const home = new HomePage(page);
    await home.goto();

    const tabs: HomeTab[] = ['UPCOMING', 'RECENT', 'ALL', 'OVERVIEW'];
    for (const tab of tabs) {
      await home.switchTab(tab);
      await expect(home.getTab(tab)).toHaveAttribute('aria-selected', 'true');
      await expect(page).not.toHaveURL(/error/);
    }
  });

  test('landing quick links switch the discovery tab', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const home = new HomePage(page);
    await home.goto();

    await page.getByRole('button', { name: 'Archiv výsledků' }).click();
    await expect(home.getTab('RECENT')).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await page
      .getByRole('region', { name: 'Nejbližší akce' })
      .getByRole('button', { name: 'Kalendář' })
      .click();
    await expect(home.getTab('UPCOMING')).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });

  test('page title is set', async ({ page }) => {
    const home = new HomePage(page);
    await home.goto();

    await expect(page).toHaveTitle(/.+/);
  });
});
