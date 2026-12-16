import type {
  EntryAvailabilityClass,
  EventEntryAvailability,
} from '@repo/shared';
import { describe, expect, it } from 'vitest';

import {
  addToCart,
  cartTotalMinor,
  entryPriceMinor,
  entryWindow,
  freePlaces,
  freeSlots,
  isStartListPending,
  matchesQuery,
  toTransactionInput,
  type CartChange,
  type CartEntry,
} from '@/lib/office/transaction';

const AT = (minute: number) =>
  `2026-12-16T09:${String(minute).padStart(2, '0')}:00.000Z`;

const d21 = {
  id: 3,
  name: 'D21',
  startMode: 'StartList',
  slots: [
    { id: 1, startTime: AT(10), bibNumber: null },
    { id: 2, startTime: AT(12), bibNumber: null },
  ],
  availableCount: 2,
  fee: { amount: 350, net: 350, vat: 0 },
} as unknown as EntryAvailabilityClass;

const availability = {
  registrationFeeDiscounts: [],
  entryActions: [{ key: 'CARD_RENTAL', enabled: true, price: 30 }],
  classes: [d21],
} as unknown as EventEntryAvailability;

const entry = (
  key: string,
  classId: number,
  startTime?: string
): CartEntry => ({
  kind: 'entry',
  key,
  name: 'Malá Petra',
  classId,
  className: 'D21',
  priceMinor: 35_000,
  input: {
    classId,
    firstname: 'Petra',
    lastname: 'Malá',
    cardRental: false,
    ...(startTime ? { startTime } : {}),
  },
});
const change = (classId?: number, startTime?: string): CartChange => ({
  kind: 'change',
  key: 'competitor-11',
  name: 'Nováková Jana',
  classId: classId ?? 3,
  className: 'D21',
  changes: [],
  priceMinor: 5_000,
  input: {
    competitorId: 11,
    ...(classId ? { classId } : {}),
    ...(startTime ? { startTime } : {}),
  },
});

describe('transaction cart', () => {
  it('keeps the last change of a competitor and adds up the prices', () => {
    const cart = addToCart(
      addToCart([entry('a', 3)], change(3)),
      change(undefined, AT(12))
    );
    expect(cart).toHaveLength(2);
    expect(cart[1]?.input.startTime).toBe(AT(12));
    expect(cartTotalMinor(cart)).toBe(40_000);
  });

  it('hides a start time only for the class that takes it', () => {
    expect(freeSlots(d21, [entry('a', 3, AT(10))])).toEqual([AT(12)]);
    expect(freeSlots(d21, [entry('a', 4, AT(10))])).toEqual([AT(10), AT(12)]);
    expect(freeSlots(d21, [change(undefined, AT(12))])).toEqual([AT(10)]);
  });

  it('takes a place for an entry and a class change, not for another start', () => {
    expect(freePlaces(d21, [entry('a', 3), change(3)])).toBe(0);
    expect(freePlaces(d21, [change(undefined, AT(12))])).toBe(2);
    expect(freePlaces({ ...d21, unlimited: true }, [entry('a', 3)])).toBe(
      Infinity
    );
    expect(
      freePlaces(
        d21,
        ['a', 'b', 'c'].map(key => entry(key, 3))
      )
    ).toBe(0);
  });

  it('adds the card rental to the fee', () => {
    expect(entryPriceMinor(availability, d21, '', false)).toBe(35_000);
    expect(entryPriceMinor(availability, d21, '', true)).toBe(38_000);
  });

  it('knows a class before the draw', () => {
    expect(isStartListPending(d21)).toBe(false);
    expect(isStartListPending({ ...d21, startTimeRequired: false })).toBe(true);
  });

  it('sends an empty contact as no contact', () => {
    const options = {
      eventId: 'race',
      cashdeskSessionClientId: null,
      feeWaived: false,
    };
    const body = toTransactionInput([entry('a', 3), change(3)], {
      ...options,
      contact: { firstname: ' ', email: '' },
    });
    expect(body).not.toHaveProperty('contact');
    expect(body.entries).toHaveLength(1);
    expect(body.changes).toEqual([{ competitorId: 11, classId: 3 }]);
    expect(
      toTransactionInput([], { ...options, contact: { email: ' a@b.cz ' } })
        .contact
    ).toEqual({ email: 'a@b.cz' });
  });
});

describe('entryWindow', () => {
  const now = Date.parse(AT(30));
  it.each([
    [null, null, 'NOT_CONFIGURED'],
    [AT(40), null, 'NOT_OPEN'],
    [AT(10), AT(20), 'CLOSED'],
    [AT(10), AT(40), 'OPEN'],
    [null, AT(40), 'OPEN'],
  ])('%s to %s is %s', (entriesOpenAt, entriesCloseAt, expected) => {
    expect(entryWindow({ entriesOpenAt, entriesCloseAt }, now)).toBe(expected);
  });
});

describe('matchesQuery', () => {
  it('ignores accents, case and the order of words', () => {
    const values = ['Dvořáková Jana', 'BRN9551', null, 8_123_456];
    expect(matchesQuery('jana DVORAK', values)).toBe(true);
    expect(matchesQuery('8123', values)).toBe(true);
    expect(matchesQuery('', values)).toBe(true);
    expect(matchesQuery('jana petr', values)).toBe(false);
  });
});
