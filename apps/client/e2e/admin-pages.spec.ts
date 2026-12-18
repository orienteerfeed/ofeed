import { expect, test, type Page } from '@playwright/test';
import { mockApi, type GraphqlHandler } from './support/mock-api';

type Rest = NonNullable<Parameters<typeof mockApi>[1]>['rest'];

/** Query-less REST calls retry three times with backoff before surfacing an error. */
const ERROR_TIMEOUT = 20_000;

const users = [
  {
    id: 1,
    email: 'novak@priklad.cz',
    firstname: 'Jan',
    lastname: 'Novák',
    role: 'ADMIN',
    organisation: 'SK Brno',
    active: true,
    emailVerifiedAt: '2026-01-10T12:00:00.000Z',
    createdAt: '2026-01-05T12:00:00.000Z',
  },
  {
    id: 2,
    email: 'eva.svobodova@priklad.cz',
    firstname: 'Eva',
    lastname: 'Svobodová',
    role: 'USER',
    organisation: 'OK Jihlava',
    active: true,
    emailVerifiedAt: '2026-02-10T12:00:00.000Z',
    createdAt: '2026-02-05T12:00:00.000Z',
  },
  {
    id: 3,
    email: 'petr.dvorak@priklad.cz',
    firstname: 'Petr',
    lastname: 'Dvořák',
    role: 'USER',
    organisation: null,
    active: false,
    emailVerifiedAt: null,
    createdAt: '2026-03-05T12:00:00.000Z',
  },
];

const events = [
  {
    id: 'evt-sprint',
    name: 'Mistrovství ČR ve sprintu',
    organizer: 'SK Žabovřesky',
    date: '2026-06-06T09:00:00.000Z',
    discipline: 'SPRINT',
    published: true,
    ranking: true,
    authorName: 'Eva Svobodová',
    createdAt: '2026-02-01T12:00:00.000Z',
  },
  {
    id: 'evt-night',
    name: 'Noční závod Brdy',
    organizer: 'OK Příbram',
    date: '2026-09-12T18:00:00.000Z',
    discipline: 'NIGHT',
    published: false,
    ranking: false,
    authorName: 'Petr Dvořák',
    createdAt: '2026-03-01T12:00:00.000Z',
  },
];

const systemMessages = [
  {
    id: 11,
    title: 'Plánovaná údržba',
    message: 'V neděli ve 2:00 proběhne krátká odstávka.',
    severity: 'WARNING',
    publishedAt: '2026-04-01T08:00:00.000Z',
    expiresAt: null,
    createdAt: '2026-04-01T07:00:00.000Z',
    updatedAt: '2026-04-01T07:30:00.000Z',
  },
  {
    id: 12,
    title: null,
    message: 'Koncept oznámení o nové funkci.',
    severity: 'INFO',
    publishedAt: null,
    expiresAt: null,
    createdAt: '2026-04-02T07:00:00.000Z',
    updatedAt: '2026-04-02T07:00:00.000Z',
  },
];

const registrations = [
  {
    id: 1,
    source: 'ORIS',
    registration: 'ZBM9001',
    firstname: 'Jana',
    lastname: 'Horáková',
    birthYear: 1991,
    license: 'A',
    gender: 'F',
    organisation: 'ZBM',
    card: 8000123,
    sport: 'OB',
    year: 2026,
    syncedAt: '2026-05-01T10:00:00.000Z',
  },
  {
    id: 2,
    source: 'ORIS',
    registration: 'SKB8502',
    firstname: 'Tomáš',
    lastname: 'Král',
    birthYear: null,
    license: null,
    gender: 'M',
    organisation: null,
    card: null,
    sport: 'OB',
    year: 2026,
    syncedAt: '2026-05-01T10:00:00.000Z',
  },
];

const clubs = [
  {
    id: 1,
    source: 'ORIS',
    externalId: '77',
    name: 'SK Žabovřesky Brno',
    abbr: 'ZBM',
    region: 'JM',
    syncedAt: '2026-05-01T10:00:00.000Z',
  },
];

