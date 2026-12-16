import { expect, test, type Page } from '@playwright/test';
import { mockApi, type MockApiOptions } from './support/mock-api';

/**
 * Account slice (issue #705): About, sign-in/registration and password
 * flows, Moje akce, profile, notifications and the 404/403 pages, rendered
 * against the mocked API in Czech (the design language).
 *
 * Set ACCOUNT_SCREENSHOT_DIR to save screenshots for visual comparison.
 */

const desktop = { width: 1440, height: 900 };
const mobile = { width: 390, height: 844 };

const shot = async (page: Page, name: string) => {
  const dir = process.env.ACCOUNT_SCREENSHOT_DIR;
  if (dir)
    await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
};

const myEvents = [
  {
    id: 'e1',
    name: 'Mistrovství ČR ve sprintu',
    date: '2026-12-04T10:00:00Z',
    location: 'Brno, Lesná',
    organizer: 'SK Brno',
    published: true,
    relay: false,
    statusSummary: { primary: 'LIVE' },
  },
  {
    id: 'e2',
    name: 'Vánoční sprint Olomouc',
    date: '2026-12-19T10:00:00Z',
    location: 'Olomouc, centrum',
    organizer: 'OK Olomouc',
    published: true,
    relay: true,
    statusSummary: { primary: 'UPCOMING' },
  },
  {
    id: 'e3',
    name: 'Silvestrovský běh Hradec',
    date: '2026-12-31T10:00:00Z',
    location: 'Hradec Králové',
    organizer: 'SK Brno',
    published: false,
    relay: false,
    statusSummary: { primary: 'DRAFT' },
  },
];

const now = Date.now();
const notification = (
  id: string,
  kind: 'ENTRY_ORDER_RECEIVED' | 'ENTRY_PAYMENT_RECEIVED',
  minutesAgo: number,
  read: boolean
) => ({
  id,
  kind,
  eventId: 'e1',
  entryId: `entry-${id}`,
  competitorId: null,
  competitorName: null,
  status: null,
  raceTime: null,
  controlCode: null,
  splitTime: null,
  eventName: 'Zimní liga Brno – 3. kolo',
  itemCount: kind === 'ENTRY_ORDER_RECEIVED' ? 3 : null,
  amount: kind === 'ENTRY_PAYMENT_RECEIVED' ? '450' : null,
  currency: kind === 'ENTRY_PAYMENT_RECEIVED' ? 'CZK' : null,
  method: kind === 'ENTRY_PAYMENT_RECEIVED' ? 'QR' : null,
  createdAt: new Date(now - minutesAgo * 60_000).toISOString(),
  readAt: read ? new Date(now).toISOString() : null,
});

const notificationsPage = (after: unknown) => ({
  myNotifications: {
    notifications: after
      ? [notification('n9', 'ENTRY_PAYMENT_RECEIVED', 3000, true)]
      : [
          notification('n1', 'ENTRY_ORDER_RECEIVED', 2, false),
          notification('n2', 'ENTRY_PAYMENT_RECEIVED', 14, false),
          notification('n3', 'ENTRY_ORDER_RECEIVED', 120, true),
        ],
    unreadCount: after ? 0 : 2,
    endCursor: after ? 'c2' : 'c1',
    hasNextPage: !after,
  },
});

/**
 * `useApi` unwraps the `results` envelope; the shared mock answers
 * `/auth/sso/providers` without it, so this slice supplies the real shape.
 */
const ssoProviders = (providers: string[]) => ({
  '/auth/sso/providers': { body: { results: { data: { providers } } } },
});
const withSso: MockApiOptions = { rest: ssoProviders(['google', 'oris']) };

