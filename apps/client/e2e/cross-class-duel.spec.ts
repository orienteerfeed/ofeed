import { expect, test } from '@playwright/test';

const url = '/e2e/fixtures/cross-class.html';

for (const width of [1280, 390]) {
  test.describe(`Cross-class duel at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('selects the own result and favorites, and keeps explicit choices', async ({
      page,
    }) => {
      await page.goto(`${url}?signedIn`);
      const crossTab = page.getByRole('tab', { name: 'Cross-class duel' });
      await crossTab.click();
      await expect(page).toHaveURL(/splitView=cross-class/);

      await expect(
        page.getByRole('checkbox', { name: /Alpha Jan.*My result/ })
      ).toBeChecked();
      const favorite = page.getByRole('checkbox', { name: /Bravo Jan/ });
      await expect(favorite).toBeChecked();
      const table = page.getByRole('table', { name: 'Cross-class duel' });
      await expect(table.getByRole('columnheader')).toHaveCount(3);

      await page.getByRole('checkbox', { name: /Charlie Jan/ }).check();
      await expect(table.getByRole('columnheader')).toHaveCount(4);
      await favorite.uncheck();
      await expect(table.getByRole('columnheader')).toHaveCount(3);

      await page.getByRole('tab', { name: 'All', exact: true }).click();
      await expect(page).not.toHaveURL(/splitView/);
      await crossTab.click();
      await expect(favorite).not.toBeChecked();
      await expect(
        page.getByRole('checkbox', { name: /Charlie Jan/ })
      ).toBeChecked();
    });

    test('lets a guest choose competitors across classes and switch modes', async ({
      page,
    }) => {
      await page.goto(`${url}?splitView=cross-class`);
      await expect(
        page.getByText('Choose the reference competitor.')
      ).toBeVisible();
      await page
        .getByRole('button', { name: 'Set Alpha Jan as reference' })
        .click();
      await expect(
        page.getByText('You have no favorites.', { exact: false })
      ).toBeVisible();
      await page.getByRole('checkbox', { name: /Charlie Jan/ }).check();

      const table = page.getByRole('table', { name: 'Cross-class duel' });
      await expect(table.getByRole('row', { name: /31 → 45/ })).toContainText(
        '+0:10'
      );
      const all = page.getByRole('button', { name: 'Shared by all' });
      await all.click();
      await expect(all).toHaveAttribute('aria-pressed', 'true');
      await expect(page.getByText('All selected: 2 shared legs')).toBeVisible();
      await expect(
        page.getByText('Cumulative difference to the reference')
      ).toBeVisible();
      // The page itself never scrolls sideways; wide tables scroll inside.
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollWidth <=
            document.documentElement.clientWidth
        )
      ).toBe(true);
    });
  });
}