const syncStatus = {
  registrations: [
    {
      source: 'ORIS',
      sport: 'OB',
      year: 2026,
      lastCheckedAt: '2026-05-01T10:00:00.000Z',
      lastSuccessfulSyncAt: '2026-05-01T10:00:00.000Z',
      lastStatus: 'SUCCESS',
      lastError: null,
      recordCount: 4321,
    },
  ],
  clubs: {
    source: 'ORIS',
    lastCheckedAt: '2026-05-02T10:00:00.000Z',
    lastSuccessfulSyncAt: null,
    lastStatus: 'ERROR',
    lastError: 'ORIS timeout while loading clubs',
    recordCount: null,
  },
};

const rankingOverview = {
  summary: {
    snapshotDatasetCount: 1,
    snapshotEntryCount: 250,
    eventDatasetCount: 1,
    eventResultCount: 90,
  },
  snapshotDatasets: [
    {
      rankingType: 'FOREST',
      rankingCategory: 'M',
      validForMonth: '2026-03-15T12:00:00.000Z',
      entriesCount: 250,
      updatedAt: '2026-04-01T10:00:00.000Z',
      leaderName: 'Vojtěch Král',
      leaderRegistration: 'ZBM8001',
    },
  ],
  eventResultDatasets: [
    {
      externalEventId: '9876',
      localEventId: 'evt-sprint',
      localEventName: 'Mistrovství ČR ve sprintu',
      eventDate: '2026-06-06T09:00:00.000Z',
      rankingType: 'SPRINT',
      rankingCategory: 'F',
      resultCount: 90,
      syncedAt: '2026-06-07T10:00:00.000Z',
    },
  ],
};

const rankingSnapshotDetail = {
  dataset: rankingOverview.snapshotDatasets[0],
  items: [
    {
      id: 1,
      rankingType: 'FOREST',
      rankingCategory: 'M',
      validForMonth: '2026-03-15T12:00:00.000Z',
      place: 1,
      firstName: 'Vojtěch',
      lastName: 'Král',
      registration: 'ZBM8001',
      points: 1000,
      rankIndex: 1,
      updatedAt: '2026-04-01T10:00:00.000Z',
    },
  ],
};

const radioDevices = [
  {
    id: 'dev-1',
    name: 'Platform radio',
    sourceType: 'yaroc',
    macAddress: 'DE:AD:BE:EF:12:34',
    intervalSeconds: 60,
    brokerProfile: 'default',
    meshtasticChannel: null,
    archived: false,
    eventId: 'evt-sprint',
    eventName: 'Mistrovství ČR ve sprintu',
    eventDate: '2026-06-06T09:00:00.000Z',
    lastSeenAt: null,
    collectionState: 'stopped',
    collectionError: null,
  },
  {
    id: 'dev-2',
    name: 'Spare radio',
    sourceType: 'meshtastic',
    macAddress: 'AA:BB:CC:DD:EE:FF',
    intervalSeconds: 60,
    brokerProfile: 'default',
    meshtasticChannel: 'LongFast',
    archived: false,
    eventId: null,
    eventName: null,
    eventDate: null,
    lastSeenAt: null,
    collectionState: 'stopped',
    collectionError: null,
  },
];

const radioGraphql: Record<string, GraphqlHandler> = {
  AdminSystemRadios: {
    adminSystemRadios: {
      devices: radioDevices,
      brokerProfiles: ['default'],
      available: true,
    },
  },
  AdminSystemRadioEvents: { adminSystemRadioEvents: [] },
};

/** Signed-in session with English UI; everything else comes from `rest`. */
async function signIn(
  page: Page,
  rest: Rest = {},
  options: { role?: string; graphql?: Record<string, GraphqlHandler> } = {}
) {
  await mockApi(page, {
    signedIn: true,
    user: { role: options.role ?? 'ADMIN' },
    language: 'en',
    ...(options.graphql ? { graphql: options.graphql } : {}),
    rest,
  });
}