const signedIn: MockApiOptions = {
  signedIn: true,
  graphql: {
    MyNotifications: variables => notificationsPage(variables.after),
    MarkAllNotificationsRead: { markAllNotificationsRead: true },
    ProfileCards: {
      sports: [
        { id: 1, name: 'Orientační běh' },
        { id: 2, name: 'MTBO' },
      ],
      currentUserCards: [
        {
          id: 5,
          sportId: 1,
          cardNumber: '8123456',
          type: 'SPORTIDENT',
          isDefault: true,
          sport: { id: 1, name: 'Orientační běh' },
        },
      ],
    },
    CurrentUserVerification: {
      currentUser: { emailVerifiedAt: '2026-01-01T00:00:00Z' },
    },
    CurrentUserRegistrations: {
      currentUserRegistrations: { orisLinked: false, registrations: [] },
    },
    GetEventAuthUsers: { event: { authorId: 999 } },
  },
  rest: { '/my-events': { body: { results: { data: myEvents } } } },
};

test.describe('About page', () => {
  for (const viewport of [desktop, mobile]) {
    test(`renders translated sections at ${viewport.width}px`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await mockApi(page);
      await page.goto('/about');
      const main = page.getByRole('main');
      await expect(
        main.getByRole('heading', {
          level: 1,
          name: 'Živá data z orientačních akcí. Na jednom místě.',
        })
      ).toBeVisible();
      await expect(
        main.getByRole('heading', { name: 'Co OFeed umí' })
      ).toBeVisible();
      await expect(
        main.getByRole('heading', { name: 'Martin Křivda' })
      ).toBeVisible();
      await expect(
        main.getByRole('link', { name: 'github.com/lukaskett' })
      ).toHaveAttribute('href', 'https://github.com/lukaskett');
      await expect(main.getByText(/David Duran, Jiri Rydel/)).toBeVisible();
      await expect(main.getByRole('link', { name: 'Discord' })).toBeVisible();
      await expect(main.getByText('OrienteerFeed')).toHaveCount(0);
      await shot(page, `about-${viewport.width}`);
    });
  }
});

test.describe('Authentication pages', () => {
  test('sign-in shows SSO above the e-mail form (desktop)', async ({
    page,
  }) => {
    await page.setViewportSize(desktop);
    await mockApi(page, withSso);
    await page.goto('/auth/signin');
    const main = page.getByRole('main');
    await expect(main.getByText('Přihlášení', { exact: true })).toBeVisible();
    await expect(
      main.getByRole('heading', { level: 1, name: 'Vítej zpět' })
    ).toBeVisible();
    const google = main.getByRole('button', {
      name: 'Přihlásit se přes Google',
    });
    const oris = main.getByRole('button', { name: 'Přihlásit se přes ORIS' });
    await expect(google).toBeVisible();
    await expect(oris).toBeVisible();
    await expect(main.getByRole('separator')).toHaveText(/nebo e-mailem/i);
    const orisBox = await oris.boundingBox();
    const emailBox = await main
      .getByPlaceholder('novak@priklad.cz')
      .boundingBox();
    expect(orisBox!.y).toBeLessThan(emailBox!.y);
    await main.getByPlaceholder('novak@priklad.cz').fill('jan@priklad.cz');
    await expect(
      main.getByRole('link', { name: 'Zapomenuté heslo' })
    ).toBeVisible();
    await shot(page, 'signin-1440-light');
  });

  test('sign-in uses the white ORIS logo in dark mode', async ({ page }) => {
    await page.setViewportSize(desktop);
    await mockApi(page, { ...withSso, theme: 'dark' });
    await page.goto('/auth/signin');
    const oris = page.getByRole('button', { name: 'Přihlásit se přes ORIS' });
    await expect(oris).toBeVisible();
    const visibleLogo = oris.locator('img:visible');
    await expect(visibleLogo).toHaveCount(1);
    await expect(visibleLogo).toHaveAttribute(
      'src',
      /oris_icon_negative|%23ffffff/
    );
    await shot(page, 'signin-1440-dark');
  });

  test('sign-in hides SSO when no provider is enabled', async ({ page }) => {
    await mockApi(page, {
      rest: ssoProviders([]),
    });
    await page.goto('/auth/signin');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Vítej zpět' })
    ).toBeVisible();
    await expect(page.getByRole('separator')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Google/ })).toHaveCount(0);
  });

  test('mobile sign-in and registration', async ({ page }) => {
    await page.setViewportSize(mobile);
    await mockApi(page, withSso);
    await page.goto('/auth/signin');
    await expect(
      page.getByRole('button', { name: 'Přihlásit se přes Google' })
    ).toBeVisible();
    await shot(page, 'signin-390-light');

    await page.goto('/auth/signup');
    const main = page.getByRole('main');
    await expect(main.getByText('Registrace', { exact: true })).toBeVisible();
    await expect(
      main.getByRole('heading', { level: 1, name: 'Vytvořit účet' })
    ).toBeVisible();
    await expect(
      main.getByRole('button', { name: 'Pokračovat přes Google' })
    ).toBeVisible();
    await expect(
      main.getByRole('button', { name: 'Pokračovat přes ORIS' })
    ).toBeVisible();
    await expect(main.getByPlaceholder('Můj klub')).toBeVisible();
    await shot(page, 'signup-390-light');
  });

  test('forgot password, reset password and verification states', async ({
    page,
  }) => {
    await mockApi(page, {
      graphql: {
        RequestPasswordReset: { requestPasswordReset: { message: 'ok' } },
        VerifyEmail: { verifyEmail: { success: true } },
      },
    });
    await page.goto('/auth/forgot-password');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Obnovit heslo' })
    ).toBeVisible();
    await page.getByPlaceholder('novak@priklad.cz').fill('jan@priklad.cz');
    await page.getByRole('button', { name: 'Obnovit heslo' }).click();
    await expect(
      page.getByRole('heading', { name: 'Zkontroluj svůj e-mail' })
    ).toBeVisible();

    await page.goto('/auth/reset-password/token123');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Obnovit tvoje heslo' })
    ).toBeVisible();

    await page.goto('/auth/verify-email/token123');
    await expect(
      page.getByRole('heading', { level: 1, name: 'E-mail ověřen' })
    ).toBeVisible();
  });
});

