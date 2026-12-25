import type { CreateTransaction } from '../idempotency/create-idempotency.js';
import { enqueueUserNotification } from '../notifications/notifications.write.js';
import crypto from 'node:crypto';
import { billingDetailsSchema } from '@repo/shared';
import { Prisma as PrismaValues } from '../../generated/prisma/client.js';

import {
  PAYMENT_REFERENCE_RANDOM_LENGTH,
  applyRegistrationFeeDiscount,
  resolveRegistrationDiscount,
  computePromoDiscount,
  registrationFeeDiscountsSchema,
  type RegistrationFeeDiscount,
  checkClassEligibility,
  createEntryOrderInputSchema,
  createQrPaymentInstruction,
  paymentReferencePrefixSchema,
  replacePaymentLinkVariables,
  resolveEffectiveStartMode,
  resolveEntryBirthYear,
  type CreateEntryOrderInput,
  type EntryItemActionKey,
  type EntryItemPreviousValue,
  type EntryOrderItemInput,
  type QrPaymentInstruction,
  type StartMode,
} from '@repo/shared';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { EntryStatus } from '../../generated/prisma/enums.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import {
  AuthzError,
  ensureEventOwnerOrAdmin,
  isAuthzError,
  requireEventOwnerOrAdmin,
  type AuthzAuthContext,
} from '../../utils/authz.js';
import { isRelayDiscipline } from '../../utils/relay.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { eventPunchTransaction } from '../punch/punch-write.js';
import { computeClassCapacity, requiresStartSlot } from '../class/class.capacity.js';
import { computeClassFee } from '../class/class.fee.js';
import { isStartListPending, START_LIST_EVENT_SELECT } from '../class/class.start-slots.js';
import { availablePaymentMethodsForEvent } from '../event/event-payment-methods.service.js';
import { loadLockedCardNumbers } from '../event/event-rental-cards.service.js';
import { storeCompetitor } from '../event/event.service.js';
import { rematchEntryBankTransactions } from '../bank/bank-matching.js';
import {
  entryPaymentTransaction,
  reconcileEntryPaymentState,
  createEntryPaymentInTransaction,
} from './entry-payment-write.js';
import { createEntryOrderAccessToken } from './entry-public-access.js';
import { generateEntrySettlement } from './entry-settlement.service.js';
import { logger } from '../../lib/logging.js';
import { resolveStaffRecipients } from '../organizer/recipients.js';
import { notifyEntryOrderProcessed, notifyEntryOrderReceived } from './entry.email.js';

const ACTIVE_UNPROCESSED_ENTRY_STATUSES: EntryStatus[] = ['RECEIVED', 'APPROVED'];

function availableSlotStartTimes(
  slots: Array<{ startTime: Date }>,
  activeEntryItems: Array<{ startTime: Date | null }> = [],
): Date[] {
  const reservedStartTimes = new Set(
    activeEntryItems.flatMap((entryItem) =>
      entryItem.startTime === null ? [] : [entryItem.startTime.getTime()],
    ),
  );
  const seen = new Set<number>();
  return slots
    .filter((slot) => {
      const time = slot.startTime.getTime();
      if (reservedStartTimes.has(time) || seen.has(time)) return false;
      seen.add(time);
      return true;
    })
    .map((slot) => slot.startTime);
}

/** Class snapshot needed to validate and price a single entry order item. */
export interface EntryOrderClassInfo {
  id: number;
  name: string;
  minAge: number | null;
  maxAge: number | null;
  maxNumberOfCompetitors: number | null;
  startMode: StartMode | null;
  fee: number | null;
  lateEntryFeeDisabled: boolean;
  competitorCount: number;
  pendingEntryCount?: number;
  slotStartTimes: Date[];
  /** OFeed has not drawn the class yet: no start time, only the class limit. */
  startListPending?: boolean;
}

/** Event-level pricing/validation context for an entry order. */
export interface EntryOrderPricingContext {
  now: Date;
  entriesCloseAt: Date | null;
  lateEntryFeePercent: number | null;
  registrationFeeDiscounts?: RegistrationFeeDiscount[];
  vatPayer: boolean;
  vatRate: number | null;
  defaultStartMode: StartMode;
  cardRental: { enabled: boolean; price: number | null };
  /** Stored registration pricing of existing items, keyed by EntryItem.id. */
  snapshots?: Map<
    number,
    { registration: string | null; discountPercent: number; allowPromoCode: boolean }
  >;
}

