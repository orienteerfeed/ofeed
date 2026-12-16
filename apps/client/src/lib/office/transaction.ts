import {
  applyRegistrationFeeDiscount,
  officeContactSchema,
  requiresStartTime,
  type EntryActionKey,
  type EntryAvailabilityClass,
  type EventEntryAvailability,
  type OfficeChangeInput,
  type OfficeContact,
  type OfficeEntryInput,
  type OfficeTransactionInput,
} from '@repo/shared';

/**
 * The transaction a customer is just arranging. It holds names, so it lives
 * only in the memory of the page (ADR 0029). Prices are estimates from the event
 * settings; the server computes the final ones.
 */
export interface CartEntry {
  kind: 'entry';
  key: string;
  name: string;
  classId: number;
  className: string;
  priceMinor: number;
  input: OfficeEntryInput;
}

export const CHANGE_KEYS = [
  'CLASS_CHANGE',
  'START_TIME_CHANGE',
  'CARD_CHANGE',
  'NAME_CHANGE',
] as const satisfies readonly EntryActionKey[];
export type ChangeKey = (typeof CHANGE_KEYS)[number];

export interface CartChange {
  kind: 'change';
  key: string;
  name: string;
  /** The class after the change. */
  classId: number;
  className: string;
  changes: { key: ChangeKey; value: string; priceMinor: number }[];
  priceMinor: number;
  input: OfficeChangeInput;
}

export type CartItem = CartEntry | CartChange;

const toMinor = (amount: number) => Math.round(amount * 100);
const iso = (value: string | number | Date) => new Date(value).toISOString();

/** Adds the item; a competitor keeps only the last change. */
export const addToCart = (
  cart: readonly CartItem[],
  item: CartItem
): CartItem[] => [...cart.filter(other => other.key !== item.key), item];

export const cartTotalMinor = (cart: readonly CartItem[]): number =>
  cart.reduce((sum, item) => sum + item.priceMinor, 0);

/** Free start times of the class that the transaction does not take yet. */
export function freeSlots(
  entryClass: EntryAvailabilityClass,
  cart: readonly CartItem[]
): string[] {
  // Start times repeat between classes, so only the same class blocks them.
  const taken = new Set(
    cart.flatMap(item =>
      item.classId === entryClass.id && item.input.startTime
        ? iso(item.input.startTime)
        : []
    )
  );
  return entryClass.slots
    .map(slot => iso(slot.startTime))
    .filter(time => !taken.has(time));
}

/** Places left in the class after the transaction; Infinity without a limit. */
export const freePlaces = (
  entryClass: EntryAvailabilityClass,
  cart: readonly CartItem[]
): number =>
  entryClass.unlimited
    ? Number.POSITIVE_INFINITY
    : Math.max(
        0,
        entryClass.availableCount -
          cart.filter(item => item.input.classId === entryClass.id).length
      );

/** A class that OFeed has not drawn: no start time, and the card can wait. */
export const isStartListPending = (entryClass: EntryAvailabilityClass) =>
  entryClass.startMode === 'StartList' && !requiresStartTime(entryClass);

export function actionPriceMinor(
  availability: EventEntryAvailability,
  key: EntryActionKey
): number | null {
  const action = availability.entryActions.find(item => item.key === key);
  return action?.enabled ? toMinor(action.price ?? 0) : null;
}

export function entryPriceMinor(
  availability: EventEntryAvailability,
  entryClass: EntryAvailabilityClass,
  registration: string,
  cardRental: boolean
): number {
  const discounted = (amount: number) =>
    applyRegistrationFeeDiscount(
      amount,
      registration.trim().toUpperCase(),
      availability.registrationFeeDiscounts
    );
  const rental = cardRental
    ? (actionPriceMinor(availability, 'CARD_RENTAL') ?? 0) / 100
    : 0;
  return (
    toMinor(discounted(entryClass.fee?.amount ?? 0)) +
    toMinor(discounted(rental))
  );
}

export type EntryWindow = 'OPEN' | 'NOT_CONFIGURED' | 'NOT_OPEN' | 'CLOSED';

/** The entry window of the event settings; it rules the desk too. */
export function entryWindow(
  availability: Pick<
    EventEntryAvailability,
    'entriesOpenAt' | 'entriesCloseAt'
  >,
  nowMs: number
): EntryWindow {
  const { entriesOpenAt, entriesCloseAt } = availability;
  if (!entriesOpenAt && !entriesCloseAt) return 'NOT_CONFIGURED';
  if (entriesOpenAt && nowMs < new Date(entriesOpenAt).getTime())
    return 'NOT_OPEN';
  if (entriesCloseAt && nowMs > new Date(entriesCloseAt).getTime())
    return 'CLOSED';
  return 'OPEN';
}

export interface TransactionOptions {
  eventId: string;
  cashdeskSessionClientId: string | null;
  contact: OfficeContact;
  feeWaived: boolean;
}

/** Request body without the request id, which depends on this body. */
export function toTransactionInput(
  cart: readonly CartItem[],
  { contact, ...options }: TransactionOptions
): Omit<OfficeTransactionInput, 'requestId'> {
  const { firstname, lastname, email } = officeContactSchema.parse(contact);
  const filled = {
    ...(firstname ? { firstname } : {}),
    ...(lastname ? { lastname } : {}),
    ...(email ? { email } : {}),
  };
  return {
    ...options,
    ...(Object.keys(filled).length > 0 ? { contact: filled } : {}),
    entries: cart.flatMap(item => (item.kind === 'entry' ? [item.input] : [])),
    changes: cart.flatMap(item => (item.kind === 'change' ? [item.input] : [])),
  };
}

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Every word of the query is in one of the values; accents do not matter. */
export function matchesQuery(
  query: string,
  values: readonly (string | number | null | undefined)[]
): boolean {
  const text = plain(values.filter(value => value != null).join(' '));
  return plain(query)
    .split(/\s+/)
    .every(word => text.includes(word));
}
