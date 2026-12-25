import { expect, test, type Page } from '@playwright/test';

import {
  EVENT_PERMISSIONS,
  managementGraphql,
} from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

const url = `/events/${EVENT_ID}/manage/office`;

const entryClass = (
  id: number,
  name: string,
  overrides: Record<string, unknown> = {}
) => ({
  id,
  name,
  sex: 'B',
  birthYearFrom: null,
  birthYearTo: null,
  maxNumberOfCompetitors: 50,
  competitorCount: 48,
  startMode: 'StartList',
  fee: { amount: 150, net: 150, vat: 0 },
  availableCount: 2,
  isFull: false,
  slots: [
    { id: 1, startTime: '2026-12-04T09:20:00.000Z', bibNumber: 151 },
    { id: 2, startTime: '2026-12-04T09:22:00.000Z', bibNumber: 152 },
  ],
  ...overrides,
});

const competitor = (id: number, overrides: Record<string, unknown>) => ({
  id,
  firstname: 'Jana',
  lastname: 'Dvořáková',
  registration: 'BRN9551',
  organisation: 'SK Brno Žabovřesky',
  classId: 1,
  className: 'D21',
  card: 8_123_456,
  bibNumber: 104,
  startTime: '2026-12-04T09:06:00.000Z',
  status: 'Inactive',
  ...overrides,
});

const order = (
  id: string,
  reference: string,
  overrides: Record<string, unknown> = {},
  item: Record<string, unknown> = {}
) => ({
  __typename: 'OfficeOrder',
  id,
  paymentReference: reference,
  status: 'PROCESSED',
  contactFirstname: 'Jana',
  contactLastname: 'Dvořáková',
  currency: 'CZK',
  totalMinor: 30_000,
  receivedMinor: 0,
  outstandingMinor: 30_000,
  refundedMinor: 0,
  legacyPaid: false,
  createdAt: '2026-11-20T09:00:00.000Z',
  items: [
    {
      id: Number(reference.slice(-3)),
      competitorId: null,
      actionKey: 'NEW_ENTRY',
      firstname: 'Jana',
      lastname: 'Dvořáková',
      registration: 'BRN9551',
      organisation: 'SK Brno Žabovřesky',
      className: 'D21',
      card: 8_123_456,
      cardRental: false,
      startTime: '2026-12-04T09:06:00.000Z',
      ...item,
    },
  ],
  ...overrides,
});

const qrPayment = (amount: number, reference: string) => ({
  payload: `SPD*1.0*ACC:CZ6508000000192000145399*AM:${amount}.00*CC:CZK*X-VS:${reference}`,
  bankAccountIban: 'CZ6508000000192000145399',
  bankAccountName: 'SK Brno Žabovřesky',
  amount,
  currency: 'CZK',
  paymentReference: reference,
});

const results = (data: unknown) => ({ body: { results: { data } } });

const rest = (closesAt: string) => ({
  [`/events/${EVENT_ID}/entry-availability`]: results({
    registrationFeeDiscounts: [],
    entriesOpenAt: '2026-01-01T00:00:00.000Z',
    entriesCloseAt: closesAt,
    currency: { code: 'CZK', name: 'Koruna' },
    vatPayer: false,
    vatRate: null,
    defaultStartMode: 'StartList',
    entryActions: [
      { key: 'CARD_RENTAL', enabled: true, price: 30 },
      { key: 'CLASS_CHANGE', enabled: true, price: 50 },
      { key: 'START_TIME_CHANGE', enabled: true, price: 0 },
    ],
    addOns: [],
    classes: [
      entryClass(1, 'D21'),
      entryClass(2, 'H21', { isFull: true, availableCount: 0, slots: [] }),
      entryClass(3, 'H35'),
      entryClass(4, 'D10', { slots: [], startTimeRequired: false }),
    ],
  }),
  [`/events/${EVENT_ID}/entry-payment-methods`]: results([
    { type: 'CASH', displayName: null },
    { type: 'QR_PAYMENT', displayName: null },
  ]),
  [`/operations/events/${EVENT_ID}/cashdesk-sessions`]: results([]),
  [`/operations/events/${EVENT_ID}/office/search`]: results({
    competitors: [],
    entries: [],
  }),
});

const STAFF = [
  'cashdesk.close',
  'competitors.cards.assign',
  'competitors.update',
  'entries.create',
  'entries.update',
  'payments.collect',
];
const DIRECTOR = [...STAFF, 'cashdesk.optional', 'payments.refund'];