test.describe('Moje akce', () => {
  test('desktop table with status badges', async ({ page }) => {
    await page.setViewportSize(desktop);
    await mockApi(page, signedIn);
    await page.goto('/my-events');
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader')).toHaveText([
      'Název',
      'Datum',
      'Lokalita',
      'Pořadatel',
      'Formát',
      'Stav',
      'Viditelnost',
      'Akce',
    ]);
    const live = table.getByRole('row', { name: /Mistrovství ČR/ });
    await expect(live.getByText('PROBÍHÁ')).toBeVisible();
    await expect(live.getByText('Veřejná')).toBeVisible();
    await expect(
      table.getByRole('row', { name: /Silvestrovský/ }).getByText('KONCEPT')
    ).toBeVisible();
    await expect(page.getByText('3 akce')).toBeVisible();
    await page.getByRole('searchbox').fill('olomouc');
    await expect(table.getByRole('row')).toHaveCount(2);
    await page.getByRole('searchbox').fill('');
    await shot(page, 'my-events-1440-light');
  });

  test('mobile list', async ({ page }) => {
    await page.setViewportSize(mobile);
    await mockApi(page, signedIn);
    await page.goto('/my-events');
    await expect(page.getByRole('table')).toBeHidden();
    const item = page
      .getByRole('listitem')
      .filter({ hasText: 'Vánoční sprint Olomouc' });
    await expect(item.getByText('NADCHÁZEJÍCÍ')).toBeVisible();
    await expect(item.getByText('Štafety')).toBeVisible();
    await expect(
      item.getByRole('button', { name: /Akce pro Vánoční sprint/ })
    ).toBeVisible();
    await shot(page, 'my-events-390-light');
  });
});