export interface PricedEntryOrderItem {
  classId: number;
  firstname: string;
  lastname: string;
  registration: string | null;
  birthYear: number | null;
  organisation: string | null;
  license: string | null;
  note: string | null;
  card: number | null;
  cardRental: boolean;
  startTime: Date | null;
  fee: number;
  cardRentalFee: number | null;
  registrationDiscountPercent?: number;
  allowPromoCode?: boolean;
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const normalizeRegistration = (value: string | null | undefined) =>
  (value ?? '').trim().toUpperCase();

/** Apply the signed manual order adjustment; the payable total may never be negative. */
export function applyPriceAdjustment(total: number, adjustment: number | null | undefined): number {
  const adjusted = round2(total + (adjustment ?? 0));
  if (adjusted < 0) throw new ValidationError('PRICE_ADJUSTMENT_NEGATIVE_TOTAL');
  if (!Number.isFinite(adjusted) || adjusted > 99_999_999.99) {
    throw new ValidationError('PRICE_ADJUSTMENT_TOTAL_OVERFLOW');
  }
  return adjusted;
}

/**
 * Validate and price entry order items against class snapshots. Pure — no DB
 * access — so the whole business rule set is directly unit-testable.
 *
 * Throws `ValidationError` for client mistakes (unknown class, ineligible
 * birth year, missing start time, unavailable card rental) and
 * `ConflictError` for capacity/slot collisions.
 */
export function priceEntryOrderItems(
  items: EntryOrderItemInput[],
  classes: EntryOrderClassInfo[],
  context: EntryOrderPricingContext,
): PricedEntryOrderItem[] {
  const classById = new Map(classes.map((cls) => [cls.id, cls]));
  const addedPerClass = new Map<number, number>();
  const usedSlotKeys = new Set<string>();
  const referenceYear = context.now.getFullYear();

  return items.map((item) => {
    const stored = context.snapshots?.get(item.entryItemId ?? -1);
    // A changed registration must be repriced with the current rules.
    const snapshot =
      stored &&
      normalizeRegistration(stored.registration) === normalizeRegistration(item.registration)
        ? stored
        : undefined;
    const rules = snapshot
      ? [
          {
            pattern: '*',
            discountPercent: snapshot.discountPercent,
            allowPromoCode: snapshot.allowPromoCode,
          },
        ]
      : context.registrationFeeDiscounts;
    const pricingRegistration = snapshot ? 'SNAPSHOT' : item.registration;
    const cls = classById.get(item.classId);
    if (!cls) {
      throw new ValidationError(`Class with ID ${item.classId} does not exist in this event.`);
    }

    const effectiveStartMode = resolveEffectiveStartMode(cls.startMode, context.defaultStartMode);

    // Start slot selection for slot-based start modes.
    let startTime: Date | null =
      effectiveStartMode !== 'FreeStart' && !cls.startListPending && item.startTime
        ? new Date(item.startTime)
        : null;
    if (requiresStartSlot(effectiveStartMode) && !cls.startListPending) {
      if (!item.startTime) {
        throw new ValidationError(`A start time selection is required for class ${cls.name}.`);
      }
      startTime = new Date(item.startTime);
      const requestedTime = startTime.getTime();
      if (!cls.slotStartTimes.some((slot) => slot.getTime() === requestedTime)) {
        throw new ConflictError(
          `The requested start time is not available in class ${cls.name}.`,
          'SLOT_TAKEN',
        );
      }
      const slotKey = `${cls.id}:${requestedTime}`;
      if (usedSlotKeys.has(slotKey)) {
        throw new ConflictError(
          `The requested start time in class ${cls.name} is already taken by another entry in this order.`,
          'SLOT_TAKEN',
        );
      }
      usedSlotKeys.add(slotKey);
    }

    // Capacity: account for items of the same class earlier in this order.
    const alreadyAdded = addedPerClass.get(cls.id) ?? 0;
    const { availableCount } = computeClassCapacity({
      effectiveStartMode,
      maxNumberOfCompetitors: cls.maxNumberOfCompetitors,
      competitorCount: cls.competitorCount,
      pendingEntryCount: cls.pendingEntryCount,
      vacancyCount: cls.slotStartTimes.length,
      startListPending: cls.startListPending,
    });
    if (availableCount <= alreadyAdded) {
      throw new ConflictError(`Class ${cls.name} is full.`, 'CLASS_FULL');
    }
    addedPerClass.set(cls.id, alreadyAdded + 1);

    // Age eligibility, derived from an explicit birth year or the registration.
    const birthYear = resolveEntryBirthYear(item, referenceYear);
    const eligibility = checkClassEligibility(birthYear, {
      birthYearFrom: cls.maxAge !== null ? referenceYear - cls.maxAge : null,
      birthYearTo: cls.minAge !== null ? referenceYear - cls.minAge : null,
    });
    if (!eligibility.eligible) {
      if (eligibility.reason === 'UNKNOWN_BIRTH_YEAR') {
        throw new ValidationError(
          `Class ${cls.name} is age-restricted; a valid birth year or registration is required.`,
        );
      }
      throw new ValidationError(`Birth year ${birthYear} is not allowed in class ${cls.name}.`);
    }

    // Card rental must be an enabled event service; a null price means free.
    if (item.cardRental && !context.cardRental.enabled) {
      throw new ValidationError('Card rental is not available for this event.');
    }
    const cardRentalFee = item.cardRental
      ? applyRegistrationFeeDiscount(context.cardRental.price ?? 0, pricingRegistration, rules)
      : null;

    const { currentFee } = computeClassFee({
      baseFee: cls.fee,
      now: context.now,
      entriesCloseAt: context.entriesCloseAt,
      lateEntryFeePercent: context.lateEntryFeePercent,
      lateEntryFeeDisabled: cls.lateEntryFeeDisabled,
      vatPayer: context.vatPayer,
      vatRate: context.vatRate,
    });

    return {
      registrationDiscountPercent: resolveRegistrationDiscount(pricingRegistration, rules)
        .discountPercent,
      allowPromoCode: resolveRegistrationDiscount(pricingRegistration, rules).allowPromoCode,
      classId: cls.id,
      firstname: item.firstname,
      lastname: item.lastname,
      registration: item.registration ?? null,
      birthYear,
      organisation: item.organisation ?? null,
      license: item.license ?? null,
      note: item.note?.trim() || null,
      card: item.card ?? null,
      cardRental: item.cardRental,
      startTime,
      fee: applyRegistrationFeeDiscount(currentFee ?? 0, pricingRegistration, rules),
      cardRentalFee,
    };
  });
}

/** Sum of item fees and card rental fees, rounded to 2 decimals. */
export function computeEntryOrderTotal(items: PricedEntryOrderItem[]): number {
  return round2(items.reduce((total, item) => total + item.fee + (item.cardRentalFee ?? 0), 0));
}

/** Event prefix (or two-digit year) + eight random digits; retry DB collisions. */
export function generatePaymentReference(reference: Date, prefix?: string | null): string {
  const configuredPrefix = paymentReferencePrefixSchema.parse(prefix ?? '');
  const effectivePrefix =
    configuredPrefix || String(reference.getFullYear() % 100).padStart(2, '0');
  const random = crypto
    .randomInt(0, 10 ** PAYMENT_REFERENCE_RANDOM_LENGTH)
    .toString()
    .padStart(PAYMENT_REFERENCE_RANDOM_LENGTH, '0');
  return `${effectivePrefix}${random}`;
}

export function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

type EntryWithItems = {
  id: string;
  eventId: string;
  status: string;
  paid: boolean;
  paymentMethod: string | null;
  paymentReference: string;
  userId: number | null;
  payerDetails?: unknown;
  contactEmail: string;
  contactFirstname: string;
  contactLastname: string;
  promoCode?: string | null;
  promoPercent?: { toNumber(): number } | null;
  promoEligibleAmount?: { toNumber(): number } | null;
  promoDiscountAmount?: { toNumber(): number } | null;
  priceAdjustment?: { toNumber(): number } | null;
  priceAdjustmentReason?: string | null;
  totalAmount: { toNumber(): number };
  currency: string;
  paymentDueAt?: Date | null;
  createdAt: Date;
  items: Array<{
    id: number;
    classId: number;
    class?: { name: string } | null;
    firstname: string;
    lastname: string;
    registration: string | null;
    birthYear: number | null;
    organisation: string | null;
    license: string | null;
    note: string | null;
    card: number | null;
    cardRental: boolean;
    startTime: Date | null;
    fee: { toNumber(): number };
    cardRentalFee: { toNumber(): number } | null;
    competitorId: number | null;
    actionKey: string;
    previousValue: unknown;
  }>;
};

/** Map a Prisma entry (Decimal fields) to a plain JSON-safe shape. */
export function serializeEntryOrder(entry: EntryWithItems) {
  return {
    id: entry.id,
    eventId: entry.eventId,
    status: entry.status,
    paid: entry.paid,
    paymentMethod: entry.paymentMethod,
    paymentReference: entry.paymentReference,
    userId: entry.userId,
    payerDetails:
      entry.payerDetails == null ? null : billingDetailsSchema.parse(entry.payerDetails),
    contactEmail: entry.contactEmail,
    contactFirstname: entry.contactFirstname,
    contactLastname: entry.contactLastname,
    promoCode: entry.promoCode ?? null,
    promoPercent: entry.promoPercent?.toNumber() ?? null,
    promoEligibleAmount: entry.promoEligibleAmount?.toNumber() ?? null,
    promoDiscountAmount: entry.promoDiscountAmount?.toNumber() ?? null,
    priceAdjustment: entry.priceAdjustment?.toNumber() ?? null,
    priceAdjustmentReason: entry.priceAdjustmentReason ?? null,
    totalAmount: entry.totalAmount.toNumber(),
    currency: entry.currency,
    paymentDueAt: entry.paymentDueAt ?? null,
    createdAt: entry.createdAt,
    items: entry.items.map((item) => ({
      id: item.id,
      classId: item.classId,
      className: item.class?.name,
      firstname: item.firstname,
      lastname: item.lastname,
      registration: item.registration,
      birthYear: item.birthYear,
      organisation: item.organisation,
      license: item.license,
      note: item.note,
      card: item.card,
      cardRental: item.cardRental,
      startTime: item.startTime,
      fee: item.fee.toNumber(),
      cardRentalFee: item.cardRentalFee?.toNumber() ?? null,
      competitorId: item.competitorId,
      actionKey: item.actionKey as EntryItemActionKey,
      previousValue: item.previousValue as EntryItemPreviousValue | null,
    })),
  };
}

export type SerializedEntryOrder = ReturnType<typeof serializeEntryOrder>;

/** The public response returned directly after an order is created. */
export type CreatedEntryOrder = SerializedEntryOrder & {
  qrPayment?: QrPaymentInstruction;
  /** Present only for a custom payment-link order created in this response. */
  paymentUrl?: string;
  /** Read-only, time-limited access to the order detail without authentication. */
  detailAccessToken: string;
};

const entryInclude = {
  items: { include: { class: { select: { name: true } } } },
} as const;

export interface CreateEntryOrderContext {
  eventId: string;
  userId: number | null;
  /** Caller auth; required (event owner/admin) only when the input carries a priceAdjustment. */
  auth?: AuthzAuthContext | null;
  now?: Date;
  /** Browser language used only for a custom payment provider's URL variable. */
  paymentLinkLanguage?: string;
}

function entryOrderAccessExpiresAt(eventDate: Date, now: Date): Date {
  const afterEvent = new Date(eventDate);
  afterEvent.setUTCDate(afterEvent.getUTCDate() + 30);

  const minimumExpiry = new Date(now);
  minimumExpiry.setUTCDate(minimumExpiry.getUTCDate() + 1);

  return afterEvent > minimumExpiry ? afterEvent : minimumExpiry;
}

function resolvePaymentLinkLanguage(value: string | undefined): string {
  const match = value?.trim().match(/^[A-Za-z]{2,8}/);
  return match ? match[0].toLowerCase() : 'cs';
}

/** Load the current event snapshot and use the same pricing for quotes and creation. */
export async function priceCurrentEntryOrder(
  prisma: AppPrismaClient | Prisma.TransactionClient,
  eventId: string,
  input: Pick<CreateEntryOrderInput, 'items'>,
  now = new Date(),
  /** Event staff may enter competitors outside the public entry window. */
  options: { ignoreEntryWindow?: boolean } = {},
) {
  const classIds = [...new Set(input.items.map((item) => item.classId))];

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      name: true,
      date: true,
      timezone: true,
      location: true,
      discipline: true,
      entriesOpenAt: true,
      entriesCloseAt: true,
      defaultStartMode: true,
      ...START_LIST_EVENT_SELECT,
      vatPayer: true,
      vatRate: true,
      lateEntryFeePercent: true,
      registrationFeeDiscounts: true,
      currency: { select: { iso4217Alpha3: true } },
      ofeedPaymentAvailable: true,
      entryPaymentLifetimeHours: true,
      paymentReferencePrefix: true,
      bankAccountIban: true,
      bankAccountName: true,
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
      services: {
        where: { systemKey: 'CARD_RENTAL' },
        select: { active: true, price: true },
      },
      classes: {
        where: { id: { in: classIds } },
        select: {
          id: true,
          name: true,
          minAge: true,
          maxAge: true,
          maxNumberOfCompetitors: true,
          startMode: true,
          fee: true,
          lateEntryFeeDisabled: true,
          startSlotVacancies: { select: { startTime: true } },
          competitors: { select: { startTime: true } },
          entryItems: {
            where: {
              competitorId: null,
              entry: { status: { in: ACTIVE_UNPROCESSED_ENTRY_STATUSES } },
            },
            select: { startTime: true },
          },
          _count: {
            select: {
              competitors: true,
              entryItems: {
                where: {
                  competitorId: null,
                  entry: { status: { in: ACTIVE_UNPROCESSED_ENTRY_STATUSES } },
                },
              },
            },
          },
        },
      },
    },
  });

  if (!event) {
    throw new NotFoundError(`Event with ID ${eventId} does not exist in the database`);
  }
  if (isRelayDiscipline(event.discipline)) {
    throw new ValidationError('Online entries are only available for non-relay events.');
  }

  if (!options.ignoreEntryWindow) {
    const entriesConfigured = Boolean(event.entriesOpenAt || event.entriesCloseAt);
    if (!entriesConfigured) {
      throw new ConflictError(
        'Entries are not configured for this event.',
        'ENTRIES_NOT_CONFIGURED',
      );
    }
    if (event.entriesOpenAt && now < event.entriesOpenAt) {
      throw new ConflictError('Entries are not open yet.', 'ENTRIES_NOT_OPEN');
    }
    if (event.entriesCloseAt && now > event.entriesCloseAt) {
      throw new ConflictError('Entries are closed.', 'ENTRIES_CLOSED');
    }
  }

  const cardRentalService = event.services[0];
  const pricedItems = priceEntryOrderItems(
    input.items,
    event.classes.map((cls) => ({
      id: cls.id,
      name: cls.name,
      minAge: cls.minAge,
      maxAge: cls.maxAge,
      maxNumberOfCompetitors: cls.maxNumberOfCompetitors,
      startMode: cls.startMode,
      fee: cls.fee?.toNumber() ?? null,
      lateEntryFeeDisabled: cls.lateEntryFeeDisabled,
      competitorCount: cls._count.competitors,
      pendingEntryCount: cls._count.entryItems,
      slotStartTimes: availableSlotStartTimes(cls.startSlotVacancies, [
        ...(cls.entryItems ?? []),
        ...(cls.competitors ?? []),
      ]),
      startListPending: isStartListPending({
        effectiveStartMode: resolveEffectiveStartMode(cls.startMode, event.defaultStartMode),
        event,
        vacancyCount: cls.startSlotVacancies.length,
        timedCount: (cls.competitors ?? []).filter((competitor) => competitor.startTime).length,
      }),
    })),
    {
      now,
      entriesCloseAt: event.entriesCloseAt,
      lateEntryFeePercent: event.lateEntryFeePercent?.toNumber() ?? null,
      registrationFeeDiscounts: registrationFeeDiscountsSchema.parse(
        event.registrationFeeDiscounts ?? [],
      ),
      vatPayer: event.vatPayer,
      vatRate: event.vatRate?.toNumber() ?? null,
      defaultStartMode: event.defaultStartMode,
      cardRental: {
        enabled: cardRentalService?.active ?? false,
        price: cardRentalService?.price?.toNumber() ?? null,
      },
    },
  );

  return { event, pricedItems };
}

