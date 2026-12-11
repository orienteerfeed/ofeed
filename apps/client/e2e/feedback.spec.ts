import { expect, test, type Page } from '@playwright/test';
import { roadmapFixture, stubTurnstile } from './support/feedback-fixtures';
import { mockApi, type MockApiOptions } from './support/mock-api';

const DESKTOP = { width: 1440, height: 900 };
const MOBILE = { width: 390, height: 844 };

async function openReport(
  page: Page,
  options: MockApiOptions = {},
  turnstile: 'ok' | 'blocked' | 'unconfigured' = 'ok'
) {
  await stubTurnstile(page, turnstile);
  await mockApi(page, options);
  await page.goto('/report');
}

async function fillValidReport(page: Page) {
  await page.getByLabel('Stručný název').fill('Výsledky se neaktualizují');
  await page
    .getByLabel('Co se stalo a jak to zopakovat')
    .fill('Po přepnutí kategorie zůstala tabulka stejná.');
  await page.getByLabel('E-mail pro odpověď').fill('jan@priklad.cz');
  await page.getByRole('checkbox', { name: /Souhlasím s odesláním/ }).click();
}

const LOG_FILE = {
  name: 'console.log',
  mimeType: 'text/plain',
  buffer: Buffer.from('TypeError: x is undefined\n'),
};

test.describe('Roadmap', () => {
  test('desktop shows three columns with progress and GitHub links', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await mockApi(page);
    await page.goto('/roadmap');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Co právě chystáme' })
    ).toBeVisible();
    const now = page.getByTestId('roadmap-column-now');
    const next = page.getByTestId('roadmap-column-next');
    const done = page.getByTestId('roadmap-column-done');
    await expect(
      now.getByRole('heading', { name: /Právě vyvíjíme/ })
    ).toBeVisible();
    await expect(now.getByTestId('roadmap-card')).toHaveCount(2);
    await expect(next.getByTestId('roadmap-card')).toHaveCount(2);
    await expect(done.getByTestId('roadmap-card')).toHaveCount(1);
    await expect(
      now.getByRole('progressbar', { name: /Rebranding OFeed/ })
    ).toHaveAttribute('aria-valuenow', '68');
    await expect(now.getByText('17 / 25 úkolů')).toBeVisible();
    await expect(done.getByText(/^Vydáno/)).toBeVisible();
    await expect(
      now.getByRole('link', { name: 'Zobrazit na GitHubu' }).first()
    ).toHaveAttribute(
      'href',
      /github\.com\/orienteerfeed\/ofeed\/milestone\/4/
    );
    await expect(page.getByTestId('roadmap-fetched')).toContainText(
      'Načteno z GitHubu'
    );
    await expect(page.getByTestId('roadmap-stale')).toHaveCount(0);
  });

  test('mobile uses a tab per column without horizontal scrolling', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE);
    await mockApi(page);
    await page.goto('/roadmap');

    const tabs = page.getByRole('tab');
    await expect(tabs).toHaveCount(3);
    await expect(page.getByTestId('roadmap-card')).toHaveCount(2);
    await tabs.filter({ hasText: 'Hotovo' }).click();
    await expect(page.getByTestId('roadmap-card')).toHaveCount(1);
    await expect(page.getByText('Rádiové kontroly')).toBeVisible();
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('shows a stale notice with a link to the GitHub milestones', async ({
    page,
  }) => {
    await mockApi(page, {
      rest: {
        '/roadmap': {
          body: { results: { data: roadmapFixture({ stale: true }) } },
        },
      },
    });
    await page.goto('/roadmap');
    const stale = page.getByTestId('roadmap-stale');
    await expect(stale).toContainText('poslední známý stav');
    await expect(
      stale.getByRole('link', { name: 'Otevřít milníky na GitHubu' })
    ).toHaveAttribute('href', /\/milestones$/);
  });

  test('shows an empty state in every column', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await mockApi(page, {
      rest: {
        '/roadmap': {
          body: { results: { data: roadmapFixture({ empty: true }) } },
        },
      },
    });
    await page.goto('/roadmap');
    for (const column of ['now', 'next', 'done']) {
      await expect(page.getByTestId(`roadmap-empty-${column}`)).toBeVisible();
    }
  });

  test('shows an error with retry and a GitHub link when the API fails', async ({
    page,
  }) => {
    await mockApi(page, {
      rest: { '/roadmap': { status: 500, body: { message: 'boom' } } },
    });
    await page.goto('/roadmap');
    const error = page.getByTestId('roadmap-error');
    await expect(error).toBeVisible({ timeout: 15_000 });
    await expect(
      error.getByRole('button', { name: 'Zkusit znovu' })
    ).toBeVisible();
    await expect(
      error.getByRole('link', { name: 'Otevřít milníky na GitHubu' })
    ).toBeVisible();
  });

  test('dark theme renders the roadmap with dark tokens', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await mockApi(page, { theme: 'dark' });
    await page.goto('/roadmap');
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByTestId('roadmap-card').first()).toBeVisible();
    const bg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bg).not.toBe('rgb(255, 255, 255)');
  });
});

