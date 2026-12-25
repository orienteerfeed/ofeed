import type { Page } from '@playwright/test';

/** Sample data for the organizer screens (design sample data, not real). */
export const EVENT_ID = 'evt-sprint';

export const organizerEvent = {
  id: EVENT_ID,
  slug: 'mistrovstvi-cr-sprint',
  name: 'Mistrovství ČR ve sprintu',
  featuredImage: null,
  organizer: 'SK Žabovřesky',
  location: 'Brno, Lesná',
  latitude: 49.23,
  longitude: 16.62,
  country: { countryCode: 'CZ', countryName: 'Česká republika' },
  sportId: 1,
  date: '2026-12-04T09:00:00.000Z',
  timezone: 'Europe/Prague',
  discipline: 'SPRINT',
  externalSource: null,
  externalEventId: null,
  entriesOpenAt: null,
  entriesCloseAt: null,
  splitPublicationMode: 'IMMEDIATE',
  splitPublicationAt: null,
  resultsOfficialAt: null,
  resultsOfficialManuallySetAt: null,
  ranking: false,
  coefRanking: null,
  eventFormat: 'INDIVIDUAL',
  defaultStartMode: 'StartList',
  currency: 'CZK',
  relay: false,
  published: true,
  createdById: 1,
  classes: [{ id: 1, name: 'D20' }],
  eventPassword: null,
  meosEventBindings: [],
};

const entryItem = (
  id: number,
  firstname: string,
  lastname: string,
  className: string
) => ({
  __typename: 'EntryItem',
  id,
  classId: id,
  firstname,
  lastname,
  registration: `ZAB${String(id).padStart(4, '0')}`,
  birthYear: 2006,
  organisation: 'SK Žabovřesky',
  license: 'C',
  note: null,
  card: 8456120 + id,
  cardRental: false,
  startTime: null,
  fee: 250,
  cardRentalFee: null,
  competitorId: null,
  actionKey: 'NEW_ENTRY',
  previousValue: null,
  class: { __typename: 'Class', id, name: className },
});

export const entryOrders = [
  {
    __typename: 'EntryOrder',
    id: 101,
    eventId: EVENT_ID,
    status: 'RECEIVED',
    paid: true,
    paymentCount: 1,
    paymentDueAt: null,
    paymentMethod: 'QR_PAYMENT',
    paymentReference: '2026120401',
    userId: null,
    contactEmail: 'kralova@priklad.cz',
    contactFirstname: 'Anna',
    contactLastname: 'Králová',
    totalAmount: 250,
    promoCode: null,
    promoPercent: null,
    promoEligibleAmount: null,
    promoDiscountAmount: null,
    currency: 'CZK',
    createdAt: '2026-12-04T11:40:00.000Z',
    updatedAt: '2026-12-04T11:40:00.000Z',
    items: [entryItem(1, 'Anna', 'Králová', 'D20')],
  },
  {
    __typename: 'EntryOrder',
    id: 102,
    eventId: EVENT_ID,
    status: 'RECEIVED',
    paid: false,
    paymentCount: 0,
    paymentDueAt: null,
    paymentMethod: 'CASH',
    paymentReference: '2026120402',
    userId: null,
    contactEmail: 'novotny@priklad.cz',
    contactFirstname: 'Karel',
    contactLastname: 'Novotný',
    totalAmount: 250,
    promoCode: null,
    promoPercent: null,
    promoEligibleAmount: null,
    promoDiscountAmount: null,
    currency: 'CZK',
    createdAt: '2026-12-04T11:42:00.000Z',
    updatedAt: '2026-12-04T11:42:00.000Z',
    items: [entryItem(2, 'Karel', 'Novotný', 'H21E')],
  },
];

export const changelog = [
  {
    id: 57,
    competitorId: 3,
    competitor: {
      lastname: 'Svoboda',
      firstname: 'Petr',
      classId: 2,
      class: { name: 'H21E' },
    },
    origin: 'OFFICE',
    type: 'si_card_change',
    previousValue: '8123456',
    newValue: '8123457',
    createdAt: '2026-12-04T11:41:00.000Z',
    processed: false,
    processedAt: null,
  },
  {
    id: 58,
    competitorId: 4,
    competitor: {
      lastname: 'Malá',
      firstname: 'Eva',
      classId: 3,
      class: { name: 'D21E' },
    },
    origin: 'START',
    type: 'note_change',
    previousValue: null,
    newValue: 'Late start',
    createdAt: '2026-12-04T11:35:00.000Z',
    processed: false,
    processedAt: null,
  },
];

