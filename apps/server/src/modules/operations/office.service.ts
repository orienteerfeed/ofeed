import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { EntryItemActionKey, Prisma } from '../../generated/prisma/client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { loadLockedCardNumbers } from '../event/event-rental-cards.service.js';
import { requireEventPermission } from '../organizer/access.service.js';

export const OFFICE_SEARCH_MAX_LIMIT = 50;
export const OFFICE_SEARCH_MIN_QUERY = 2;
/** `Competitor.bibNumber` is a signed 32-bit column. */
const MAX_BIB = 2_147_483_647;

export interface OfficeCompetitor {
  id: number;
  firstname: string;
  lastname: string;
  registration: string;
  classId: number;
  className: string;
  card: number | null;
  bibNumber: number | null;
  startTime: Date | null;
}

export interface OfficeEntry {
  id: string;
  paymentReference: string;
  status: string;
  contactFirstname: string;
  contactLastname: string;
  currency: string;
  totalMinor: number;
  receivedMinor: number;
  outstandingMinor: number;
  /** Sum of earlier refunds, positive. */
  refundedMinor: number;
  /** Marked paid before receipts existed; treated as settled. */
  legacyPaid: boolean;
  competitors: { firstname: string; lastname: string; className: string }[];
}

export interface OfficeSearchResult {
  competitors: OfficeCompetitor[];
  /** Null when the caller may not read payments. */
  entries: OfficeEntry[] | null;
}

export interface OfficeListedCompetitor extends OfficeCompetitor {
  organisation: string | null;
  status: string;
}

export interface OfficeOrderItem {
  id: number;
  competitorId: number | null;
  actionKey: EntryItemActionKey;
  firstname: string;
  lastname: string;
  registration: string | null;
  organisation: string | null;
  className: string;
  card: number | null;
  cardRental: boolean;
  startTime: Date | null;
}

export interface OfficeOrder extends Omit<OfficeEntry, 'competitors'> {
  createdAt: Date;
  items: OfficeOrderItem[];
}

export interface OfficeOrders {
  /** Orders from the application that nobody has processed yet, oldest first. */
  waiting: OfficeOrder[];
  /** Processed orders that still owe money, newest first. */
  unpaid: OfficeOrder[];
  /** Last processed orders, newest first. */
  recent: OfficeOrder[];
  /** Rental cards nobody holds. */
  rentalCards: number[];
}

const WAITING_LIMIT = 200;
const UNPAID_LIMIT = 50;
const RECENT_LIMIT = 10;

const toMinor = (value: Prisma.Decimal): number => value.mul(100).round().toNumber();

/**
 * Received and outstanding amount of an entry in minor units of its currency.
 * Entries marked paid before receipts existed are settled (`legacyPaid`).
 */
export function entryBalance(row: {
  paid: boolean;
  currency: string;
  totalAmount: Prisma.Decimal;
  payments: readonly { amount: Prisma.Decimal; currency: string }[];
}) {
  const totalMinor = toMinor(row.totalAmount);
  const amounts = row.payments
    .filter((payment) => payment.currency === row.currency)
    .map((payment) => toMinor(payment.amount));
  const receivedMinor = amounts.reduce((sum, amount) => sum + amount, 0);
  const refundedMinor = amounts.reduce((sum, amount) => sum + Math.max(0, -amount), 0);
  const legacyPaid = row.payments.length === 0 && row.paid;
  const outstandingMinor = legacyPaid ? 0 : Math.max(0, totalMinor - receivedMinor);
  return { totalMinor, receivedMinor, outstandingMinor, refundedMinor, legacyPaid };
}

/**
 * Race office lookup: competitors (for card changes) and entries with their
 * payment balance (for collecting fees). Requires `competitors.read`; entries
 * are returned only with `payments.read`. Contact e-mail and payer details are
 * deliberately not returned (data minimisation at the desk).
 */