const list = <T>(items: T[]) => ({
  body: { results: { total: items.length, items } },
});

test.describe('admin access control', () => {
  test('non-admin users see the forbidden page instead of the admin screen', async ({
    page,
  }) => {
    await signIn(page, { '/admin/users': list(users) }, { role: 'USER' });
    await page.goto('/admin/users');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Out-of-bounds area' })
    ).toBeVisible();
    await expect(page.getByText('403', { exact: true }).first()).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Users' })
    ).toHaveCount(0);
    await expect(page.getByText('eva.svobodova@priklad.cz')).toHaveCount(0);
  });
});

test.describe('admin users', () => {
  test('lists users, filters by name and confirms a deactivation', async ({
    page,
  }) => {
    await signIn(page, {
      '/admin/users': list(users),
      '/admin/users/2': {
        body: {
          results: { user: { ...users[1], active: false } },
        },
      },
    });
    await page.goto('/admin/users');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Users' })
    ).toBeVisible();
    await expect(
      page.getByText('Latest 3 registered users', { exact: false })
    ).toBeVisible();
    const rows = page.getByRole('row');
    await expect(
      rows.filter({ hasText: 'eva.svobodova@priklad.cz' })
    ).toHaveCount(1);
    await expect(
      rows.filter({ hasText: 'petr.dvorak@priklad.cz' })
    ).toContainText('Inactive');
    await expect(rows.filter({ hasText: 'novak@priklad.cz' })).toContainText(
      'ADMIN'
    );

    await page.getByPlaceholder('Filter name').fill('eva');
    await expect(
      rows.filter({ hasText: 'petr.dvorak@priklad.cz' })
    ).toHaveCount(0);
    await expect(
      rows.filter({ hasText: 'eva.svobodova@priklad.cz' })
    ).toHaveCount(1);

    await rows
      .filter({ hasText: 'eva.svobodova@priklad.cz' })
      .getByRole('button', { name: 'Actions' })
      .click();
    await page.getByRole('menuitem', { name: 'Deactivate' }).click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog.getByText('Deactivate user account')).toBeVisible();
    await expect(
      dialog.getByText('This action blocks sign-in access for Eva Svobodová.')
    ).toBeVisible();
    const patch = page.waitForRequest(
      request =>
        request.method() === 'PATCH' &&
        request.url().endsWith('/rest/v1/admin/users/2')
    );
    await dialog.getByRole('button', { name: 'Deactivate' }).click();
    expect((await patch).postDataJSON()).toEqual({ active: false });
    await expect(page.getByText('Account deactivated')).toBeVisible();
  });

  test('opens the events authored by a user', async ({ page }) => {
    await signIn(page, {
      '/admin/users': list(users),
      '/admin/events': list([events[0]!]),
    });
    await page.goto('/admin/users');
    await page.getByRole('button', { name: 'Eva Svobodová' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Events by Eva Svobodová')).toBeVisible();
    await expect(
      dialog.getByRole('link', { name: 'Mistrovství ČR ve sprintu' })
    ).toBeVisible();
  });

  test('shows the empty state when there are no users', async ({ page }) => {
    await signIn(page, { '/admin/users': list([]) });
    await page.goto('/admin/users');
    await expect(page.getByText('No records available.')).toBeVisible();
  });

  test('shows an error when the users request fails', async ({ page }) => {
    await signIn(page, {
      '/admin/users': { status: 500, body: { message: 'Boom' } },
    });
    await page.goto('/admin/users');
    await expect(page.getByRole('alert')).toContainText(
      'Failed to load data.',
      {
        timeout: ERROR_TIMEOUT,
      }
    );
  });
});