/**
 * Match the public registration lookup scope. Never trust a license supplied by
 * an entrant (including values left in older carts).
 */
export async function applyRegisteredLicenses(
  prisma: AppPrismaClient | Prisma.TransactionClient,
  items: PricedEntryOrderItem[],
  now: Date,
): Promise<void> {
  const registrations = [
    ...new Set(items.map((item) => normalizeRegistration(item.registration))),
  ].filter(Boolean);
  const registeredAthletes = registrations.length
    ? await prisma.registration.findMany({
        where: {
          source: 'ORIS',
          sport: 'OB',
          year: now.getFullYear(),
          registration: { in: registrations },
        },
        select: { registration: true, license: true },
      })
    : [];
  const licenseByRegistration = new Map(
    registeredAthletes.map((athlete) => [
      normalizeRegistration(athlete.registration),
      athlete.license,
    ]),
  );
  for (const item of items) {
    item.license = licenseByRegistration.get(normalizeRegistration(item.registration)) ?? null;
  }
}

/**
 * Create an entry order (Entry + EntryItems) for a non-relay event. Validates
 * the entry window, class capacity, age eligibility, start slot selection and
 * card rental availability; prices are computed server-side from the current
 * class fees. Competitors are NOT created here — that happens later in
 * {@link processEntryOrder} once the order is approved.
 */