export async function searchOffice(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  options: { q: string; limit: number },
): Promise<OfficeSearchResult> {
  const access = await requireEventPermission(db, auth, eventId, 'competitors.read');
  const q = options.q.trim();
  const take = Math.min(Math.max(1, options.limit), OFFICE_SEARCH_MAX_LIMIT);
  const cardNumber = /^[1-9][0-9]{0,9}$/.test(q) ? Number(q) : null;
  const card = cardNumber !== null && cardNumber <= 4_294_967_295 ? cardNumber : null;

  const competitorRows = await db.competitor.findMany({
    where: {
      class: { eventId },
      OR: [
        { firstname: { contains: q } },
        { lastname: { contains: q } },
        { registration: { contains: q } },
        { organisation: { name: { contains: q } } },
        ...(card !== null ? [{ card }] : []),
        ...(card !== null && card <= MAX_BIB ? [{ bibNumber: card }] : []),
      ],
    },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    take,
    select: {
      id: true,
      firstname: true,
      lastname: true,
      registration: true,
      classId: true,
      card: true,
      bibNumber: true,
      startTime: true,
      class: { select: { name: true } },
    },
  });
  const competitors = competitorRows.map((row) => ({
    id: row.id,
    firstname: row.firstname,
    lastname: row.lastname,
    registration: row.registration,
    classId: row.classId,
    className: row.class.name,
    card: row.card,
    bibNumber: row.bibNumber,
    startTime: row.startTime,
  }));

  if (!access.permissions.has('payments.read')) return { competitors, entries: null };

  const entryRows = await db.entry.findMany({
    where: {
      eventId,
      OR: [
        { paymentReference: q },
        { contactLastname: { contains: q } },
        { contactFirstname: { contains: q } },
        {
          items: {
            some: {
              OR: [
                { firstname: { contains: q } },
                { lastname: { contains: q } },
                { registration: { contains: q } },
                ...(card !== null ? [{ card }] : []),
              ],
            },
          },
        },
      ],
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
    take,
    select: {
      id: true,
      paymentReference: true,
      status: true,
      paid: true,
      contactFirstname: true,
      contactLastname: true,
      currency: true,
      totalAmount: true,
      payments: { select: { amount: true, currency: true } },
      items: {
        where: { actionKey: 'NEW_ENTRY' },
        orderBy: { id: 'asc' },
        select: { firstname: true, lastname: true, class: { select: { name: true } } },
      },
    },
  });
  const entries = entryRows.map((row) => {
    return {
      id: row.id,
      paymentReference: row.paymentReference,
      status: row.status,
      contactFirstname: row.contactFirstname,
      contactLastname: row.contactLastname,
      currency: row.currency,
      ...entryBalance(row),
      competitors: row.items.map((item) => ({
        firstname: item.firstname,
        lastname: item.lastname,
        className: item.class.name,
      })),
    };
  });
  return { competitors, entries };
}

/** Everybody entered in the event, by name. Requires `competitors.read`. */
export async function listOfficeCompetitors(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<OfficeListedCompetitor[]> {
  await requireEventPermission(db, auth, eventId, 'competitors.read');
  const rows = await db.competitor.findMany({
    where: { class: { eventId } },
    orderBy: [{ lastname: 'asc' }, { firstname: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      firstname: true,
      lastname: true,
      registration: true,
      classId: true,
      card: true,
      bibNumber: true,
      startTime: true,
      status: true,
      class: { select: { name: true } },
      organisation: { select: { name: true } },
    },
  });
  return rows.map(({ class: entryClass, organisation, ...row }) => ({
    ...row,
    className: entryClass.name,
    organisation: organisation?.name ?? null,
  }));
}

const ORDER_SELECT = {
  id: true,
  paymentReference: true,
  status: true,
  paid: true,
  contactFirstname: true,
  contactLastname: true,
  currency: true,
  totalAmount: true,
  createdAt: true,
  payments: { select: { amount: true, currency: true } },
  items: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      competitorId: true,
      actionKey: true,
      firstname: true,
      lastname: true,
      registration: true,
      organisation: true,
      card: true,
      cardRental: true,
      startTime: true,
      class: { select: { name: true } },
    },
  },
} satisfies Prisma.EntrySelect;

function toOfficeOrder(row: Prisma.EntryGetPayload<{ select: typeof ORDER_SELECT }>): OfficeOrder {
  return {
    id: row.id,
    paymentReference: row.paymentReference,
    status: row.status,
    contactFirstname: row.contactFirstname,
    contactLastname: row.contactLastname,
    currency: row.currency,
    createdAt: row.createdAt,
    ...entryBalance(row),
    items: row.items.map(({ class: entryClass, ...item }) => ({
      ...item,
      className: entryClass.name,
    })),
  };
}

/**
 * Orders the desk works with. Requires `payments.read`; like the search, it
 * leaves out the contact e-mail and the payer details.
 */
export async function listOfficeOrders(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<OfficeOrders> {
  await requireEventPermission(db, auth, eventId, 'payments.read');
  const newest = [
    { createdAt: 'desc' },
    { id: 'asc' },
  ] satisfies Prisma.EntryFindManyArgs['orderBy'];
  const [waiting, unpaid, recent, rentalCards, locked] = await Promise.all([
    db.entry.findMany({
      where: { eventId, status: { in: ['RECEIVED', 'APPROVED'] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: WAITING_LIMIT,
      select: ORDER_SELECT,
    }),
    db.entry.findMany({
      where: { eventId, status: 'PROCESSED', paid: false },
      orderBy: newest,
      take: UNPAID_LIMIT,
      select: ORDER_SELECT,
    }),
    db.entry.findMany({
      where: { eventId, status: 'PROCESSED' },
      orderBy: newest,
      take: RECENT_LIMIT,
      select: ORDER_SELECT,
    }),
    db.eventRentalCard.findMany({
      where: { eventId, active: true, returned: false },
      orderBy: { cardNumber: 'asc' },
      select: { cardNumber: true },
    }),
    loadLockedCardNumbers(db, eventId),
  ]);
  return {
    waiting: waiting.map(toOfficeOrder),
    unpaid: unpaid.map(toOfficeOrder),
    recent: recent.map(toOfficeOrder),
    rentalCards: rentalCards.map((row) => row.cardNumber).filter((card) => !locked.has(card)),
  };
}