async function openOffice(
  page: Page,
  permissions: string[],
  closesAt = '2099-12-01T00:00:00.000Z'
) {
  const created: Record<string, unknown>[] = [];
  await mockApi(page, {
    signedIn: true,
    rest: rest(closesAt),
    graphql: {
      ...managementGraphql,
      MyEventAccess: {
        myEventAccess: {
          eventId: EVENT_ID,
          organizationId: 'org-1',
          roles: ['EVENT_OFFICE'],
          permissions: [...EVENT_PERMISSIONS, ...permissions],
        },
      },
      EventCashdeskSettings: {
        eventCashdeskSettings: {
          eventId: EVENT_ID,
          currency: 'CZK',
          refundLimitMinor: 20_000,
        },
      },
      OfficeEventCurrency: { event: { id: EVENT_ID, currency: 'CZK' } },
      OfficeCompetitors: {
        officeCompetitors: [
          competitor(11, {}),
          competitor(12, {
            firstname: 'Petr',
            lastname: 'Dvořák',
            registration: 'BRN9001',
            className: 'H35',
            classId: 3,
            card: 8_123_457,
          }),
        ],
      },
      OfficeOrders: {
        officeOrders: {
          waiting: [
            order(
              'en2',
              '2612000122',
              { status: 'RECEIVED' },
              { firstname: 'Ota', lastname: 'Horák', className: 'H35' }
            ),
          ],
          unpaid: [order('en1', '2612000121')],
          recent: [
            order(
              'en3',
              '2612000123',
              { receivedMinor: 30_000, outstandingMinor: 0 },
              { firstname: 'Eva', lastname: 'Stará' }
            ),
          ],
          rentalCards: [7_001],
        },
      },
      OfficeQrPayment: { officeQrPayment: qrPayment(300, '2612000122') },
      EntryOrderStatusUpdate: {
        entryOrderStatusUpdate: { id: 'en2', status: 'APPROVED' },
      },
      EntryOrderProcess: {
        entryOrderProcess: { id: 'en2', status: 'PROCESSED' },
      },
      OfficeTransaction: (variables: Record<string, unknown>) => {
        created.push(variables.input as Record<string, unknown>);
        return {
          officeTransactionCreate: {
            entryId: 'en9',
            competitorIds: [90],
            paymentReference: '2612000999',
            currency: 'CZK',
            totalMinor: 23_000,
            qrPayment: qrPayment(230, '2612000999'),
          },
        };
      },
    },
  });
  await page.goto(url);
  await expect(
    page.getByRole('heading', { name: 'Kancelář akce' })
  ).toBeVisible();
  return created;
}

const noSideScroll = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth
      )
    )
    .toBeLessThanOrEqual(0);

async function openCashdesk(page: Page) {
  await page.getByLabel(/^Počáteční hotovost/).fill('500');
  await page.getByRole('button', { name: 'Otevřít pokladnu' }).click();
  await expect(page.getByText(/^Pokladna otevřena od/)).toBeVisible();
}