export async function createEntryOrder(
  prisma: AppPrismaClient | Prisma.TransactionClient,
  context: CreateEntryOrderContext,
  input: CreateEntryOrderInput,
  transaction?: CreateTransaction,
): Promise<CreatedEntryOrder> {
  if (!transaction) {
    const effects: CreateTransaction['afterCommit'] = [];
    const result = await eventPunchTransaction(prisma as AppPrismaClient, context.eventId, (tx) => {
      effects.length = 0;
      return createEntryOrder(tx, context, input, { tx, afterCommit: effects });
    });
    for (const effect of effects) await effect();
    return result;
  }
  const { eventId, userId } = context;
  const now = context.now ?? new Date();

  // The create endpoint is public; only event staff may change the computed price.
  const priceAdjustment = input.priceAdjustment || null;
  let priceAdjustedById: number | null = null;
  if (input.priceAdjustment !== undefined) {
    const message = 'Price adjustment requires the event owner or an admin.';
    ({ userId: priceAdjustedById } = await ensureEventOwnerOrAdmin(prisma, context.auth, eventId, {
      unauthenticatedStatus: 403,
      unauthenticatedMessage: message,
      invalidBasicStatus: 403,
      invalidBasicMessage: message,
      forbiddenMessage: message,
    }));
  }

  const { event, pricedItems } = await priceCurrentEntryOrder(prisma, eventId, input, now);
  const { resolvePromoCode } = await import('./promo-code.service.js');
  const promo = input.promoCode ? await resolvePromoCode(prisma, eventId, input.promoCode) : null;
  const discount = computePromoDiscount(pricedItems, promo?.discountPercent.toNumber() ?? 0);
  if (promo && discount.eligibleAmount <= 0) throw new ValidationError('PROMO_NO_ELIGIBLE_ITEMS');
  const totalAmount = applyPriceAdjustment(discount.totalAmount, priceAdjustment);
  const paymentRequired = totalAmount > 0;
  const currency = event.currency.iso4217Alpha3;

  const selectedPaymentMethod = availablePaymentMethodsForEvent({
    ...event,
    bankAccountName: null,
  }).find((method) => method.type === input.paymentMethod);
  if (!selectedPaymentMethod) {
    throw new ValidationError('The selected payment method is not available for this event.');
  }

  await applyRegisteredLicenses(prisma, pricedItems, now);

  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const paymentReference = generatePaymentReference(now, event.paymentReferencePrefix);
    try {
      const qrPayment =
        paymentRequired && input.paymentMethod === 'QR_PAYMENT' && event.bankAccountIban
          ? createQrPaymentInstruction({
              bankAccountIban: event.bankAccountIban,
              bankAccountName: event.bankAccountName,
              amount: totalAmount,
              currency,
              paymentReference,
              message: `OFeed QR payment - ${input.contactLastname} ${input.contactFirstname}`,
            })
          : null;

      if (paymentRequired && input.paymentMethod === 'QR_PAYMENT' && !qrPayment) {
        throw new ValidationError('QR Payment requires a bank account.');
      }

      const paymentUrl =
        paymentRequired && input.paymentMethod === 'CUSTOM_PAYMENT_LINK'
          ? (() => {
              const template = event.paymentMethods.find(
                (method) => method.type === 'CUSTOM_PAYMENT_LINK',
              )?.paymentLinkTemplate;
              if (!template) {
                throw new ValidationError('Custom payment link is not available for this event.');
              }

              return replacePaymentLinkVariables(template, {
                amount: totalAmount.toFixed(2),
                currency,
                paymentReference,
                email: input.contactEmail,
                language: resolvePaymentLinkLanguage(context.paymentLinkLanguage),
              });
            })()
          : undefined;

      const entry = await prisma.entry.create({
        data: {
          eventId,
          status: 'RECEIVED',
          paid: !paymentRequired,
          paymentDueAt:
            input.paymentMethod !== 'CASH' && totalAmount > 0 && event.entryPaymentLifetimeHours
              ? new Date(now.getTime() + event.entryPaymentLifetimeHours * 3600000)
              : null,
          paymentMethod: input.paymentMethod,
          paymentReference,
          userId,
          ...(input.payerDetails == null
            ? {}
            : { payerDetails: billingDetailsSchema.parse(input.payerDetails) }),
          contactEmail: input.contactEmail,
          contactFirstname: input.contactFirstname,
          contactLastname: input.contactLastname,
          totalAmount,
          ...(promo
            ? {
                promoCodeId: promo.id,
                promoCode: promo.code,
                promoPercent: promo.discountPercent,
                promoEligibleAmount: discount.eligibleAmount,
                promoDiscountAmount: discount.discountAmount,
              }
            : {}),
          ...(priceAdjustment !== null
            ? {
                priceAdjustment,
                priceAdjustmentReason: input.priceAdjustmentReason,
                priceAdjustedById,
              }
            : {}),
          currency,
          items: {
            create: pricedItems.map((item) => ({
              registrationDiscountPercent: item.registrationDiscountPercent,
              allowPromoCode: item.allowPromoCode,
              classId: item.classId,
              firstname: item.firstname,
              lastname: item.lastname,
              registration: item.registration,
              birthYear: item.birthYear,
              organisation: item.organisation,
              license: item.license,
              note: item.note,
              card: item.card,
              cardRental: item.cardRental,
              startTime: item.startTime,
              fee: item.fee,
              cardRentalFee: item.cardRentalFee,
            })),
          },
          statusHistory: {
            create: paymentRequired
              ? { status: 'RECEIVED', changedById: userId }
              : [
                  { status: 'RECEIVED', changedById: userId },
                  { status: null, paymentState: true, changedById: userId },
                ],
          },
        },
        include: entryInclude,
      });
      await enqueueUserNotification(transaction.tx, eventId, {
        kind: 'ENTRY_ORDER_RECEIVED',
        entryId: entry.id,
        itemCount: pricedItems.length,
      });
      // A bank payment may have been reported before the order existed.
      await rematchEntryBankTransactions(prisma, entry.id);
      const serialized = serializeEntryOrder(entry);
      const detailAccessToken = createEntryOrderAccessToken(
        entry.id,
        entryOrderAccessExpiresAt(event.date, now),
      );
      // E-mail delivery is deliberately a non-blocking side effect: the persisted
      // entry remains valid even if Resend or template rendering is unavailable.
      const notify = async () => {
        // Organizer recipients are the staff holding `entries.read` right now,
        // not the historical creator (ADR 0034). Entrant mail is unaffected.
        const organizers = await resolveStaffRecipients(prisma, event.id, 'entries.read').catch(
          (error: unknown) => {
            logger.error('Failed to resolve organizer recipients', {
              eventId: event.id,
              error: error instanceof Error ? error.message : 'Unknown error',
            });
            return [];
          },
        );
        await notifyEntryOrderReceived(
          { ...serialized, detailAccessToken },
          { ...event, organizers },
          {
            method: input.paymentMethod,
            paymentUrl,
            qrPayment,
          },
        );
      };
      if (transaction)
        transaction.afterCommit.push(() => {
          void notify();
        });
      else void notify();
      const result: CreatedEntryOrder = {
        ...serialized,
        detailAccessToken,
        ...(paymentUrl ? { paymentUrl } : {}),
      };
      return qrPayment ? { ...result, qrPayment } : result;
    } catch (error) {
      if (isUniqueConstraintError(error) && attempt < maxAttempts) {
        continue;
      }
      throw error;
    }
  }

  // Unreachable: the loop either returns or rethrows on the last attempt.
  throw new ConflictError('Failed to generate a unique payment reference.');
}

