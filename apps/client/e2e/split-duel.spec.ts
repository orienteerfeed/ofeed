import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) {
  test.describe(`Split duel at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 } });

    test('compares three selected runners and hides the duel below two', async ({
      page,
    }) => {
      await page.goto('/e2e/fixtures/results-refresh.html?view=splits');
      const all = page.getByRole('tab', { name: 'All', exact: true });
      const duelTab = page.getByRole('tab', { name: 'Duel', exact: true });
      const selectRunners = page.getByRole('button', {
        name: /^Select runners/,
      });
      await expect(all).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('table')).toHaveCount(1);
      await expect(selectRunners).toBeHidden();
      await duelTab.click();
      await expect(page.getByRole('table')).toHaveCount(0);
      await expect(selectRunners).toHaveAttribute('aria-expanded', 'true');
      const filter = page.getByRole('searchbox', {
        name: 'Search by runner or club',
      });
      const duel = page.getByRole('table', { name: 'Duel' });

      await filter.fill('Runner 1');
      await page.getByRole('checkbox', { name: /^Runner 1 / }).check();
      await expect(duel).toHaveCount(0);
      await filter.fill('Runner 2');
      await page.getByRole('checkbox', { name: /^Runner 2 / }).check();
      await expect(duel.getByRole('columnheader')).toHaveCount(3);
      await filter.fill('Runner 3');
      await page.getByRole('checkbox', { name: /^Runner 3 / }).check();
      await expect(duel.getByRole('columnheader')).toHaveCount(4);
      const firstLeg = duel.getByRole('row', { name: /1 \(31\)/ });
      const fastest = firstLeg.getByRole('cell').nth(0);
      const slower = firstLeg.getByRole('cell').nth(1);
      await expect(fastest).not.toHaveAttribute('data-state');
      await expect(
        fastest.getByText('1:01', { exact: true }).first()
      ).toHaveAttribute('data-state', 'fastest');
      await expect(fastest).toContainText('Fastest leg time');
      await expect(
        fastest.getByText('1:01', { exact: true }).last()
      ).toHaveAttribute('data-state', 'leading');
      await expect(fastest).toContainText('Best cumulative time');
      await expect(
        slower.getByText('1:02', { exact: true }).first()
      ).toHaveAttribute('data-state', 'largest-loss');
      await expect(slower).toContainText('Largest percentage loss');
      const secondLeg = duel.getByRole('row', { name: /2 \(32\)/ });
      const secondRunner = secondLeg.getByRole('cell').nth(1);
      await expect(secondRunner).toContainText(
        /Leg time 1:00\s*\(1\).*Cumulative time 2:02\s*\(2\)/
      );
      await expect(
        duel.getByRole('rowheader', { name: 'Finish' })
      ).toBeAttached();

      await all.click();
      await expect(duel).toBeHidden();
      await expect(page.getByRole('table')).toHaveCount(1);
      await duelTab.click();
      await expect(duel.getByRole('columnheader')).toHaveCount(4);
      await filter.fill('Runner 3');
      await page.getByRole('checkbox', { name: /^Runner 3 / }).uncheck();
      await filter.fill('Runner 2');
      await page.getByRole('checkbox', { name: /^Runner 2 / }).uncheck();
      await expect(duel).toHaveCount(0);
    });

    test('offers runners immediately and preserves explicit removal of the profile match', async ({
      page,
    }) => {
      await page.goto(
        '/e2e/fixtures/results-refresh.html?view=splits&signedInDuel'
      );
      const duelTab = page.getByRole('tab', { name: 'Duel', exact: true });
      await duelTab.click();
      const ownRunner = page.getByRole('checkbox', { name: /^Runner 7 / });
      await expect(ownRunner).toBeChecked();
      const otherRunner = page.getByRole('checkbox', { name: /^Runner 1 / });
      await otherRunner.check();
      const duel = page.getByRole('table', { name: 'Duel' });
      await expect(
        duel.getByRole('columnheader', { name: 'Runner 7 Jan' })
      ).toBeVisible();
      await ownRunner.uncheck();
      await page.getByRole('tab', { name: 'All', exact: true }).click();
      await duelTab.click();
      await expect(ownRunner).not.toBeChecked();
      await expect(otherRunner).toBeChecked();
    });
  });
}
