import { expect, test, type Page } from '@playwright/test';
import { buildMockEvent, eventDetailId } from './support/event-detail-fixtures';
import { mockApi, type MockApiOptions } from './support/mock-api';

const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };

async function openEvent(
  page: Page,
  options: MockApiOptions & { event?: Record<string, unknown> } = {}
) {
  const { event, ...apiOptions } = options;
  await mockApi(page, {
    ...apiOptions,
    graphql: { Event: { event: buildMockEvent(event) }, ...apiOptions.graphql },
  });
  await page.goto(`/events/${eventDetailId}`);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Mistrovství ČR ve sprintu' })
  ).toBeVisible();
}

// Management access follows the current OWNER membership, not the creator.
const ownerAccess = {
  MyEventAccess: {
    myEventAccess: {
      eventId: eventDetailId,
      organizationId: null,
      roles: ['OWNER'],
      permissions: ['event.read'],
    },
  },
};

const header = (page: Page) => page.locator('[data-event-header]');

test.describe('Event detail header (1440 px)', () => {
  test.use({ viewport: desktop });

  test('shows status, date, QR and ORIS badges, subtitle and tabs', async ({
    page,
  }) => {
    await openEvent(page);
    const head = header(page);
    await expect(head.getByText('Probíhá')).toBeVisible();
    await expect(head.getByText('start 10:00')).toBeVisible();
    await expect(
      head.getByText('Brno, Lesná, Česká republika · Sprint · pořádá SK')
    ).toBeVisible();

    const oris = head.getByRole('link', { name: 'Otevřít v ORIS' });
    await expect(oris).toHaveAttribute(
      'href',
      'https://oris.ceskyorientak.cz/Zavod?id=9123'
    );
    await expect(oris).toHaveAttribute('target', '_blank');
    await expect(oris).toHaveAttribute('rel', 'noopener noreferrer');

    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveText(['Info', 'Výsledky', 'Mezičasy']);
    await expect(page.getByRole('tab', { selected: true })).toHaveText('Info');

    const actions = page.getByRole('group', { name: 'Ovládání akce' });
    await expect(actions.getByRole('button', { name: 'Zvuk' })).toBeVisible();
    await expect(
      actions.getByRole('button', { name: 'Upozornění' })
    ).toBeVisible();
    await expect(
      actions.getByRole('link', { name: 'Správa akce' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Otevřít nabídku' })
    ).toBeHidden();
  });

  test('QR popover shows the public URL with copy and download', async ({
    page,
    context,
    browserName,
  }) => {
    // WebKit has no clipboard permissions in Playwright.
    test.skip(browserName === 'webkit', 'clipboard permissions unsupported');
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await openEvent(page);
    await header(page).getByRole('button', { name: 'QR kód akce' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sdílet akci' });
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('img', { name: 'QR kód s odkazem na akci' })
    ).toBeVisible();
    await expect(dialog.getByTestId('event-share-url')).toHaveText(
      new RegExp(`/e/${eventDetailId}$`)
    );

    await dialog.getByRole('button', { name: 'Kopírovat odkaz' }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toMatch(new RegExp(`^https?://.+/e/${eventDetailId}$`));

    const download = page.waitForEvent('download');
    await dialog.getByRole('button', { name: 'Stáhnout PNG' }).click();
    expect((await download).suggestedFilename()).toBe(
      `ofeed-${eventDetailId}-qr.png`
    );

    await dialog.getByRole('button', { name: 'Zavřít' }).click();
    await expect(dialog).toBeHidden();
  });

  test('event owner sees one link to the event management', async ({
    page,
  }) => {
    await openEvent(page, { signedIn: true, graphql: ownerAccess });
    const actions = page.getByRole('group', { name: 'Ovládání akce' });
    await expect(
      actions.getByRole('link', { name: 'Správa akce' })
    ).toHaveAttribute('href', `/events/${eventDetailId}/manage`);
  });

  test('the creator without a current role gets no management link', async ({
    page,
  }) => {
    await openEvent(page, {
      signedIn: true,
      graphql: {
        MyEventAccess: {
          myEventAccess: {
            eventId: eventDetailId,
            organizationId: null,
            roles: [],
            permissions: [],
          },
        },
      },
    });
    await expect(page.getByRole('link', { name: 'Správa akce' })).toHaveCount(
      0
    );
  });

  test('ORIS badge is hidden without an ORIS source', async ({ page }) => {
    await openEvent(page, {
      event: { externalSource: null, externalEventId: null },
    });
    await expect(
      header(page).getByRole('link', { name: 'Otevřít v ORIS' })
    ).toHaveCount(0);
  });

  test('dark theme uses the negative ORIS logo', async ({ page }) => {
    await openEvent(page, { theme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    const oris = header(page).getByRole('link', { name: 'Otevřít v ORIS' });
    await expect(oris.locator('img[data-variant="dark"]')).toBeVisible();
    await expect(oris.locator('img[data-variant="light"]')).toBeHidden();
  });

  test('tab switch keeps the deep link in the URL', async ({ page }) => {
    await openEvent(page);
    await page.getByRole('tab', { name: 'Mezičasy' }).click();
    await expect(page).toHaveURL(/tab=splits/);
    await expect(page.getByRole('tab', { name: 'Mezičasy' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
  });
});

test.describe('Event detail header (390 px)', () => {
  test.use({ viewport: mobile, hasTouch: true });

  test('keeps a single overflow menu and translated tabs', async ({ page }) => {
    await openEvent(page, { signedIn: true, graphql: ownerAccess });
    await expect(
      page.getByRole('group', { name: 'Ovládání akce' })
    ).toBeHidden();
    await expect(page.getByRole('tab')).toHaveText([
      'Info',
      'Výsledky',
      'Mezičasy',
    ]);
    await expect(page.getByRole('link', { name: 'Zpět' })).toBeVisible();

    await page.getByRole('button', { name: 'Otevřít nabídku' }).tap();
    const menu = page.getByRole('menu');
    await expect(
      menu.getByRole('menuitem', { name: 'Správa akce' })
    ).toBeVisible();
    await expect(menu.getByRole('button', { name: 'Zvuk' })).toBeVisible();
  });

  test('QR opens a bottom sheet', async ({ page }) => {
    await openEvent(page);
    await expect(page.locator('html')).toHaveAttribute('lang', 'cs');
    const trigger = header(page).getByRole('button', { name: 'QR kód akce' });
    await trigger.tap();
    const sheet = page.getByRole('dialog', { name: 'Sdílet akci' });
    await expect(sheet).toBeVisible();
    // Anchored to the bottom edge once the slide-in animation settles.
    await expect
      .poll(async () => {
        const box = await sheet.boundingBox();
        return box ? Math.round(box.y + box.height) : null;
      })
      .toBe(mobile.height);
    await expect(
      sheet.getByRole('button', { name: 'Stáhnout PNG' })
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  });

  test('dark theme renders the header', async ({ page }) => {
    await openEvent(page, { theme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(header(page).getByText('Probíhá')).toBeVisible();
  });
});
