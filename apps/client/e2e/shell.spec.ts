import { expect, test } from '@playwright/test';
import { mockApi } from './support/mock-api';

test.describe('App shell', () => {
  test('desktop header shows logo, navigation and sign in', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await mockApi(page);
    await page.goto('/about');
    const header = page.locator('header[data-navbar]');
    await expect(header.getByText('OFEED')).toBeVisible();
    await expect(
      header.getByRole('link', { name: 'Přihlásit' })
    ).toBeVisible();
    await expect(page.locator('[data-bottom-nav]')).toBeHidden();
  });

  test('mobile shows the bottom navigation for anonymous users', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page);
    await page.goto('/about');
    const nav = page.locator('[data-bottom-nav]');
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link')).toHaveCount(3);
    await expect(nav.getByRole('link', { name: 'O nás' })).toHaveAttribute(
      'aria-current',
      'page'
    );
  });

  test('mobile shows account sections when signed in', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockApi(page, { signedIn: true });
    await page.goto('/about');
    const nav = page.locator('[data-bottom-nav]');
    await expect(nav.getByRole('link', { name: 'Profil' })).toBeVisible();
    await expect(nav.getByRole('link')).toHaveCount(4);
  });

  test('dark theme applies the dark tokens', async ({ page }) => {
    await mockApi(page, { theme: 'dark' });
    await page.goto('/about');
    await expect(page.locator('html')).toHaveClass(/dark/);
    const bg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bg).not.toBe('rgb(255, 255, 255)');
  });
});