/**
 * Public counters shown once entries are closed: submitted entry orders
 * (including requested changes) and changes recorded through OFeed
 * (protocol rows). Do not derive the first count from Competitor: it only
 * contains successfully propagated items and therefore is not an entry log.
 */
export async function getEventEntryStats(prisma: AppPrismaClient, eventId: string) {
  const [entriesCount, changesCount] = await Promise.all([
    prisma.entry.count({ where: { eventId } }),
    prisma.protocol.count({ where: { eventId } }),
  ]);
  return { entriesCount, changesCount };
}

/**
 * Order edit input. Price adjustment: undefined keeps the stored value (reapplied to
 * the recomputed total), null clears it, a number replaces it.
 */
export type UpdateEntryOrderInput = Omit<
  CreateEntryOrderInput,
  'priceAdjustment' | 'priceAdjustmentReason'
> & {
  entryId: string;
  priceAdjustment?: number | null;
  priceAdjustmentReason?: string | null;
};

/** Revalidates and reprices every mutable field of an existing order. */
export async function updateEntryOrderForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: UpdateEntryOrderInput,
): Promise<void> {
  const eventId = await findEntryEventId(prisma, input.entryId);
  await requireEventOwnerOrAdmin(prisma, auth, eventId);
  // Start-slot claims serialize on the event row (createEntryOrder, processing,
  // office desk); an edit that moves a slot must take the same lock first, then
  // the entry row, so a concurrent new order cannot claim the same time.
  await eventPunchTransaction(prisma, eventId, async (tx) => {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM Entry WHERE id = ${input.entryId} AND eventId = ${eventId} FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundError('Entry order not found for this event.');
    await updateEntryOrderInTransaction(tx, auth, input);
  });
}