test.describe('admin events', () => {
  test('lists events with state badges and filters by organizer', async ({
    page,
  }) => {
    await signIn(page, { '/admin/events': list(events) });
    await page.goto('/admin/events');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Events' })
    ).toBeVisible();
    await expect(
      page.getByText('Latest 2 events', { exact: false })
    ).toBeVisible();
    const rows = page.getByRole('row');
    const sprint = rows.filter({ hasText: 'Mistrovství ČR ve sprintu' });
    const night = rows.filter({ hasText: 'Noční závod Brdy' });
    await expect(sprint).toContainText('SK Žabovřesky');
    await expect(sprint).toContainText('Sprint');
    await expect(sprint.getByText('Yes', { exact: true })).toHaveCount(2);
    await expect(night).toContainText('Night');
    await expect(night.getByText('No', { exact: true })).toHaveCount(2);
    await expect(
      sprint.getByRole('link', { name: 'Mistrovství ČR ve sprintu' })
    ).toHaveAttribute('href', /evt-sprint/);

    await page.getByPlaceholder('Filter organizer').fill('příbram');
    await expect(sprint).toHaveCount(0);
    await expect(night).toHaveCount(1);
  });

  test('shows the empty state when there are no events', async ({ page }) => {
    await signIn(page, { '/admin/events': list([]) });
    await page.goto('/admin/events');
    await expect(page.getByText('No records available.')).toBeVisible();
  });
});

test.describe('admin registrations', () => {
  async function signInRegistrations(page: Page) {
    await signIn(page, {
      '/admin/registrations/sync-status': { body: { results: syncStatus } },
      '/admin/registrations': list(registrations),
      '/admin/registrations/clubs': list(clubs),
      '/admin/registrations/oris-sync': {
        body: {
          results: {
            scope: 'ALL',
            sport: 'OB',
            year: 2026,
            registrationsSynced: 12,
            clubsSynced: 3,
            startedAt: '2026-05-03T10:00:00.000Z',
            finishedAt: '2026-05-03T10:01:00.000Z',
          },
        },
      },
    });
  }

  test('shows sync status cards, registrations and the clubs tab', async ({
    page,
  }) => {
    await signInRegistrations(page);
    await page.goto('/admin/registrations');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Registrations and clubs' })
    ).toBeVisible();
    await expect(page.getByText('4321 records')).toBeVisible();
    await expect(page.getByText('Last sync failed')).toBeVisible();
    await expect(
      page.getByText('ORIS timeout while loading clubs')
    ).toBeVisible();
    await expect(page.getByText('Never synchronized')).toBeVisible();

    const rows = page.getByRole('row');
    const jana = rows.filter({ hasText: 'ZBM9001' });
    await expect(jana).toContainText('Jana Horáková');
    await expect(jana).toContainText('1991');
    await expect(rows.filter({ hasText: 'SKB8502' })).toContainText('—');

    await page.getByRole('tab', { name: 'Clubs' }).click();
    const club = page
      .getByRole('row')
      .filter({ hasText: 'SK Žabovřesky Brno' });
    await expect(club).toContainText('ZBM');
  });

  test('sends the debounced search term to the API', async ({ page }) => {
    await signInRegistrations(page);
    // Registered after mockApi, so it takes precedence for the list endpoint.
    await page.route(/\/rest\/v1\/admin\/registrations\?/, async route => {
      const q = new URL(route.request().url()).searchParams.get('q');
      const items = registrations.filter(item => !q || item.lastname === q);
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ results: { total: items.length, items } }),
      });
    });
    await page.goto('/admin/registrations');
    await expect(
      page.getByRole('row').filter({ hasText: 'ZBM9001' })
    ).toHaveCount(1);
    await page
      .getByPlaceholder('Search by registration, first or last name…')
      .fill('Král');
    await expect(
      page.getByRole('row').filter({ hasText: 'ZBM9001' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('row').filter({ hasText: 'SKB8502' })
    ).toHaveCount(1);
  });

  test('force sync dialog posts the scope and reports the result', async ({
    page,
  }) => {
    await signInRegistrations(page);
    await page.goto('/admin/registrations');
    await page.getByRole('button', { name: 'Force sync' }).click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByText('Force registration ORIS synchronization')
    ).toBeVisible();
    const post = page.waitForRequest(
      request =>
        request.method() === 'POST' &&
        request.url().endsWith('/rest/v1/admin/registrations/oris-sync')
    );
    await dialog.getByRole('button', { name: 'Force sync' }).click();
    expect((await post).postDataJSON()).toEqual({ scope: 'ALL', sport: 'OB' });
    await expect(page.getByText('Synchronization finished')).toBeVisible();
    await expect(
      page.getByText('Synced 12 registrations and 3 clubs.')
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test('shows the empty state when no registrations are cached', async ({
    page,
  }) => {
    await signIn(page, {
      '/admin/registrations/sync-status': {
        body: { results: { registrations: [], clubs: null } },
      },
      '/admin/registrations': list([]),
      '/admin/registrations/clubs': list([]),
    });
    await page.goto('/admin/registrations');
    await expect(page.getByText('No records available.').first()).toBeVisible();
  });
});

