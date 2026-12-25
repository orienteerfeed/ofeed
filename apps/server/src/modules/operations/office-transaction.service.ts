import {
  createQrPaymentInstruction,
  officeTransactionInputSchema,
  officeTransactionResultSchema,
  resolveEffectiveStartMode,
  type EntryItemActionKey,
  type EntryItemPreviousValue,
  type OfficeTransactionInput,
  type OfficeTransactionResult,
  type QrPaymentInstruction,
} from '@repo/shared';
import type { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { logger } from '../../lib/logging.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { requiresStartSlot } from '../class/class.capacity.js';
import { loadStartListPending } from '../class/class.start-slots.js';
import {
  applyRegisteredLicenses,
  computeEntryOrderTotal,
  generatePaymentReference,
  isUniqueConstraintError,
  notifyProcessedEntryOrder,
  priceCurrentEntryOrder,
  type PricedEntryOrderItem,
} from '../entry/entry.service.js';
import { availablePaymentMethodsForEvent } from '../event/event-payment-methods.service.js';
import { loadLockedCardNumbers } from '../event/event-rental-cards.service.js';
import { storeCompetitor, updateCompetitor } from '../event/event.service.js';
import { idempotentResult, type CreateTransaction } from '../idempotency/create-idempotency.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { eventPunchTransaction } from '../punch/punch-write.js';
import { entryBalance } from './office.service.js';

type Tx = Prisma.TransactionClient;
type Transaction = z.output<typeof officeTransactionInputSchema>;
type NewEntry = Transaction['entries'][number];
type Change = Transaction['changes'][number];
type OrderItem = Prisma.EntryItemUncheckedCreateWithoutEntryInput;

const OPERATION = 'office.transaction';
const PAYMENT_REFERENCE_ATTEMPTS = 5;
const WAIVED_REASON = 'Fee waived at the race office';
/** SPAYD 1.0 allows 60 characters in MSG. */
const QR_MESSAGE_MAX = 60;

const CHANGE_SERVICES = [
  'CARD_CHANGE',
  'NAME_CHANGE',
  'CLASS_CHANGE',
  'START_TIME_CHANGE',
] as const;
type ChangeKey = (typeof CHANGE_SERVICES)[number];

const PAYMENT_METHODS_SELECT = {
  id: true,
  name: true,
  ofeedPaymentAvailable: true,
  bankAccountIban: true,
  bankAccountName: true,
  paymentReferencePrefix: true,
  currency: { select: { iso4217Alpha3: true } },
  paymentMethods: {
    orderBy: { position: 'asc' },
    select: {
      type: true,
      enabled: true,
      position: true,
      displayName: true,
      paymentLinkTemplate: true,
    },
  },
} satisfies Prisma.EventSelect;

export interface OfficeTransactionOutcome extends OfficeTransactionResult {
  /** Payment of the whole transaction; null when nothing is due or QR is not offered. */
  qrPayment: QrPaymentInstruction | null;
}

/**
 * Enters competitors and changes entered ones in one transaction with one
 * payment (ADR 0029). Everything applies at once: the order is `PROCESSED`
 * and its payment follows. The event settings decide the entry window, places,
 * start times, prices and offered changes. Online only, because the offline
 * journal must not hold names (ADR 0026).
 */
export async function createOfficeTransaction(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: OfficeTransactionInput,
  now: Date = new Date(),
): Promise<OfficeTransactionOutcome> {
  const parsed = officeTransactionInputSchema.safeParse(input);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `${issue.path.map(String).join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    throw new ValidationError(`Invalid office transaction: ${detail}`);
  }
  const { requestId, ...body } = parsed.data;
  const { eventId, changes } = body;
  const access = await requireEventPermission(
    db,
    auth,
    eventId,
    body.entries.length > 0 ? 'entries.create' : 'competitors.read',
  );
  const missing = [
    ...(changes.length > 0 ? (['competitors.update'] as const) : []),
    ...(body.feeWaived ? (['cashdesk.optional'] as const) : []),
  ];
  for (const permission of missing) {
    if (!access.permissions.has(permission)) {
      await requireEventPermission(db, auth, eventId, permission);
    }
  }
  const { userId } = access;

  let effects: CreateTransaction['afterCommit'] = [];
  const result = await eventPunchTransaction(db, eventId, async (tx) => {
    // A retried transaction starts again; never publish uncommitted work.
    effects = [];
    const transaction: CreateTransaction = { tx, afterCommit: effects };
    return idempotentResult(
      tx,
      { eventId, userId, operation: OPERATION, key: requestId, body },
      (stored) => officeTransactionResultSchema.parse(stored),
      async () => {
        await assertCashdesk(tx, parsed.data, access.permissions.has('cashdesk.optional'));
        return apply(db, transaction, parsed.data, userId, now);
      },
    );
  });
  for (const effect of effects) {
    try {
      await effect();
    } catch (error) {
      // The order is committed; a failed live update must not look like a failed entry.
      logger.error('Office transaction follow-up failed', {
        action: OPERATION,
        eventId,
        entryId: result.entryId,
        error,
      });
    }
  }
  return { ...result, qrPayment: await loadQrPayment(db, eventId, result.entryId) };
}

/** The office opens its cash desk first; only `cashdesk.optional` works without it. */
async function assertCashdesk(tx: Tx, input: Transaction, optional: boolean): Promise<void> {
  const clientId = input.cashdeskSessionClientId;
  if (clientId === null && optional) return;
  const session =
    clientId === null
      ? null
      : await tx.cashdeskSession.findUnique({
          where: { eventId_clientId: { eventId: input.eventId, clientId } },
          select: { closedAt: true },
        });
  if (!session || session.closedAt) {
    throw new ConflictError('Open the cash desk first.', 'CASHDESK_NOT_OPEN');
  }
}

async function apply(
  db: AppPrismaClient,
  transaction: CreateTransaction,
  input: Transaction,
  userId: number,
  now: Date,
): Promise<OfficeTransactionResult> {
  const { tx } = transaction;
  const { eventId } = input;
  const event = await tx.event.findUnique({
    where: { id: eventId },
    select: PAYMENT_METHODS_SELECT,
  });
  if (!event) throw new NotFoundError(`Event ${eventId} does not exist.`);

  // A repeated registration is the clearer mistake, so it is reported before a taken card.
  if (input.entries.length > 0) await assertNotEntered(tx, eventId, input.entries);
  await assertCards(tx, input);
  // Changes first: a class change must not lose its place to an entry of the same customer.
  const items: OrderItem[] = [];
  const competitorIds: number[] = [];
  for (const change of input.changes) {
    items.push(...(await applyChange(transaction, eventId, change, userId, now)));
    competitorIds.push(change.competitorId);
  }
  let total = items.reduce((sum, item) => sum + Number(item.fee), 0);
  if (input.entries.length > 0) {
    const entered = await enter(transaction, eventId, input.entries, userId, now);
    items.push(...entered.items);
    competitorIds.push(...entered.competitorIds);
    total += entered.total;
  }
  total = Math.round(total * 100) / 100;

  const methods = availablePaymentMethodsForEvent(event).map((method) => method.type);
  const due = input.feeWaived ? 0 : total;
  const paymentMethod = methods.includes('QR_PAYMENT')
    ? ('QR_PAYMENT' as const)
    : methods.includes('CASH') && input.cashdeskSessionClientId !== null
    ? ('CASH' as const)
    : null;
  if (due > 0 && paymentMethod === null) {
    throw new ConflictError(
      'The event offers no payment method that can be used here.',
      'PAYMENT_UNAVAILABLE',
    );
  }

  const [first] = items;
  if (!first) throw new Error('An office transaction has no items');
  const { contact } = input;
  const order = await createOrder(tx, now, event.paymentReferencePrefix, {
    eventId,
    status: 'PROCESSED',
    paid: due === 0,
    paymentMethod: due > 0 ? paymentMethod : null,
    // The operator is not the buyer.
    userId: null,
    contactEmail: contact?.email ?? '',
    contactFirstname: contact?.firstname ?? first.firstname,
    contactLastname: contact?.lastname ?? first.lastname,
    totalAmount: due,
    currency: event.currency.iso4217Alpha3,
    ...(input.feeWaived && total > 0
      ? {
          priceAdjustment: -total,
          priceAdjustmentReason: WAIVED_REASON,
          priceAdjustedById: userId,
        }
      : {}),
    items: { create: items },
    statusHistory: {
      create: [
        { status: 'RECEIVED', changedById: userId },
        { status: 'PROCESSED', changedById: userId },
        ...(due === 0 ? [{ status: null, paymentState: true, changedById: userId }] : []),
      ],
    },
  });
  if (contact?.email) {
    transaction.afterCommit.push(() => notifyProcessedEntryOrder(db, eventId, order.id));
  }
  return {
    entryId: order.id,
    competitorIds,
    paymentReference: order.paymentReference,
    currency: event.currency.iso4217Alpha3,
    totalMinor: Math.round(due * 100),
  };
}

async function enter(
  transaction: CreateTransaction,
  eventId: string,
  entries: NewEntry[],
  userId: number,
  now: Date,
) {
  const { tx } = transaction;
  // The entry window, places, ages and start times hold as for online entries.
  const { event, pricedItems } = await priceCurrentEntryOrder(tx, eventId, { items: entries }, now);
  await applyRegisteredLicenses(tx, pricedItems, now);

  const items: OrderItem[] = [];
  const competitorIds: number[] = [];
  for (const item of pricedItems) {
    if (item.card === null) {
      const entryClass = event.classes.find((candidate) => candidate.id === item.classId);
      const mode = resolveEffectiveStartMode(entryClass?.startMode, event.defaultStartMode);
      if (!(await loadStartListPending(tx, item.classId, mode))) {
        throw new ConflictError('The card number is required.', 'CARD_REQUIRED');
      }
    }
    const { competitor } = await storeCompetitor(
      eventId,
      {
        classId: item.classId,
        firstname: item.firstname,
        lastname: item.lastname,
        registration: item.registration ?? undefined,
        license: item.license ?? undefined,
        organisation: item.organisation ?? undefined,
        note: item.note ?? undefined,
        card: item.card ?? undefined,
        startTime: item.startTime ?? undefined,
        bibNumber: await slotBib(tx, item),
      },
      userId,
      'OFFICE',
      transaction,
    );
    competitorIds.push(competitor.id);
    items.push({ ...item, competitorId: competitor.id });
  }
  return { items, competitorIds, total: computeEntryOrderTotal(pricedItems) };
}

/** Applies one change and returns an order item with the price of each changed field. */
async function applyChange(
  transaction: CreateTransaction,
  eventId: string,
  change: Change,
  userId: number,
  now: Date,
): Promise<OrderItem[]> {
  const { tx } = transaction;
  const competitor = await tx.competitor.findFirst({
    where: { id: change.competitorId, class: { eventId } },
    select: {
      id: true,
      classId: true,
      firstname: true,
      lastname: true,
      registration: true,
      license: true,
      card: true,
      startTime: true,
      status: true,
      organisation: { select: { name: true } },
      class: {
        select: {
          name: true,
          startMode: true,
          event: {
            select: {
              date: true,
              defaultStartMode: true,
              services: {
                where: { systemKey: { in: [...CHANGE_SERVICES] } },
                select: { systemKey: true, active: true, price: true },
              },
            },
          },
        },
      },
    },
  });
  if (!competitor) {
    throw new ConflictError('The competitor is not entered.', 'COMPETITOR_NOT_FOUND');
  }
  const { event } = competitor.class;
  const currentStart = competitor.startTime?.getTime() ?? null;
  const requestedStart = change.startTime ? new Date(change.startTime) : null;
  const classChanges = change.classId !== undefined && change.classId !== competitor.classId;
  const timeChanges =
    !classChanges && requestedStart !== null && requestedStart.getTime() !== currentStart;

  const previous = new Map<ChangeKey, EntryItemPreviousValue>();
  const data: Parameters<typeof updateCompetitor>[3] = {};

  if (classChanges || timeChanges) {
    // Moving somebody who is on the course would break the result.
    if (competitor.status !== 'Inactive') {
      throw new ConflictError(
        'The class and start time can change only before the start.',
        'COMPETITOR_STARTED',
      );
    }
  }
  if (classChanges && change.classId !== undefined) {
    const target = await priceCurrentEntryOrder(
      tx,
      eventId,
      {
        items: [
          {
            classId: change.classId,
            firstname: competitor.firstname,
            lastname: competitor.lastname,
            registration: competitor.registration,
            birthYear: change.birthYear,
            cardRental: false,
            startTime: change.startTime,
          },
        ],
      },
      now,
      // The entry window is for new entries; the offered services rule the changes.
      { ignoreEntryWindow: true },
    );
    const targetMode = resolveEffectiveStartMode(
      target.event.classes[0]?.startMode,
      event.defaultStartMode,
    );
    data.classId = change.classId;
    data.startTime =
      targetMode === 'FreeStart' ? event.date : target.pricedItems[0]?.startTime ?? null;
    previous.set('CLASS_CHANGE', {
      className: competitor.class.name,
      startTime: competitor.startTime?.toISOString() ?? null,
    });
  } else if (timeChanges) {
    const mode = resolveEffectiveStartMode(competitor.class.startMode, event.defaultStartMode);
    if (!requiresStartSlot(mode)) {
      throw new ValidationError('The class has no individual start times.');
    }
    data.startTime = requestedStart;
    previous.set('START_TIME_CHANGE', {
      startTime: competitor.startTime?.toISOString() ?? null,
    });
  }
  if (change.card !== undefined && change.card !== competitor.card) {
    data.card = change.card;
    previous.set('CARD_CHANGE', { card: competitor.card });
  }
  const firstname = change.firstname ?? competitor.firstname;
  const lastname = change.lastname ?? competitor.lastname;
  if (firstname !== competitor.firstname || lastname !== competitor.lastname) {
    data.firstname = firstname;
    data.lastname = lastname;
    previous.set('NAME_CHANGE', {
      firstname: competitor.firstname,
      lastname: competitor.lastname,
    });
  }
  if (previous.size === 0) throw new ValidationError('The change changes nothing.');

  const fees = new Map<EntryItemActionKey, number>();
  for (const key of previous.keys()) {
    const service = event.services.find((candidate) => candidate.systemKey === key);
    if (!service?.active) {
      throw new ConflictError(`The event does not offer ${key}.`, 'CHANGE_NOT_OFFERED');
    }
    fees.set(key, service.price?.toNumber() ?? 0);
  }

  await updateCompetitor(eventId, competitor.id, 'OFFICE', data, userId, transaction);
  return [...previous].map(([actionKey, previousValue]) => ({
    classId: data.classId === undefined ? competitor.classId : Number(data.classId),
    firstname,
    lastname,
    registration: competitor.registration,
    organisation: competitor.organisation?.name ?? null,
    license: competitor.license,
    card: change.card ?? competitor.card,
    startTime:
      data.startTime === undefined ? competitor.startTime : (data.startTime as Date | null),
    fee: fees.get(actionKey) ?? 0,
    actionKey,
    previousValue: previousValue as Prisma.InputJsonObject,
    competitorId: competitor.id,
  }));
}

async function createOrder(
  tx: Tx,
  now: Date,
  referencePrefix: string | null,
  data: Omit<Prisma.EntryUncheckedCreateInput, 'paymentReference'>,
) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await tx.entry.create({
        data: { ...data, paymentReference: generatePaymentReference(now, referencePrefix) },
        select: { id: true, paymentReference: true },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error) || attempt >= PAYMENT_REFERENCE_ATTEMPTS) throw error;
    }
  }
}

/** A registration number identifies one athlete; a second entry is a mistake at the desk. */
async function assertNotEntered(tx: Tx, eventId: string, entries: NewEntry[]): Promise<void> {
  const registrations = entries.flatMap((entry) => entry.registration ?? []);
  if (registrations.length === 0) return;
  const repeated = registrations.find((value, index) => registrations.indexOf(value) !== index);
  const [competitor, pending] = await Promise.all([
    tx.competitor.findFirst({
      where: { registration: { in: registrations }, class: { eventId } },
      select: { registration: true },
    }),
    tx.entryItem.findFirst({
      where: {
        registration: { in: registrations },
        actionKey: 'NEW_ENTRY',
        competitorId: null,
        entry: { eventId, status: { in: ['RECEIVED', 'APPROVED'] } },
      },
      select: { registration: true },
    }),
  ]);
  const taken = repeated ?? competitor?.registration ?? pending?.registration;
  if (taken !== undefined) {
    throw new ConflictError(
      `Registration ${taken} is already entered in this event.`,
      'COMPETITOR_ALREADY_ENTERED',
    );
  }
}

/** Every card of the transaction is free and every rented one is in the inventory. */
async function assertCards(tx: Tx, input: Transaction): Promise<void> {
  const { eventId } = input;
  const cards = [...input.entries, ...input.changes].flatMap((item) => item.card ?? []);
  if (cards.length === 0) return;
  const owners = new Map(
    (
      await tx.competitor.findMany({
        where: { card: { in: cards }, class: { eventId } },
        select: { id: true, card: true },
      })
    ).map((row) => [row.card, row.id]),
  );
  // Cards of competitors and rental cards promised to waiting entries.
  const locked = await loadLockedCardNumbers(tx, eventId);
  const taken = cards.find((card, index) => {
    if (cards.indexOf(card) !== index) return true;
    if (!locked.has(card)) return false;
    // Keeping the own card is no conflict.
    const change = input.changes.find((item) => item.card === card);
    return change === undefined || owners.get(card) !== change.competitorId;
  });
  if (taken !== undefined) {
    throw new ConflictError(`Card ${taken} is assigned to another competitor.`, 'CARD_TAKEN');
  }
  const rented = input.entries.flatMap((entry) =>
    entry.cardRental && entry.card !== undefined ? entry.card : [],
  );
  if (rented.length === 0) return;
  const inventory = await tx.eventRentalCard.findMany({
    where: { eventId, cardNumber: { in: rented }, active: true, returned: false },
    select: { cardNumber: true },
  });
  const unavailable = rented.find((card) => !inventory.some((row) => row.cardNumber === card));
  if (unavailable !== undefined) {
    throw new ConflictError(
      `Card ${unavailable} is not available in the rental inventory.`,
      'RENTAL_CARD_UNAVAILABLE',
    );
  }
}

/** A vacant slot of a published start list can carry its bib; use it while it is free. */
async function slotBib(tx: Tx, item: PricedEntryOrderItem): Promise<number | undefined> {
  if (!item.startTime) return undefined;
  const slot = await tx.startSlotVacancy.findUnique({
    where: { classId_startTime: { classId: item.classId, startTime: item.startTime } },
    select: { bibNumber: true, class: { select: { eventId: true } } },
  });
  if (slot?.bibNumber == null) return undefined;
  const holder = await tx.competitor.findFirst({
    where: { bibNumber: slot.bibNumber, class: { eventId: slot.class.eventId } },
    select: { id: true },
  });
  return holder ? undefined : slot.bibNumber;
}

/**
 * QR payment of what an order still owes, or null when it owes nothing or the
 * event does not offer QR payments. The message holds no names: the payment
 * reference already identifies the order.
 */
export async function getOfficeQrPayment(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  entryId: string,
): Promise<QrPaymentInstruction | null> {
  await requireEventPermission(db, auth, eventId, 'payments.read');
  return loadQrPayment(db, eventId, entryId);
}

async function loadQrPayment(
  db: AppPrismaClient,
  eventId: string,
  entryId: string,
): Promise<QrPaymentInstruction | null> {
  const entry = await db.entry.findFirst({
    where: { id: entryId, eventId },
    select: {
      paid: true,
      currency: true,
      totalAmount: true,
      paymentReference: true,
      payments: { select: { amount: true, currency: true } },
      event: { select: PAYMENT_METHODS_SELECT },
    },
  });
  if (!entry) throw new NotFoundError(`Entry order ${entryId} does not exist for this event.`);
  const { outstandingMinor } = entryBalance(entry);
  const offered = availablePaymentMethodsForEvent(entry.event).some(
    (method) => method.type === 'QR_PAYMENT',
  );
  if (outstandingMinor === 0 || !offered || !entry.event.bankAccountIban) return null;
  return createQrPaymentInstruction({
    bankAccountIban: entry.event.bankAccountIban,
    bankAccountName: entry.event.bankAccountName,
    amount: outstandingMinor / 100,
    currency: entry.currency,
    paymentReference: entry.paymentReference,
    message: `OFeed ${entry.event.name}`.slice(0, QR_MESSAGE_MAX),
  });
}