async function updateEntryOrderInTransaction(
  prisma: Prisma.TransactionClient,
  auth: GraphQLAuthContext,
  input: UpdateEntryOrderInput,
): Promise<void> {
  const parsed = createEntryOrderInputSchema.safeParse({
    ...input,
    priceAdjustment: input.priceAdjustment ?? undefined,
    priceAdjustmentReason: input.priceAdjustmentReason ?? undefined,
  });
  if (!parsed.success) {
    throw new ValidationError('The submitted entry order is invalid.');
  }
  const entry = await prisma.entry.findUnique({
    where: { id: input.entryId },
    select: {
      id: true,
      eventId: true,
      status: true,
      currency: true,
      promoPercent: true,
      priceAdjustment: true,
      items: true,
    },
  });
  if (!entry) throw new NotFoundError(`Entry order ${input.entryId} does not exist.`);
  const { userId } = await requireEventOwnerOrAdmin(prisma, auth, entry.eventId);
  const identified = input.items.flatMap((item) =>
    item.entryItemId === undefined ? [] : [item.entryItemId],
  );
  if (
    new Set(identified).size !== identified.length ||
    identified.some((id) => !(entry.items ?? []).some((item) => item.id === id))
  ) {
    throw new ValidationError('Invalid existing entry item identity.');
  }

  if (TERMINAL_ENTRY_STATUSES.has(entry.status)) {
    throw new ConflictError('A terminal entry order can no longer be edited.');
  }

  const now = new Date();
  const classIds = [...new Set(input.items.map((item) => item.classId))];
  const event = await prisma.event.findUniqueOrThrow({
    where: { id: entry.eventId },
    select: {
      id: true,
      entriesOpenAt: true,
      entriesCloseAt: true,
      defaultStartMode: true,
      ...START_LIST_EVENT_SELECT,
      vatPayer: true,
      vatRate: true,
      lateEntryFeePercent: true,
      registrationFeeDiscounts: true,
      currency: { select: { iso4217Alpha3: true } },
      ofeedPaymentAvailable: true,
      bankAccountIban: true,
      bankAccountName: true,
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
      services: { where: { systemKey: 'CARD_RENTAL' }, select: { active: true, price: true } },
      classes: {
        where: { id: { in: classIds } },
        select: {
          id: true,
          name: true,
          minAge: true,
          maxAge: true,
          maxNumberOfCompetitors: true,
          startMode: true,
          fee: true,
          lateEntryFeeDisabled: true,
          startSlotVacancies: { select: { startTime: true } },
          competitors: { select: { startTime: true } },
          entryItems: {
            where: {
              competitorId: null,
              entryId: { not: entry.id },
              entry: { status: { in: ACTIVE_UNPROCESSED_ENTRY_STATUSES } },
            },
            select: { startTime: true },
          },
          _count: {
            select: {
              competitors: true,
              entryItems: {
                where: {
                  competitorId: null,
                  entryId: { not: entry.id },
                  entry: { status: { in: ACTIVE_UNPROCESSED_ENTRY_STATUSES } },
                },
              },
            },
          },
        },
      },
    },
  });
  // This mutation is restricted to an event owner or admin. Unlike public
  // order creation, staff must be able to correct an already submitted order
  // after the public entry window has closed.
  if (
    !availablePaymentMethodsForEvent({ ...event, bankAccountName: null }).some(
      (method) => method.type === input.paymentMethod,
    )
  ) {
    throw new ValidationError('The selected payment method is not available for this event.');
  }
  const cardRental = event.services[0];
  const items = priceEntryOrderItems(
    input.items,
    event.classes.map((cls) => ({
      id: cls.id,
      name: cls.name,
      minAge: cls.minAge,
      maxAge: cls.maxAge,
      maxNumberOfCompetitors: cls.maxNumberOfCompetitors,
      startMode: cls.startMode,
      fee: cls.fee?.toNumber() ?? null,
      lateEntryFeeDisabled: cls.lateEntryFeeDisabled,
      competitorCount: cls._count.competitors,
      pendingEntryCount: cls._count.entryItems,
      slotStartTimes: availableSlotStartTimes(cls.startSlotVacancies, [
        ...(cls.entryItems ?? []),
        ...(cls.competitors ?? []),
      ]),
      startListPending: isStartListPending({
        effectiveStartMode: resolveEffectiveStartMode(cls.startMode, event.defaultStartMode),
        event,
        vacancyCount: cls.startSlotVacancies.length,
        timedCount: (cls.competitors ?? []).filter((competitor) => competitor.startTime).length,
      }),
    })),
    {
      snapshots: new Map(
        (entry.items ?? [])
          .filter((item) => item.registrationDiscountPercent !== null)
          .map((item) => [
            item.id,
            {
              registration: item.registration,
              discountPercent: item.registrationDiscountPercent!.toNumber(),
              allowPromoCode: item.allowPromoCode,
            },
          ]),
      ),
      now,
      entriesCloseAt: event.entriesCloseAt,
      lateEntryFeePercent: event.lateEntryFeePercent?.toNumber() ?? null,
      registrationFeeDiscounts: registrationFeeDiscountsSchema.parse(
        event.registrationFeeDiscounts ?? [],
      ),
      vatPayer: event.vatPayer,
      vatRate: event.vatRate?.toNumber() ?? null,
      defaultStartMode: event.defaultStartMode,
      cardRental: {
        enabled: cardRental?.active ?? false,
        price: cardRental?.price?.toNumber() ?? null,
      },
    },
  );
  const discount = computePromoDiscount(items, entry.promoPercent?.toNumber() ?? 0);
  const keepAdjustment = input.priceAdjustment === undefined;
  const priceAdjustment = keepAdjustment
    ? entry.priceAdjustment?.toNumber() ?? null
    : parsed.data.priceAdjustment || null;
  const totalAmount = applyPriceAdjustment(discount.totalAmount, priceAdjustment);
  const hasPayments = await prisma.entryPayment.count({
    where: { eventId: entry.eventId, entryId: entry.id },
  });
  if (hasPayments && entry.currency !== event.currency.iso4217Alpha3) {
    throw new ConflictError('Cannot change the currency of an entry with payment receipts.');
  }
  await prisma.entry.update({
    where: { id: input.entryId },
    data: {
      ...(input.payerDetails === undefined
        ? {}
        : { payerDetails: parsed.data.payerDetails ?? PrismaValues.DbNull }),
      contactEmail: input.contactEmail,
      contactFirstname: input.contactFirstname,
      contactLastname: input.contactLastname,
      paymentMethod: input.paymentMethod,
      totalAmount,
      ...(keepAdjustment
        ? {}
        : {
            priceAdjustment,
            priceAdjustmentReason:
              priceAdjustment === null ? null : parsed.data.priceAdjustmentReason ?? null,
            priceAdjustedById: priceAdjustment === null ? null : userId,
          }),
      ...(entry.promoPercent
        ? {
            promoEligibleAmount: discount.eligibleAmount,
            promoDiscountAmount: discount.discountAmount,
          }
        : {}),
      currency: event.currency.iso4217Alpha3,
      items: { deleteMany: {}, create: items },
    },
  });
  await reconcileEntryPaymentState(prisma, entry.eventId, entry.id, userId);
  // A new total can turn an earlier unmatched bank transfer into an exact match.
  await rematchEntryBankTransactions(prisma, entry.id);
}

/** List all entry orders of an event, newest first. */
export async function listEventEntryOrders(prisma: AppPrismaClient, eventId: string) {
  const entries = await prisma.entry.findMany({
    where: { eventId },
    include: entryInclude,
    orderBy: { createdAt: 'desc' },
  });
  return entries.map(serializeEntryOrder);
}

/** Terminal statuses: once reached, an entry order can no longer change status or be edited. */
const TERMINAL_ENTRY_STATUSES: ReadonlySet<EntryStatus> = new Set([
  'PROCESSED',
  'REJECTED',
  'CANCELLED',
]);
const RENTAL_CARD_RELEASING_STATUSES: ReadonlySet<EntryStatus> = new Set(['REJECTED', 'CANCELLED']);

export interface UpdateEntryOrderStatusInput {
  eventId: string;
  entryId: string;
  status: EntryStatus;
  /** User performing the change (organizer/admin, or the entry's own creator when cancelling); recorded on the status history entry. */
  changedById?: number | null;
}

/** Update the order lifecycle status. Payment is tracked separately on Entry.paid. */
export async function updateEntryOrderStatus(
  prisma: AppPrismaClient,
  input: UpdateEntryOrderStatusInput,
): Promise<SerializedEntryOrder> {
  return eventPunchTransaction(prisma, input.eventId, (tx) =>
    updateEntryOrderStatusInTransaction(tx, input),
  );
}

export async function updateEntryOrderStatusInTransaction(
  prisma: Prisma.TransactionClient,
  input: UpdateEntryOrderStatusInput,
): Promise<SerializedEntryOrder> {
  if (input.status === 'PROCESSED') {
    throw new ValidationError('PROCESSED can only be reached via processEntryOrder.');
  }

  const entry = await prisma.entry.findFirst({
    where: { id: input.entryId, eventId: input.eventId },
    select: { id: true, status: true, items: { select: { card: true } } },
  });
  if (!entry) {
    throw new NotFoundError(`Entry order ${input.entryId} does not exist for this event.`);
  }
  if (TERMINAL_ENTRY_STATUSES.has(entry.status)) {
    throw new ConflictError('This entry order can no longer change status.');
  }

  if (input.status === 'APPROVED' && entry.items.some((item) => item.card === null)) {
    throw new ValidationError(
      'Cannot approve an entry order until every item has a card assigned.',
    );
  }

  const updated = await prisma.entry.update({
    where: { id: entry.id },
    data: {
      status: input.status,
      statusHistory: {
        create: { status: input.status, changedById: input.changedById ?? null },
      },
      ...(RENTAL_CARD_RELEASING_STATUSES.has(input.status)
        ? {
            // A rejected/cancelled order will not create a Competitor, so its
            // inventory reservation must be removed together with the status
            // transition. Keep cardRental true as the original request audit.
            items: {
              updateMany: {
                where: { cardRental: true, card: { not: null } },
                data: { card: null },
              },
            },
          }
        : {}),
    },
    include: entryInclude,
  });
  return serializeEntryOrder(updated);
}