test.describe('Report form', () => {
  test('sends a multipart report with an attachment and shows the sent state', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page);
    await expect(page.getByText('Ověřeno')).toBeVisible();

    await fillValidReport(page);
    await page.getByTestId('attachment-input').setInputFiles(LOG_FILE);
    await expect(page.getByTestId('attachment-item')).toContainText(
      'console.log'
    );
    await page
      .getByRole('checkbox', { name: /Přiložit technické údaje/ })
      .click();

    const request = page.waitForRequest(
      r => r.url().endsWith('/rest/v1/feedback') && r.method() === 'POST'
    );
    await page.getByRole('button', { name: 'Odeslat hlášení' }).click();
    const body = (await request).postData() ?? '';

    expect(body).toContain('name="type"');
    expect(body).toContain('Výsledky se neaktualizují');
    expect(body).toContain('name="cf-turnstile-response"');
    expect(body).toContain('e2e-turnstile-token');
    expect(body).toMatch(/name="files"; filename="console\.log"/);
    expect(body).toContain('name="technicalData"');
    expect(body).toContain('"route":"/report"');
    expect(body).not.toContain('"userId"');

    await expect(
      page.getByRole('heading', { name: 'Hlášení odesláno' })
    ).toBeVisible();
    await expect(page.getByTestId('feedback-sent')).toContainText(
      'jan@priklad.cz'
    );
  });

  test('shows validation errors and a per-file error, and sends nothing', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    let posted = false;
    page.on('request', r => {
      if (r.url().endsWith('/rest/v1/feedback') && r.method() === 'POST') {
        posted = true;
      }
    });
    await openReport(page);
    await expect(page.getByText('Ověřeno')).toBeVisible();

    await page.getByTestId('attachment-input').setInputFiles({
      name: 'logo.svg',
      mimeType: 'image/svg+xml',
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    });
    await expect(page.getByTestId('attachment-item')).toContainText(
      'Tento typ souboru není povolen'
    );

    await page.getByLabel('Stručný název').fill('ab');
    await page.getByRole('button', { name: 'Odeslat hlášení' }).click();

    await expect(page.getByText('Zadejte alespoň 3 znaků.')).toBeVisible();
    await expect(page.getByText('Toto pole je povinné.').first()).toBeVisible();
    await expect(
      page.getByText('Bez souhlasu hlášení odeslat nelze.')
    ).toBeVisible();
    await expect(
      page.getByText('Před odesláním odeberte soubory označené výše.')
    ).toBeVisible();
    expect(posted).toBe(false);

    await page.getByRole('button', { name: 'Odebrat logo.svg' }).click();
    await expect(page.getByTestId('attachment-item')).toHaveCount(0);
  });

  test('shows the rate limit message and keeps the form content', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page, {
      rest: {
        '/feedback': { status: 429, body: { message: 'Too many requests' } },
      },
    });
    await fillValidReport(page);
    await page.getByRole('button', { name: 'Odeslat hlášení' }).click();
    await expect(page.getByTestId('feedback-error')).toContainText(
      'příliš mnoho hlášení'
    );
    await expect(page.getByLabel('Stručný název')).toHaveValue(
      'Výsledky se neaktualizují'
    );
  });

  test('shows the delivery failure message, keeps content and offers retry', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page, {
      rest: {
        '/feedback': { status: 502, body: { message: 'Bad gateway' } },
      },
    });
    await fillValidReport(page);
    await page.getByRole('button', { name: 'Odeslat hlášení' }).click();
    const error = page.getByTestId('feedback-error');
    await expect(error).toContainText('nepodařilo doručit');
    await expect(error).toHaveAttribute('data-error-kind', 'unavailable');
    await expect(
      error.getByRole('button', { name: 'Zkusit znovu' })
    ).toBeVisible();
    await expect(page.getByLabel('Co se stalo a jak to zopakovat')).toHaveValue(
      'Po přepnutí kategorie zůstala tabulka stejná.'
    );
  });

  test('explains an unavailable spam check and disables sending', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page, {}, 'blocked');
    const fallback = page.getByTestId('turnstile-fallback');
    await expect(fallback).toContainText('Ověření proti spamu se nenačetlo', {
      timeout: 15_000,
    });
    await expect(
      page.getByRole('button', { name: 'Odeslat hlášení' })
    ).toBeDisabled();
  });

  test('switching the tab changes the form copy', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page);
    await page.getByRole('tab', { name: 'Kontakt' }).click();
    await expect(page.getByLabel('Vaše zpráva')).toBeVisible();
    await page.getByRole('tab', { name: 'Návrh funkce' }).click();
    await expect(page.getByLabel('Co by měl OFeed umět a proč')).toBeVisible();
  });

  test('prefills the e-mail for a signed-in user', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page, { signedIn: true });
    await expect(page.getByLabel('E-mail pro odpověď')).toHaveValue(
      'novak@priklad.cz'
    );
  });

  test('desktop footer opens the dialog with the current route', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await stubTurnstile(page);
    await mockApi(page);
    await page.goto('/roadmap');
    await page
      .locator('footer')
      .getByRole('link', { name: 'Nahlásit chybu' })
      .click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/roadmap$/);
    await expect(dialog.getByText('Adresa stránky /roadmap')).toBeVisible();
  });

  test('mobile opens a bottom sheet from the footer', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await stubTurnstile(page);
    await mockApi(page);
    await page.goto('/roadmap');
    await page
      .locator('footer')
      .getByRole('link', { name: 'Nahlásit chybu' })
      .click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toBeVisible();
    await expect(
      sheet.getByRole('button', { name: 'Odeslat hlášení' })
    ).toBeVisible();
  });

  test('404 page links to the report form', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await stubTurnstile(page);
    await mockApi(page);
    await page.goto('/this-page-does-not-exist');
    await page.getByRole('link', { name: 'Nahlásit problém' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  });

  test('dark theme renders the form', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await openReport(page, { theme: 'dark' });
    await expect(page.locator('html')).toHaveClass(/dark/);
    await expect(page.getByLabel('Stručný název')).toBeVisible();
    const bg = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor
    );
    expect(bg).not.toBe('rgb(255, 255, 255)');
  });

  test('mobile page without screen capture offers the image picker', async ({
    page,
  }) => {
    await page.setViewportSize(MOBILE);
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', {
        value: undefined,
        configurable: true,
      });
    });
    await openReport(page);
    await expect(
      page.getByRole('button', { name: 'Vybrat nebo vyfotit obrázek' })
    ).toBeVisible();
  });

  test('screenshot cover is burned into the exported pixels', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    await page.addInitScript(() => {
      navigator.mediaDevices.getDisplayMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 640;
        canvas.height = 360;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, 640, 360);
        }
        return canvas.captureStream(5);
      };
    });
    await openReport(page);
    await page
      .getByRole('button', { name: 'Pořídit snímek obrazovky' })
      .click();
    const canvas = page.getByTestId('screenshot-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    if (!box) throw new Error('screenshot canvas has no box');
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, {
      steps: 4,
    });
    await page.mouse.up();
    const pixel = await canvas.evaluate((node: HTMLCanvasElement) => {
      const ctx = node.getContext('2d');
      const x = Math.round(node.width * 0.4);
      const y = Math.round(node.height * 0.4);
      return Array.from(ctx?.getImageData(x, y, 1, 1).data ?? []);
    });
    expect(pixel).toEqual([0, 0, 0, 255]);
  });
});