test.describe('race office', () => {
  test('opens the cash desk, sells a transaction and takes cash', async ({
    page,
  }) => {
    const created = await openOffice(page, STAFF);
    await expect(page.getByText('Čekají na schválení')).toHaveCount(0);
    await openCashdesk(page);
    await expect(
      page.getByRole('region', { name: 'Čekají na schválení' })
    ).toContainText('Horák Ota');

    await page.getByRole('button', { name: /^D21/ }).click();
    await page.getByLabel('Příjmení').first().fill('Malá');
    await page.getByLabel('Jméno').first().fill('Petra');
    await page.getByLabel('Rok narození').fill('1995');
    // The rented card comes from the free cards of the event.
    await page.getByLabel(/^Čip půjčený od pořadatele/).check();
    await expect(page.locator('#office-entry-rental-card')).toHaveValue('7001');
    await page.getByRole('button', { name: 'Přidat do transakce' }).click();

    await page.getByRole('button', { name: /Dvořák Petr/ }).click();
    await page.getByLabel(/^Kategorie/).selectOption('4');
    await page.getByRole('button', { name: 'Přidat do transakce' }).click();

    const cart = page.getByRole('region', { name: 'Transakce', exact: true });
    await expect(cart).toContainText('Malá Petra');
    await expect(cart).toContainText('Kategorie: D10');
    await expect(cart).toContainText('230');
    await cart.getByRole('button', { name: 'Uložit a zaplatit' }).click();

    await expect(page.getByRole('img', { name: /^QR kód/ })).toBeVisible();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      eventId: EVENT_ID,
      feeWaived: false,
      entries: [
        {
          classId: 1,
          firstname: 'Petra',
          lastname: 'Malá',
          card: 7_001,
          cardRental: true,
          startTime: '2026-12-04T09:20:00.000Z',
        },
      ],
      changes: [{ competitorId: 12, classId: 4 }],
    });
    await page.getByLabel(/^Přijato hotově/).fill('500');
    await expect(page.getByText(/^Vrátit 270/)).toBeVisible();
    await page.getByRole('button', { name: 'Hotovost přijata' }).click();
    await expect(page.getByText(/očekávaná hotovost 730/)).toBeVisible();
    await noSideScroll(page);
  });

  test('asks before the same person is added again', async ({ page }) => {
    await openOffice(page, STAFF);
    await openCashdesk(page);
    const add = page.getByRole('button', { name: 'Přidat do transakce' });
    const fill = async (card: string) => {
      await page.getByRole('button', { name: /^D21/ }).click();
      await page.getByLabel('Příjmení').first().fill('Malá');
      await page.getByLabel('Jméno').first().fill('Petra');
      await page.getByLabel('Rok narození').fill('1995');
      await page.getByLabel('Číslo čipu').fill(card);
    };
    await fill('8200300');
    await add.click();

    await fill('8200300');
    await expect(page.getByText(/^Čip 8200300 už používá/)).toBeVisible();
    await add.click();
    await page.getByLabel('Číslo čipu').fill('8200301');
    await expect(page.getByText(/^Stejné jméno už tu je/)).toBeVisible();
    await page.getByLabel('Zkontrolováno, přesto přidat').check();
    await add.click();
    const cart = page.getByRole('region', { name: 'Transakce', exact: true });
    await expect(cart.getByText('Malá Petra')).toHaveCount(2);
    await noSideScroll(page);
  });

  test('approves an entry from the application and shows its QR code', async ({
    page,
  }) => {
    await openOffice(page, DIRECTOR);
    await expect(page.getByText(/^Bez otevřené pokladny/)).toBeVisible();
    await page.getByRole('button', { name: /Horák Ota/ }).click();
    await page.getByRole('button', { name: 'Schválit a přihlásit' }).click();
    await expect(page.getByRole('img', { name: /^QR kód/ })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Hotovost přijata' })
    ).toHaveCount(0);
  });

  test('records a refund with a reason', async ({ page }) => {
    await openOffice(page, DIRECTOR);
    await page.getByRole('button', { name: /Stará Eva/ }).click();
    await page.getByRole('button', { name: 'Vrátit' }).click();
    const dialog = page.getByRole('dialog');
    const confirm = dialog.getByRole('button', { name: 'Zaznamenat vratku' });
    await expect(confirm).toBeDisabled();
    await dialog.getByLabel(/^Vrácená částka/).fill('150');
    await dialog.getByLabel('Důvod').fill('Neodstartoval');
    await confirm.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText(/za přihlášku 2612000123/)).toBeVisible();
  });

  test('limits the refund of a cash desk operator', async ({ page }) => {
    await openOffice(page, [...STAFF, 'payments.refund.limited']);
    await openCashdesk(page);
    await page.getByRole('button', { name: /Stará Eva/ }).click();
    await expect(page.getByText(/^Smíte vrátit nejvýše 200,00/)).toBeVisible();
    await page.getByRole('button', { name: 'Vrátit' }).click();
    const dialog = page.getByRole('dialog');
    const amount = dialog.getByLabel(/^Vrácená částka/);
    await expect(amount).toHaveValue('200.00');
    await dialog.getByLabel('Důvod').fill('Neodstartoval');
    await amount.fill('200,01');
    await expect(
      dialog.getByRole('button', { name: 'Zaznamenat vratku' })
    ).toBeDisabled();
  });

  test('locks new entries after the deadline', async ({ page }) => {
    await openOffice(page, DIRECTOR, '2026-02-01T00:00:00.000Z');
    await expect(page.getByText(/^Termín přihlášek skončil/)).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Nová přihláška' })
    ).toBeDisabled();
  });

  test('refuses a user without an office role', async ({ page }) => {
    await openOffice(page, []);
    await expect(page.getByText(/^Nemáte oprávnění pracovat/)).toBeVisible();
  });

  test('works on a phone without sideways scrolling', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openOffice(page, DIRECTOR);
    await noSideScroll(page);
    await page.getByRole('button', { name: /^D21/ }).click();
    await noSideScroll(page);
  });
});