export interface UpdateEntryOrderPaidInput {
  eventId: string;
  entryId: string;
  paid: boolean;
  /** Event owner/admin who recorded the payment change. */
  changedById?: number | null;
  deviceId?: string;
}

/** Settle CASH balances into receipts; retain legacy non-cash flags without changing lifecycle status. */
export async function updateEntryOrderPaid(
  prisma: AppPrismaClient,
  input: UpdateEntryOrderPaidInput,
): Promise<SerializedEntryOrder> {
  if (input.deviceId !== undefined && (!input.deviceId.trim() || input.deviceId.length > 191))
    throw new ValidationError('Invalid payment device ID.');
  return entryPaymentTransaction(prisma, input.eventId, input.entryId, async (tx) => {
    const receiptCount = await tx.entryPayment.count({
      where: { eventId: input.eventId, entryId: input.entryId },
    });
    if (!input.paid && receiptCount)
      throw new ConflictError('Paid status is managed by payment receipts for this entry.');
    const entry = await tx.entry.findFirst({
      where: { id: input.entryId, eventId: input.eventId },
      select: { id: true, paymentMethod: true, totalAmount: true, currency: true },
    });
    if (!entry)
      throw new NotFoundError(`Entry order ${input.entryId} does not exist for this event.`);
    if (input.paid && entry.paymentMethod === 'CASH') {
      const totals = await tx.entryPayment.aggregate({
        where: { eventId: input.eventId, entryId: input.entryId },
        _sum: { amount: true },
      });
      const remaining = entry.totalAmount.minus(totals._sum.amount ?? 0);
      if (remaining.greaterThan(0)) {
        if (!input.changedById)
          throw new ValidationError('An authenticated payment operator is required.');
        await createEntryPaymentInTransaction(tx, {
          eventId: input.eventId,
          entryId: input.entryId,
          clientPaymentId: crypto.randomUUID(),
          method: 'CASH',
          amount: remaining,
          currency: entry.currency,
          paidAt: new Date(),
          deviceId: input.deviceId?.trim() ?? 'server:entry-paid-update',
          operatorId: input.changedById,
        });
        return serializeEntryOrder(
          await tx.entry.findUniqueOrThrow({ where: { id: entry.id }, include: entryInclude }),
        );
      }
      if (receiptCount) {
        await reconcileEntryPaymentState(
          tx,
          input.eventId,
          input.entryId,
          input.changedById ?? null,
        );
        return serializeEntryOrder(
          await tx.entry.findUniqueOrThrow({ where: { id: entry.id }, include: entryInclude }),
        );
      }
    } else if (receiptCount)
      throw new ConflictError('Paid status is managed by payment receipts for this entry.');

    const updated = await tx.entry.update({
      where: { id: entry.id },
      data: {
        paid: input.paid,
        statusHistory: {
          create: {
            status: null,
            paymentState: input.paid,
            changedById: input.changedById ?? null,
          },
        },
      },
      include: entryInclude,
    });
    return serializeEntryOrder(updated);
  });
}

export interface ProcessEntryOrderInput {
  eventId: string;
  entryId: string;
  /** Event owner/admin performing the processing; used as protocol author. */
  userId: number;
}

/**
 * Propagate an approved entry order into `Competitor` rows. Each item goes
 * through the standard `storeCompetitor` flow (capacity re-check, start slot
 * consumption, organisation upsert, protocol records). The order is processed
 * under the event lock; each created competitor and item link commit together.
 * Already-linked items from legacy partial runs are skipped.
 */
export async function processEntryOrder(
  prisma: AppPrismaClient,
  input: ProcessEntryOrderInput,
): Promise<SerializedEntryOrder> {
  let effects: CreateTransaction['afterCommit'] = [];
  const result = await eventPunchTransaction(prisma, input.eventId, async (tx) => {
    effects = [];
    return processEntryOrderInTransaction(tx, input, { tx, afterCommit: effects }, prisma);
  });
  for (const effect of effects) await effect();
  return result;
}

async function processEntryOrderInTransaction(
  prisma: Prisma.TransactionClient,
  input: ProcessEntryOrderInput,
  transaction: CreateTransaction,
  appPrisma: AppPrismaClient,
): Promise<SerializedEntryOrder> {
  const entry = await prisma.entry.findFirst({
    where: { id: input.entryId, eventId: input.eventId },
    include: {
      items: true,
      event: {
        select: {
          settlementEnabled: true,
          id: true,
          name: true,
          date: true,
          timezone: true,
          location: true,
        },
      },
    },
  });
  if (!entry) {
    throw new NotFoundError(`Entry order ${input.entryId} does not exist for this event.`);
  }
  if (entry.status === 'PROCESSED') {
    throw new ConflictError('This entry order is already processed.');
  }
  if (entry.status !== 'APPROVED') {
    throw new ConflictError('Only approved entry orders can be processed.');
  }

  for (const item of entry.items) {
    if (item.competitorId !== null) {
      continue;
    }

    const stored = await storeCompetitor(
      input.eventId,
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
      },
      input.userId,
      'OFFICE',
      { ...transaction, reservationItemId: item.id },
    );

    await prisma.entryItem.update({
      where: { id: item.id },
      data: { competitorId: stored.competitor.id },
    });
  }

  const processed = await prisma.entry.update({
    where: { id: entry.id },
    data: {
      status: 'PROCESSED',
      statusHistory: {
        create: { status: 'PROCESSED', changedById: input.userId },
      },
    },
    include: entryInclude,
  });
  const serialized = serializeEntryOrder(processed);
  transaction.afterCommit.push(() => notifyProcessed(appPrisma, serialized, entry.event));
  return serialized;
}

const PROCESSED_NOTICE_EVENT_SELECT = {
  settlementEnabled: true,
  id: true,
  name: true,
  date: true,
  timezone: true,
  location: true,
} satisfies Prisma.EventSelect;
type ProcessedNoticeEvent = Prisma.EventGetPayload<{
  select: typeof PROCESSED_NOTICE_EVENT_SELECT;
}>;

/** E-mails the contact of a processed order, with the settlement when the event issues it. */
async function notifyProcessed(
  prisma: AppPrismaClient,
  order: SerializedEntryOrder,
  event: ProcessedNoticeEvent,
): Promise<void> {
  let settlement: Awaited<ReturnType<typeof generateEntrySettlement>> | null | undefined;
  if (event.settlementEnabled) {
    try {
      settlement = await generateEntrySettlement(prisma, event.id, order.id);
    } catch (error) {
      settlement = null;
      logger.error('Failed to generate entry settlement PDF', {
        action: 'entry-settlement-pdf',
        entryId: order.id,
        error,
      });
    }
  }
  void notifyEntryOrderProcessed(
    {
      ...order,
      detailAccessToken: createEntryOrderAccessToken(
        order.id,
        entryOrderAccessExpiresAt(event.date, new Date()),
      ),
    },
    event,
    ...(settlement === undefined ? [] : [settlement]),
  );
}