test.describe('Profile', () => {
  test('desktop side navigation and cards', async ({ page }) => {
    await page.setViewportSize(desktop);
    await mockApi(page, signedIn);
    await page.goto('/profile');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 1, name: /Jan Novák/ })
    ).toBeVisible();
    await expect(main.getByText('Ověřeno').first()).toBeVisible();
    const nav = main.getByRole('tablist', { name: 'Sekce profilu' });
    await expect(nav.getByRole('tab')).toHaveText([
      'Profil',
      'Sledování',
      'Integrace',
      'Zabezpečení',
    ]);
    await expect(main.getByRole('link', { name: 'Notifikace' })).toBeVisible();
    await expect(main.getByText('8123456')).toBeVisible();
    await expect(
      main.getByRole('button', { name: 'Přidat čip' })
    ).toBeVisible();
    await shot(page, 'profile-1440-light');
    await nav.getByRole('tab', { name: 'Zabezpečení' }).click();
    await expect(
      main.getByRole('button', { name: 'Smazat můj účet' })
    ).toBeVisible();
  });

  test('mobile tab chips', async ({ page }) => {
    await page.setViewportSize(mobile);
    await mockApi(page, signedIn);
    await page.goto('/profile');
    const nav = page.getByRole('tablist', { name: 'Sekce profilu' });
    await expect(nav.getByRole('tab', { name: 'Profil' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await nav.getByRole('tab', { name: 'Integrace' }).click();
    await expect(nav.getByRole('tab', { name: 'Integrace' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await nav.getByRole('tab', { name: 'Profil' }).click();
    await shot(page, 'profile-390-light');
  });
});

test.describe('Notifications', () => {
  test('mobile list with unread state, mark all read and pagination', async ({
    page,
  }) => {
    await page.setViewportSize(mobile);
    await mockApi(page, signedIn);
    await page.goto('/notifications');
    const main = page.getByRole('main');
    await expect(
      main.getByRole('heading', { level: 1, name: 'Notifikace' })
    ).toBeVisible();
    await expect(main.getByText('2 nepřečtené')).toBeVisible();
    await expect(main.getByRole('img', { name: 'Nepřečteno' })).toHaveCount(2);
    await expect(
      main.getByRole('button', { name: 'Označit vše jako přečtené' })
    ).toBeVisible();
    await shot(page, 'notifications-390-light');
    await main.getByRole('button', { name: 'Další', exact: true }).click();
    await expect(
      main.getByRole('button', { name: /Přijatá platba/ })
    ).toHaveCount(1);
    await expect(
      main.getByRole('button', { name: 'Předchozí', exact: true })
    ).toBeEnabled();
  });
});

test.describe('404 and 403 pages', () => {
  for (const viewport of [desktop, mobile]) {
    test(`404 at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await mockApi(page);
      await page.goto('/this-page-does-not-exist');
      await expect(
        page.getByRole('heading', {
          level: 1,
          name: 'Tahle kontrola na mapě není',
        })
      ).toBeVisible();
      await expect(page.getByTestId('control-flag')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Zpět' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Na úvod' })).toHaveAttribute(
        'href',
        '/'
      );
      await shot(page, `404-${viewport.width}-light`);
    });
  }

  test('403 event area (organizer pages, dark)', async ({ page }) => {
    await page.setViewportSize(mobile);
    await mockApi(page, { ...signedIn, theme: 'dark' });
    await page.goto('/events/e1/manage/settings');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Prostor akce' })
    ).toBeVisible();
    await expect(page.getByTestId('control-flag')).toBeVisible();
    await expect(page.getByTestId('out-of-bounds-stripes')).toHaveCount(0);
    await expect(page.getByText('403')).toBeVisible();
    await shot(page, '403-event-390-dark');
  });

  test('403 out of bounds (administration)', async ({ page }) => {
    await page.setViewportSize(mobile);
    await mockApi(page, signedIn);
    await page.goto('/admin');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Zakázaný prostor' })
    ).toBeVisible();
    await expect(page.getByTestId('out-of-bounds-stripes')).toBeVisible();
    await expect(page.getByTestId('control-flag')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Na úvod' })).toBeVisible();
    await shot(page, '403-admin-390-light');
  });
});