test.describe('admin system messages', () => {
  test('lists messages with status and toggles publication', async ({
    page,
  }) => {
    await signIn(page, {
      '/admin/system-messages': list(systemMessages),
      '/admin/system-messages/12': {
        body: {
          results: {
            systemMessage: {
              ...systemMessages[1],
              publishedAt: '2026-04-03T08:00:00.000Z',
            },
          },
        },
      },
    });
    await page.goto('/admin/system-messages');
    await expect(
      page.getByRole('heading', { level: 1, name: 'System messages' })
    ).toBeVisible();
    const rows = page.getByRole('row');
    const maintenance = rows.filter({ hasText: 'Plánovaná údržba' });
    const draft = rows.filter({ hasText: 'Koncept oznámení o nové funkci.' });
    await expect(maintenance).toContainText('Warning');
    await expect(maintenance).toContainText('Published');
    await expect(
      maintenance.getByRole('button', { name: 'Unpublish' })
    ).toBeVisible();
    await expect(draft).toContainText('Untitled message');
    await expect(draft).toContainText('Draft');

    const patch = page.waitForRequest(
      request =>
        request.method() === 'PATCH' &&
        request.url().endsWith('/rest/v1/admin/system-messages/12')
    );
    await draft.getByRole('button', { name: 'Publish' }).click();
    expect((await patch).postDataJSON()).toMatchObject({ published: true });
    await expect(page.getByText('System message published')).toBeVisible();
  });

  test('create dialog validates the message body and posts a new message', async ({
    page,
  }) => {
    await signIn(page, {
      '/admin/system-messages': list([]),
    });
    await page.goto('/admin/system-messages');
    await expect(page.getByText('No records available.')).toBeVisible();
    await page.getByRole('button', { name: 'Add message' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Add system message')).toBeVisible();

    await dialog.getByRole('button', { name: 'Create message' }).click();
    await expect(page.getByText('Message is incomplete')).toBeVisible();
    await expect(
      page.getByText('Enter the message body before saving.')
    ).toBeVisible();
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('Title').fill('Nová funkce');
    await dialog.getByLabel('Message').fill('Přibyl přehled zařízení.');
    const post = page.waitForRequest(
      request =>
        request.method() === 'POST' &&
        request.url().endsWith('/rest/v1/admin/system-messages')
    );
    await dialog.getByRole('button', { name: 'Create message' }).click();
    expect((await post).postDataJSON()).toMatchObject({
      title: 'Nová funkce',
      message: 'Přibyl přehled zařízení.',
    });
  });

  test('delete asks for confirmation and can be cancelled', async ({
    page,
  }) => {
    await signIn(page, { '/admin/system-messages': list(systemMessages) });
    await page.goto('/admin/system-messages');
    await page
      .getByRole('row')
      .filter({ hasText: 'Plánovaná údržba' })
      .getByRole('button', { name: 'Delete' })
      .click();
    const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(dialog.getByText('Delete system message')).toBeVisible();
    await expect(
      dialog.getByText('This action permanently deletes Plánovaná údržba.', {
        exact: false,
      })
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByText('Plánovaná údržba')).toBeVisible();
  });
});

test.describe('admin system devices', () => {
  test('lists radios, filters by search and status, and opens the editor', async ({
    page,
  }) => {
    await signIn(page, {}, { graphql: radioGraphql });
    await page.goto('/admin/devices');
    await expect(
      page.getByRole('heading', { level: 1, name: 'System devices' })
    ).toBeVisible();
    await expect(
      page.getByText('Platform radio', { exact: true })
    ).toBeVisible();
    await expect(page.getByText('Spare radio', { exact: true })).toBeVisible();
    await expect(page.getByText('YAROC · DE:AD:BE:EF:12:34')).toBeVisible();
    await expect(
      page.getByText('Meshtastic · AA:BB:CC:DD:EE:FF')
    ).toBeVisible();

    await page.getByLabel('Find device or event').fill('spare');
    await expect(page.getByText('Platform radio', { exact: true })).toHaveCount(
      0
    );
    await expect(page.getByText('Spare radio', { exact: true })).toBeVisible();

    await page.getByLabel('Find device or event').fill('nonexistent');
    await expect(page.getByText('No matching system devices.')).toBeVisible();
    await page.getByLabel('Find device or event').fill('');

    await page.getByRole('button', { name: 'Edit device' }).first().click();
    const dialog = page.getByRole('dialog');
    await expect(
      dialog.getByRole('heading', { name: 'Edit device' })
    ).toBeVisible();
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue(
      'Platform radio'
    );
  });

  test('shows the empty state for an empty inventory', async ({ page }) => {
    await signIn(
      page,
      {},
      {
        graphql: {
          ...radioGraphql,
          AdminSystemRadios: {
            adminSystemRadios: {
              devices: [],
              brokerProfiles: ['default'],
              available: true,
            },
          },
        },
      }
    );
    await page.goto('/admin/devices');
    await expect(page.getByText('No matching system devices.')).toBeVisible();
  });
});

test.describe('admin Czech ranking', () => {
  test('shows summary cards, snapshot rows and the snapshot detail dialog', async ({
    page,
  }) => {
    await signIn(page, {
      '/admin/ranking/czech': { body: { results: rankingOverview } },
      '/admin/ranking/czech/snapshots': {
        body: { results: rankingSnapshotDetail },
      },
    });
    await page.goto('/admin/ranking/czech');
    await expect(
      page.getByRole('heading', {
        level: 1,
        name: 'Czech ranking backing data',
      })
    ).toBeVisible();
    await expect(page.getByText('Snapshot datasets').first()).toBeVisible();
    await expect(page.getByText('Synced event rows')).toBeVisible();

    const row = page.getByRole('row').filter({ hasText: 'Vojtěch Král' });
    await expect(row).toContainText('FOREST');
    await expect(row).toContainText('250');

    await row.getByRole('button', { name: 'View data' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Snapshot detail')).toBeVisible();
    await expect(dialog.getByRole('cell', { name: 'ZBM8001' })).toBeVisible();
    await expect(dialog.getByRole('cell', { name: '1000' })).toBeVisible();
  });

  test('event results tab links to the local event', async ({ page }) => {
    await signIn(page, {
      '/admin/ranking/czech': { body: { results: rankingOverview } },
    });
    await page.goto('/admin/ranking/czech');
    await page.getByRole('tab', { name: 'Synced event results' }).click();
    const row = page
      .getByRole('row')
      .filter({ hasText: 'Mistrovství ČR ve sprintu' });
    await expect(row).toContainText('ORIS ID: 9876');
    await expect(row).toContainText('SPRINT');
    await expect(row.getByRole('link', { name: 'Open event' })).toHaveAttribute(
      'href',
      /evt-sprint/
    );
  });

  test('shows an error alert when the overview cannot be loaded', async ({
    page,
  }) => {
    await signIn(page, {
      '/admin/ranking/czech': { status: 500, body: { message: 'Boom' } },
    });
    await page.goto('/admin/ranking/czech');
    await expect(
      page.getByText('Czech ranking data could not be loaded')
    ).toBeVisible({ timeout: ERROR_TIMEOUT });
  });
});