/** {@link notifyProcessed} for an order that the race office created as processed. */
export async function notifyProcessedEntryOrder(
  prisma: AppPrismaClient,
  eventId: string,
  entryId: string,
): Promise<void> {
  const entry = await prisma.entry.findFirstOrThrow({
    where: { id: entryId, eventId },
    include: { ...entryInclude, event: { select: PROCESSED_NOTICE_EVENT_SELECT } },
  });
  await notifyProcessed(prisma, serializeEntryOrder(entry), entry.event);
}

/**
 * Processing orders: the event owner or an administrator, and race office
 * staff with `entries.update` (ADR 0029).
 */
async function requireEntryProcessing(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  eventId: string,
): Promise<number> {
  try {
    const { userId } = await requireEventOwnerOrAdmin(prisma, auth, eventId);
    if (typeof userId === 'number') return userId;
  } catch (error) {
    if (!isAuthzError(error) || error.statusCode !== 403) throw error;
  }
  return (await requireEventPermission(prisma, auth, eventId, 'entries.update')).userId;
}

async function findEntryEventId(prisma: AppPrismaClient, entryId: string): Promise<string> {
  const entry = await prisma.entry.findUnique({
    where: { id: entryId },
    select: { eventId: true },
  });
  if (!entry) {
    throw new NotFoundError(`Entry order ${entryId} does not exist.`);
  }
  return entry.eventId;
}

export interface EntryOrderStatusUpdateForGraphQLInput {
  entryId: string;
  status: EntryStatus;
}

/**
 * GraphQL entry point for `updateEntryOrderStatus`: resolves the owning event
 * from the entry, authorises the caller (owner or admin), and rejects
 * PROCESSED — that transition is only reachable via `processEntryOrder`.
 *
 * Returns void by design: the GraphQL resolver re-fetches the entry itself
 * via `t.prismaField`'s `query` argument so the response honors whatever
 * fields/relations the client actually selected, with Decimal fields intact
 * for `EntryRef`'s field resolvers (unlike the REST-oriented
 * `SerializedEntryOrder` shape, which has already converted them to numbers).
 */
export async function entryOrderStatusUpdateForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: EntryOrderStatusUpdateForGraphQLInput,
): Promise<void> {
  if (input.status === 'PROCESSED') {
    throw new ValidationError('PROCESSED can only be reached via entryOrderProcess.');
  }

  const entry = await prisma.entry.findUnique({
    where: { id: input.entryId },
    select: { eventId: true, userId: true },
  });
  if (!entry) {
    throw new NotFoundError(`Entry order ${input.entryId} does not exist.`);
  }

  // CANCELLED is primarily a self-service action: the entry's own creator
  // may cancel it directly. Every other transition (including a CANCELLED
  // request from anyone else) requires event owner/admin authorization.
  const isSelfCancel =
    input.status === 'CANCELLED' &&
    auth.isAuthenticated &&
    typeof auth.userId === 'number' &&
    entry.userId !== null &&
    auth.userId === entry.userId;

  const changedById = isSelfCancel
    ? entry.userId
    : await requireEntryProcessing(prisma, auth, entry.eventId);

  await updateEntryOrderStatus(prisma, {
    eventId: entry.eventId,
    entryId: input.entryId,
    status: input.status,
    changedById,
  });
}

export interface EntryOrderPaidUpdateForGraphQLInput {
  entryId: string;
  paid: boolean;
  deviceId?: string;
}

export async function entryOrderPaidUpdateForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: EntryOrderPaidUpdateForGraphQLInput,
): Promise<void> {
  if (!auth?.isAuthenticated || !auth.userId) {
    throw new AuthzError('Unauthorized: No credentials provided', 401);
  }

  const entry = await prisma.entry.findUnique({
    where: { id: input.entryId },
    select: { eventId: true },
  });
  if (!entry) {
    throw new NotFoundError(`Entry order ${input.entryId} does not exist.`);
  }

  const { userId } = await requireEventOwnerOrAdmin(prisma, auth, entry.eventId);
  await updateEntryOrderPaid(prisma, {
    eventId: entry.eventId,
    entryId: input.entryId,
    paid: input.paid,
    deviceId: input.deviceId,
    changedById: userId,
  });
}

export interface EntryOrderProcessForGraphQLInput {
  entryId: string;
}

/**
 * GraphQL entry point for `processEntryOrder`: resolves the owning event,
 * authorises the caller, and uses the authz-resolved (DB-confirmed) userId as
 * the protocol author. Returns void — see {@link entryOrderStatusUpdateForGraphQL}.
 */
export async function entryOrderProcessForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: EntryOrderProcessForGraphQLInput,
): Promise<void> {
  const eventId = await findEntryEventId(prisma, input.entryId);
  const userId = await requireEntryProcessing(prisma, auth, eventId);

  await processEntryOrder(prisma, {
    eventId,
    entryId: input.entryId,
    userId,
  });
}

export interface AssignEntryItemRentalCardInput {
  entryItemId: number;
  cardNumber: number;
}

/**
 * Assigns (or reassigns) a physical rental chip number to an entry item
 * that requested chip rental. Validates the target card is part of the
 * event's rental inventory, active, not marked returned, and not already
 * locked by a `Competitor` or another pending `EntryItem` — see
 * `loadLockedCardNumbers` for the lock computation shared with the rental
 * inventory list. Reassigning away from a card frees it automatically,
 * since the lock is derived live from `EntryItem.card` rather than stored
 * separately.
 */
export async function assignEntryItemRentalCardForGraphQL(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  input: AssignEntryItemRentalCardInput,
): Promise<{ entryId: string }> {
  const item = await prisma.entryItem.findUnique({
    where: { id: input.entryItemId },
    select: {
      card: true,
      cardRental: true,
      entry: { select: { id: true, eventId: true, status: true } },
    },
  });

  if (!item) {
    throw new NotFoundError(`Entry item ${input.entryItemId} does not exist.`);
  }

  await requireEntryProcessing(prisma, auth, item.entry.eventId);

  if (!item.cardRental) {
    throw new ValidationError('This entry item did not request a rental chip.');
  }
  if (TERMINAL_ENTRY_STATUSES.has(item.entry.status)) {
    throw new ValidationError('Cannot assign a rental chip to this entry order anymore.');
  }

  if (item.card === input.cardNumber) {
    return { entryId: item.entry.id };
  }

  const rentalCard = await prisma.eventRentalCard.findUnique({
    where: {
      eventId_cardNumber: { eventId: item.entry.eventId, cardNumber: input.cardNumber },
    },
  });

  if (!rentalCard || !rentalCard.active || rentalCard.returned) {
    throw new ValidationError('This card is not available in the rental inventory.');
  }

  const lockedCardNumbers = await loadLockedCardNumbers(prisma, item.entry.eventId);
  if (lockedCardNumbers.has(input.cardNumber)) {
    throw new ValidationError('This card is already assigned to another competitor or entry.');
  }

  await prisma.entryItem.update({
    where: { id: input.entryItemId },
    data: { card: input.cardNumber },
  });

  return { entryId: item.entry.id };
}