export const adminDashboard = {
  summary: {
    totalUsers: 1250,
    activeUsers: 1180,
    adminUsers: 4,
    totalEvents: 312,
    publishedEvents: 290,
    rankingEvents: 41,
    upcomingEvents: 18,
  },
  monthlyActivity: [
    { monthStart: '2026-10-01', usersCreated: 40, eventsCreated: 12 },
    { monthStart: '2026-11-01', usersCreated: 55, eventsCreated: 16 },
    { monthStart: '2026-12-01', usersCreated: 12, eventsCreated: 4 },
  ],
  recentUsers: [
    {
      id: 7,
      email: 'dvorak@priklad.cz',
      firstname: 'Tomáš',
      lastname: 'Dvořák',
      role: 'USER',
      organisation: 'OK Olomouc',
      active: true,
      emailVerifiedAt: null,
      createdAt: '2026-12-03T10:00:00.000Z',
    },
  ],
  recentEvents: [
    {
      id: EVENT_ID,
      name: 'Mistrovství ČR ve sprintu',
      organizer: 'SK Žabovřesky',
      date: '2026-12-04T09:00:00.000Z',
      discipline: 'SPRINT',
      published: true,
      ranking: true,
      authorName: 'Jan Novák',
      createdAt: '2026-11-01T10:00:00.000Z',
    },
  ],
};

export const cartItems = [
  {
    id: 'cart-1',
    eventId: EVENT_ID,
    eventName: 'Mistrovství ČR ve sprintu',
    currencyCode: 'CZK',
    classId: 1,
    className: 'D20',
    firstname: 'Anna',
    lastname: 'Králová',
    registration: 'ZAB0601',
    birthYear: 2006,
    cardRental: false,
    fee: 250,
    cardRentalFee: null,
  },
];

/** Seeds the persisted entry cart before the app boots. */
export async function seedCart(page: Page) {
  await page.addInitScript(items => {
    localStorage.setItem(
      'ofeed-entry-cart',
      JSON.stringify({ state: { items }, version: 0 })
    );
  }, cartItems);
}

/** GraphQL handlers shared by the event-scoped organizer screens. */
const DAY_MS = 86_400_000;
const inDays = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();
const task = (
  key: string,
  phase: string,
  done: boolean,
  days: number,
  extra: Record<string, unknown> = {}
) => ({
  key,
  phase,
  done,
  dueAt: inDays(days),
  optional: false,
  completed: null,
  total: null,
  external: false,
  ...extra,
});

/** Four days before the race: entries are closed, the start list is missing. */
export const eventOverview = {
  eventId: EVENT_ID,
  generatedAt: inDays(0),
  timezone: 'Europe/Prague',
  tasks: [
    task('DETAILS', 'SETUP', true, -30),
    task('DATA_SOURCE', 'SETUP', true, -30, { optional: true }),
    task('CLASSES', 'SETUP', true, -30),
    task('ENTRY_WINDOW', 'SETUP', true, -30),
    task('PAYMENT_METHODS', 'SETUP', false, -30),
    task('PUBLISH', 'SETUP', true, -30),
    task('TEAM', 'BEFORE_EVENT', false, -3, { optional: true }),
    task('COURSES', 'BEFORE_EVENT', false, 1, { completed: 12, total: 14 }),
    task('START_LIST', 'BEFORE_EVENT', false, 2, { completed: 0, total: 180 }),
    task('OUTSTANDING_PAYMENTS', 'BEFORE_EVENT', false, 4, {
      completed: 61,
      total: 74,
    }),
    task('DEVICES', 'BEFORE_EVENT', false, 3.98, { completed: 2, total: 3 }),
    task('OFFICIAL_RESULTS', 'AFTER_EVENT', false, 5),
  ],
  milestones: [
    { key: 'ENTRIES_OPEN', at: inDays(-30) },
    { key: 'ENTRIES_CLOSE', at: inDays(-1) },
    { key: 'EVENT_START', at: inDays(4) },
  ],
};

export const organizerGraphql = {
  MyEventAccess: {
    myEventAccess: {
      eventId: EVENT_ID,
      organizationId: null,
      roles: ['OWNER'],
      permissions: ['event.read'],
    },
  },
  Event: { event: organizerEvent },
  EventOverview: { eventOverview },
  EntryOrdersByEvent: { entryOrdersByEvent: entryOrders },
};
