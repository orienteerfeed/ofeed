import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockGenerateSettlement = vi.hoisted(() => vi.fn());
vi.mock('../entry-settlement.service.js', () => ({
  generateEntrySettlement: mockGenerateSettlement,
}));
const mockStoreCompetitor = vi.hoisted(() => vi.fn());
const mockNotifyEntryOrderReceived = vi.hoisted(() => vi.fn());
const mockNotifyEntryOrderProcessed = vi.hoisted(() => vi.fn());
const mockRematchEntryBankTransactions = vi.hoisted(() => vi.fn());

vi.mock('../../event/event.service.js', () => ({
  storeCompetitor: mockStoreCompetitor,
}));

vi.mock('../../bank/bank-matching.js', () => ({
  rematchEntryBankTransactions: mockRematchEntryBankTransactions,
}));

vi.mock('../entry.email.js', () => ({
  notifyEntryOrderReceived: mockNotifyEntryOrderReceived,
  notifyEntryOrderProcessed: mockNotifyEntryOrderProcessed,
}));

import type { EntryOrderItemInput } from '@repo/shared';

import { ConflictError, NotFoundError, ValidationError } from '../../../exceptions/index.js';
import {
  computeEntryOrderTotal,
  createEntryOrder,
  generatePaymentReference,
  getEventEntryStats,
  priceEntryOrderItems,
  processEntryOrder,
  updateEntryOrderForGraphQL,
  type EntryOrderClassInfo,
  type EntryOrderPricingContext,
} from '../entry.service.js';
import { quoteEntryPromoCode } from '../promo-code.service.js';
import { hasEntryOrderAccess } from '../entry-public-access.js';

const NOW = new Date('2026-07-02T10:00:00.000Z');
const SLOT_A = new Date('2026-07-10T08:00:00.000Z');
const SLOT_B = new Date('2026-07-10T08:02:00.000Z');

function makeClass(overrides: Partial<EntryOrderClassInfo> = {}): EntryOrderClassInfo {
  return {
    id: 10,
    name: 'H21',
    minAge: null,
    maxAge: null,
    maxNumberOfCompetitors: 50,
    startMode: 'FreeStart',
    fee: 100,
    lateEntryFeeDisabled: false,
    competitorCount: 0,
    slotStartTimes: [],
    ...overrides,
  };
}

function makeContext(overrides: Partial<EntryOrderPricingContext> = {}): EntryOrderPricingContext {
  return {
    now: NOW,
    entriesCloseAt: new Date('2026-07-08T23:59:59.000Z'),
    lateEntryFeePercent: null,
    vatPayer: false,
    vatRate: null,
    defaultStartMode: 'StartList',
    cardRental: { enabled: true, price: 50 },
    ...overrides,
  };
}

function makeItem(overrides: Partial<EntryOrderItemInput> = {}): EntryOrderItemInput {
  return {
    classId: 10,
    firstname: 'Jan',
    lastname: 'Novak',
    registration: 'CHC9501',
    cardRental: false,
    card: 8123456,
    ...overrides,
  };
}

describe('getEventEntryStats', () => {
  it('counts submitted Entry records instead of propagated competitors', async () => {
    const prisma = {
      entry: { count: vi.fn().mockResolvedValue(7) },
      protocol: { count: vi.fn().mockResolvedValue(3) },
    };

    await expect(getEventEntryStats(prisma as never, 'event-1')).resolves.toEqual({
      entriesCount: 7,
      changesCount: 3,
    });

    expect(prisma.entry.count).toHaveBeenCalledWith({ where: { eventId: 'event-1' } });
    expect(prisma.protocol.count).toHaveBeenCalledWith({ where: { eventId: 'event-1' } });
  });
});

describe('priceEntryOrderItems', () => {
  it('discounts the surcharged fee and rental with the same percentage', () => {
    const [item] = priceEntryOrderItems(
      [makeItem({ cardRental: true })],
      [makeClass()],
      makeContext({
        lateEntryFeePercent: 50,
        registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 20 }],
      }),
    );
    expect(item.fee).toBe(120);
    expect(item.cardRentalFee).toBe(40);
    expect(computeEntryOrderTotal([item])).toBe(160);
  });

  it('makes both entry and rental free at 100 percent', () => {
    const [item] = priceEntryOrderItems(
      [makeItem({ cardRental: true })],
      [makeClass()],
      makeContext({
        registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 100 }],
      }),
    );
    expect(item.fee).toBe(0);
    expect(item.cardRentalFee).toBe(0);
    expect(computeEntryOrderTotal([item])).toBe(0);
  });

  it('prices a plain FreeStart item with the class fee', () => {
    const [priced] = priceEntryOrderItems([makeItem()], [makeClass()], makeContext());

    expect(priced).toMatchObject({
      classId: 10,
      firstname: 'Jan',
      lastname: 'Novak',
      registration: 'CHC9501',
      birthYear: 1995,
      card: 8123456,
      cardRental: false,
      startTime: null,
      fee: 100,
      cardRentalFee: null,
    });
  });

  it('rejects an unknown class', () => {
    expect(() =>
      priceEntryOrderItems([makeItem({ classId: 99 })], [makeClass()], makeContext()),
    ).toThrow(ValidationError);
  });

  it('rejects a full class', () => {
    const cls = makeClass({ maxNumberOfCompetitors: 10, competitorCount: 10 });
    expect(() => priceEntryOrderItems([makeItem()], [cls], makeContext())).toThrow(ConflictError);
  });

  it('counts earlier items of the same order against the remaining capacity', () => {
    const cls = makeClass({ maxNumberOfCompetitors: 10, competitorCount: 9 });
    expect(() => priceEntryOrderItems([makeItem(), makeItem()], [cls], makeContext())).toThrow(
      ConflictError,
    );
  });

  it('rejects a birth year outside the class limits', () => {
    // minAge 14 / maxAge 20 with reference year 2026 -> birth years 2006..2012.
    const cls = makeClass({ minAge: 14, maxAge: 20 });
    expect(() =>
      priceEntryOrderItems(
        [makeItem({ registration: undefined, birthYear: 1995 })],
        [cls],
        makeContext(),
      ),
    ).toThrow(/not allowed in class/);
  });

  it('derives the birth year from the registration for eligibility', () => {
    const cls = makeClass({ minAge: 14, maxAge: 40 }); // 1986..2012
    const [priced] = priceEntryOrderItems(
      [makeItem({ registration: 'CHC9501' })],
      [cls],
      makeContext(),
    );
    expect(priced.birthYear).toBe(1995);
  });

  it('rejects an age-restricted class when no birth year can be resolved', () => {
    const cls = makeClass({ minAge: 14 });
    const item = { ...makeItem(), registration: undefined, birthYear: undefined };
    expect(() => priceEntryOrderItems([item], [cls], makeContext())).toThrow(/age-restricted/);
  });

  it('requires a start time for slot-based start modes', () => {
    const cls = makeClass({ startMode: 'StartList', slotStartTimes: [SLOT_A] });
    expect(() => priceEntryOrderItems([makeItem()], [cls], makeContext())).toThrow(
      /start time selection is required/i,
    );
  });

  it('accepts a matching start slot and records it', () => {
    const cls = makeClass({ startMode: 'StartList', slotStartTimes: [SLOT_A, SLOT_B] });
    const [priced] = priceEntryOrderItems(
      [makeItem({ startTime: SLOT_A.toISOString() })],
      [cls],
      makeContext(),
    );
    expect(priced.startTime).toEqual(SLOT_A);
  });

  it('rejects a start time that has no vacancy', () => {
    const cls = makeClass({ startMode: 'StartList', slotStartTimes: [SLOT_A] });
    expect(() =>
      priceEntryOrderItems([makeItem({ startTime: SLOT_B.toISOString() })], [cls], makeContext()),
    ).toThrow(/not available/);
  });

  it('rejects two items claiming the same slot within one order', () => {
    const cls = makeClass({ startMode: 'StartList', slotStartTimes: [SLOT_A, SLOT_B] });
    const items = [
      makeItem({ startTime: SLOT_A.toISOString() }),
      makeItem({ startTime: SLOT_A.toISOString() }),
    ];
    expect(() => priceEntryOrderItems(items, [cls], makeContext())).toThrow(
      /already taken by another entry in this order/,
    );
  });

  it('falls back to the event default start mode when the class has none', () => {
    const cls = makeClass({ startMode: null, slotStartTimes: [SLOT_A] });
    // Event default is StartList -> slot required.
    expect(() => priceEntryOrderItems([makeItem()], [cls], makeContext())).toThrow(
      /start time selection is required/i,
    );
  });

  it('charges the card rental price as an extra item fee', () => {
    const [priced] = priceEntryOrderItems(
      [makeItem({ card: undefined, cardRental: true })],
      [makeClass()],
      makeContext(),
    );
    expect(priced.cardRentalFee).toBe(50);
  });

  it('treats a null card rental price as free', () => {
    const [priced] = priceEntryOrderItems(
      [makeItem({ card: undefined, cardRental: true })],
      [makeClass()],
      makeContext({ cardRental: { enabled: true, price: null } }),
    );
    expect(priced.cardRentalFee).toBe(0);
  });

  it('rejects card rental when the service is not enabled', () => {
    expect(() =>
      priceEntryOrderItems(
        [makeItem({ card: undefined, cardRental: true })],
        [makeClass()],
        makeContext({ cardRental: { enabled: false, price: null } }),
      ),
    ).toThrow(/Card rental is not available/);
  });

  it('applies the late entry surcharge after the deadline', () => {
    const [priced] = priceEntryOrderItems(
      [makeItem()],
      [makeClass()],
      makeContext({
        entriesCloseAt: new Date('2026-07-01T00:00:00.000Z'),
        lateEntryFeePercent: 50,
      }),
    );
    expect(priced.fee).toBe(150);
  });

  it('prices a class without a configured fee as 0', () => {
    const [priced] = priceEntryOrderItems([makeItem()], [makeClass({ fee: null })], makeContext());
    expect(priced.fee).toBe(0);
  });
});

describe('computeEntryOrderTotal', () => {
  it('sums fees and card rental fees', () => {
    const items = priceEntryOrderItems(
      [makeItem(), makeItem({ card: undefined, cardRental: true })],
      [makeClass()],
      makeContext(),
    );
    expect(computeEntryOrderTotal(items)).toBe(250);
  });
});

describe('generatePaymentReference', () => {
  it('produces a 10-digit numeric string prefixed with the two-digit year', () => {
    const reference = generatePaymentReference(NOW);
    expect(reference).toMatch(/^26\d{8}$/);
  });
});

describe('configured payment reference prefix', () => {
  it.each(['7', '07', '99', '0'])('uses prefix %s with eight random digits', (prefix) => {
    const reference = generatePaymentReference(NOW, prefix);
    expect(reference.startsWith(prefix)).toBe(true);
    expect(reference.slice(prefix.length)).toMatch(/^[0-9]{8}$/);
    expect(reference.length).toBeLessThanOrEqual(10);
  });
  it.each([null, undefined, ''])('keeps year fallback for %j', (prefix) => {
    expect(generatePaymentReference(NOW, prefix)).toMatch(/^26[0-9]{8}$/);
  });
  it.each(['123', 'ab'])('rejects invalid prefix %s defensively', (prefix) => {
    expect(() => generatePaymentReference(NOW, prefix)).toThrow();
  });
});

type PrismaStub = {
  $queryRaw: ReturnType<typeof vi.fn>;
  $transaction: ReturnType<typeof vi.fn>;
  user: { findUnique: ReturnType<typeof vi.fn>; findMany: ReturnType<typeof vi.fn> };
  event: { findUnique: ReturnType<typeof vi.fn> };
  userNotification: { createMany: ReturnType<typeof vi.fn> };
  registration: { findMany: ReturnType<typeof vi.fn> };
  entry: {
    create: ReturnType<typeof vi.fn>;
    findFirst: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  entryItem: { update: ReturnType<typeof vi.fn> };
};

function makePrismaStub(): PrismaStub {
  const prisma: PrismaStub = {
    $queryRaw: vi.fn().mockResolvedValue([{ deletedAt: null }]),
    $transaction: vi.fn(),
    user: {
      findUnique: vi.fn(),
      findMany: vi.fn().mockResolvedValue([{ id: 7, email: 'owner@example.test', firstname: 'Owner' }]),
    },
    event: { findUnique: vi.fn() },
    userNotification: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    registration: { findMany: vi.fn().mockResolvedValue([]) },
    entry: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
    entryItem: { update: vi.fn() },
  };
  prisma.$transaction.mockImplementation((callback) => callback(prisma));
  return prisma;
}

const decimal = (value: number) => ({ toNumber: () => value });

function makeEventRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 'event-1',
    date: new Date('2026-07-10T00:00:00.000Z'),
    discipline: 'MIDDLE',
    entriesOpenAt: new Date('2026-06-01T00:00:00.000Z'),
    entriesCloseAt: new Date('2026-07-08T23:59:59.000Z'),
    defaultStartMode: 'FreeStart',
    vatPayer: false,
    vatRate: null,
    lateEntryFeePercent: null,
    currency: { iso4217Alpha3: 'CZK' },
    ofeedPaymentAvailable: false,
    bankAccountIban: null,
    paymentMethods: [],
    services: [{ active: true, price: decimal(50) }],
    classes: [
      {
        id: 10,
        name: 'H21',
        minAge: null,
        maxAge: null,
        maxNumberOfCompetitors: 50,
        startMode: 'FreeStart',
        fee: decimal(100),
        lateEntryFeeDisabled: false,
        startSlotVacancies: [],
        _count: { competitors: 3 },
      },
    ],
    ...overrides,
  };
}

function makeStoredEntry(overrides: Record<string, unknown> = {}) {
  return {
    id: 'entry-1',
    eventId: 'event-1',
    status: 'RECEIVED',
    paid: false,
    paymentMethod: 'CASH',
    paymentReference: '2612345678',
    userId: null,
    contactEmail: 'jan@example.com',
    contactFirstname: 'Jan',
    contactLastname: 'Novak',
    totalAmount: decimal(100),
    currency: 'CZK',
    createdAt: NOW,
    items: [
      {
        id: 1,
        classId: 10,
        class: { name: 'H21' },
        firstname: 'Jan',
        lastname: 'Novak',
        registration: 'CHC9501',
        birthYear: 1995,
        organisation: null,
        license: null,
        note: null,
        card: 8123456,
        cardRental: false,
        startTime: null,
        fee: decimal(100),
        cardRentalFee: null,
        competitorId: null,
      },
    ],
    ...overrides,
  };
}

const ORDER_INPUT = {
  contactEmail: 'jan@example.com',
  contactFirstname: 'Jan',
  contactLastname: 'Novak',
  paymentMethod: 'CASH' as const,
  items: [makeItem()],
};

describe('createEntryOrder', () => {
  let prisma: PrismaStub;

  beforeEach(() => {
    prisma = makePrismaStub();
    mockNotifyEntryOrderReceived.mockReset();
  });

  const run = (
    context: { userId?: number | null; now?: Date; paymentLinkLanguage?: string } = {},
  ) =>
    createEntryOrder(
      prisma as never,
      {
        eventId: 'event-1',
        userId: context.userId ?? null,
        now: context.now ?? NOW,
        paymentLinkLanguage: context.paymentLinkLanguage,
      },
      ORDER_INPUT,
    );

  it('stores normalized optional payer details on new orders', async () => {
    const payer = {
      name: '  K.O.B. Choceň  ',
      street: 'Main 1',
      city: 'Choceň',
      postalCode: '56501',
      country: 'CZ',
    };
    prisma.event.findUnique.mockResolvedValue(makeEventRecord());
    prisma.entry.create.mockResolvedValue(
      makeStoredEntry({ payerDetails: { ...payer, name: 'K.O.B. Choceň' } }),
    );
    const result = await createEntryOrder(
      prisma as never,
      { eventId: 'event-1', userId: null, now: NOW },
      { ...ORDER_INPUT, payerDetails: payer },
    );
    expect(prisma.entry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ payerDetails: { ...payer, name: 'K.O.B. Choceň' } }),
      }),
    );
    expect(result.payerDetails?.name).toBe('K.O.B. Choceň');
  });

  it('creates an order with server-side prices and a payment reference', async () => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({ name: 'Race', members: [{ userId: 7 }] }),
    );
    prisma.entry.create.mockResolvedValue(makeStoredEntry());

    const order = await run({ userId: 7 });

    expect(prisma.entry.create).toHaveBeenCalledTimes(1);
    expect(prisma.userNotification.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          userId: 7,
          kind: 'ENTRY_ORDER_RECEIVED',
          sourceKey: 'order:entry-1',
          itemCount: 1,
        }),
      ],
      skipDuplicates: true,
    });
    const createArgs = prisma.entry.create.mock.calls[0][0];
    expect(createArgs.data).toMatchObject({
      eventId: 'event-1',
      status: 'RECEIVED',
      userId: 7,
      contactEmail: 'jan@example.com',
      paymentMethod: 'CASH',
      totalAmount: 100,
      currency: 'CZK',
    });
    expect(createArgs.data.paymentReference).toMatch(/^26\d{8}$/);
    expect(createArgs.data.items.create).toHaveLength(1);
    expect(createArgs.data.items.create[0]).toMatchObject({
      classId: 10,
      birthYear: 1995,
      fee: 100,
    });

    expect(order).toMatchObject({
      id: 'entry-1',
      status: 'RECEIVED',
      paymentReference: '2612345678',
      totalAmount: 100,
      currency: 'CZK',
      detailAccessToken: expect.any(String),
    });
    expect(order.items[0]).toMatchObject({ className: 'H21', fee: 100 });
    await vi.waitFor(() =>
      expect(mockNotifyEntryOrderReceived).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'entry-1', contactEmail: 'jan@example.com' }),
        expect.objectContaining({
          id: 'event-1',
          organizers: [{ userId: 7, email: 'owner@example.test', firstname: 'Owner' }],
        }),
        expect.objectContaining({ method: 'CASH' }),
      ),
    );
  });

  it.each([
    { registration: ' chc9501 ', cached: 'A', supplied: 'C', expected: 'A' },
    { registration: 'CHC9501', cached: 'B', supplied: undefined, expected: 'B' },
    { registration: 'CHC9501', cached: null, supplied: 'C', expected: null },
    { registration: 'CHC9501', cached: undefined, supplied: 'C', expected: null },
    { registration: undefined, cached: undefined, supplied: 'C', expected: null },
  ])(
    'resolves license from registrations: %j',
    async ({ registration, cached, supplied, expected }) => {
      prisma.event.findUnique.mockResolvedValue(makeEventRecord());
      prisma.entry.create.mockResolvedValue(makeStoredEntry());
      prisma.registration.findMany.mockResolvedValue(
        cached === undefined ? [] : [{ registration: 'CHC9501', license: cached }],
      );

      await createEntryOrder(
        prisma as never,
        { eventId: 'event-1', userId: null, now: NOW },
        {
          ...ORDER_INPUT,
          items: [makeItem({ registration, birthYear: 1995, license: supplied })],
        },
      );

      if (registration) {
        expect(prisma.registration.findMany).toHaveBeenCalledWith({
          where: {
            source: 'ORIS',
            sport: 'OB',
            year: 2026,
            registration: { in: ['CHC9501'] },
          },
          select: { registration: true, license: true },
        });
      } else {
        expect(prisma.registration.findMany).not.toHaveBeenCalled();
      }
      expect(prisma.entry.create.mock.calls[0][0].data.items.create[0].license).toBe(expected);
    },
  );

  it('loads registration rules and stores the server-calculated discounted fee', async () => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({ registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 25 }] }),
    );
    prisma.entry.create.mockResolvedValue(makeStoredEntry());
    await run();
    const args = prisma.entry.create.mock.calls[0][0];
    expect(args.data.totalAmount).toBe(75);
    expect(args.data.items.create[0].fee).toBe(75);
  });

  it.each(['CASH', 'QR_PAYMENT', 'CUSTOM_PAYMENT_LINK', 'OFEED_PAYMENT'] as const)(
    'marks a fully discounted %s order paid without payment instructions or receipts',
    async (paymentMethod) => {
      prisma.event.findUnique.mockResolvedValue(
        makeEventRecord({
          registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 100 }],
          bankAccountIban: 'CZ6508000000192000145399',
          ofeedPaymentAvailable: true,
          entryPaymentLifetimeHours: 24,
          paymentMethods: [
            {
              type: paymentMethod,
              enabled: true,
              position: 0,
              displayName: 'Online payment',
              paymentLinkTemplate:
                'https://pay.example/?amount=#amount#&currency=#currency#&vs=#paymentreference#&email=#email#&lang=#language#',
            },
          ],
        }),
      );
      prisma.entry.create.mockResolvedValue(
        makeStoredEntry({
          paid: true,
          totalAmount: decimal(0),
          paymentMethod,
        }),
      );
      const order = await createEntryOrder(
        prisma as never,
        { eventId: 'event-1', userId: null, now: NOW },
        { ...ORDER_INPUT, paymentMethod, items: [makeItem({ cardRental: true, card: undefined })] },
      );
      const { data } = prisma.entry.create.mock.calls[0][0];
      expect(data).toMatchObject({
        paid: true,
        status: 'RECEIVED',
        totalAmount: 0,
        paymentDueAt: null,
        statusHistory: {
          create: [
            { status: 'RECEIVED', changedById: null },
            { status: null, paymentState: true, changedById: null },
          ],
        },
      });
      expect(data.items.create[0]).toMatchObject({ fee: 0, cardRentalFee: 0 });
      expect(data).not.toHaveProperty('payments');
      expect(order).toMatchObject({ paid: true, totalAmount: 0, status: 'RECEIVED' });
      expect(order.qrPayment).toBeUndefined();
      expect(order.paymentUrl).toBeUndefined();
      await vi.waitFor(() =>
        expect(mockNotifyEntryOrderReceived).toHaveBeenCalledWith(
          expect.objectContaining({ paid: true, totalAmount: 0 }),
          expect.anything(),
          { method: paymentMethod, qrPayment: null, paymentUrl: undefined },
        ),
      );
    },
  );

  it('marks an order in a free class paid without discounts', async () => {
    const event = makeEventRecord();
    prisma.event.findUnique.mockResolvedValue({
      ...event,
      classes: event.classes.map((cls) => ({ ...cls, fee: decimal(0) })),
    });
    prisma.entry.create.mockResolvedValue(makeStoredEntry({ paid: true, totalAmount: decimal(0) }));
    await run();
    expect(prisma.entry.create.mock.calls[0][0].data).toMatchObject({ paid: true, totalAmount: 0 });
  });

  it('marks an order paid when the staff adjustment reduces the final total to zero', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord({ members: [{ userId: 7 }] }));
    prisma.user.findUnique.mockResolvedValue({ role: 'USER' });
    prisma.entry.create.mockResolvedValue(makeStoredEntry({ paid: true, totalAmount: decimal(0) }));
    await createEntryOrder(
      prisma as never,
      {
        eventId: 'event-1',
        userId: 7,
        now: NOW,
        auth: { isAuthenticated: true, type: 'jwt', userId: 7 },
      },
      { ...ORDER_INPUT, priceAdjustment: -100, priceAdjustmentReason: 'Volunteer' },
    );
    expect(prisma.entry.create.mock.calls[0][0].data).toMatchObject({
      paid: true,
      totalAmount: 0,
      priceAdjustment: -100,
      paymentDueAt: null,
    });
  });

  it('marks an order paid when a promo code reduces the final total to zero', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord());
    Object.assign(prisma, {
      promoCode: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'promo-1',
          code: 'FREE',
          discountPercent: decimal(100),
          revokedAt: null,
        }),
      },
    });
    prisma.entry.create.mockResolvedValue(makeStoredEntry({ paid: true, totalAmount: decimal(0) }));
    await createEntryOrder(
      prisma as never,
      { eventId: 'event-1', userId: null, now: NOW },
      { ...ORDER_INPUT, promoCode: 'FREE' },
    );
    expect(prisma.entry.create.mock.calls[0][0].data).toMatchObject({
      paid: true,
      totalAmount: 0,
      promoDiscountAmount: 100,
      paymentDueAt: null,
    });
  });

  it('applies promo after registration discounts and records snapshots', async () => {
    const promo = { id: 'promo-1', code: 'SUMMER', discountPercent: decimal(20), revokedAt: null };
    Object.assign(prisma, { promoCode: { findUnique: vi.fn().mockResolvedValue(promo) } });
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({
        registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 25, allowPromoCode: true }],
      }),
    );
    prisma.entry.create.mockResolvedValue(makeStoredEntry());
    await createEntryOrder(
      prisma as never,
      { eventId: 'event-1', userId: null, now: NOW },
      { ...ORDER_INPUT, promoCode: 'summer' },
    );
    expect(prisma.entry.create.mock.calls[0][0].data).toMatchObject({
      totalAmount: 60,
      promoCodeId: 'promo-1',
      promoCode: 'SUMMER',
      promoEligibleAmount: 75,
      promoDiscountAmount: 15,
    });
    expect(prisma.entry.create.mock.calls[0][0].data.items.create[0]).toMatchObject({
      fee: 75,
      registrationDiscountPercent: 25,
      allowPromoCode: true,
    });
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({
        entriesCloseAt: null,
        registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 25, allowPromoCode: true }],
      }),
    );
    const quote = await quoteEntryPromoCode(
      prisma as never,
      'event-1',
      'summer',
      ORDER_INPUT.items,
    );
    expect(quote).toMatchObject({
      subtotal: 75,
      eligibleAmount: 75,
      discountAmount: 15,
      totalAmount: 60,
      currency: 'CZK',
    });
  });

  it.each([null, { revokedAt: NOW }])(
    'rejects invalid/revoked promo without creating an order',
    async (promo) => {
      Object.assign(prisma, { promoCode: { findUnique: vi.fn().mockResolvedValue(promo) } });
      prisma.event.findUnique.mockResolvedValue(makeEventRecord());
      await expect(
        createEntryOrder(
          prisma as never,
          { eventId: 'event-1', userId: null, now: NOW },
          { ...ORDER_INPUT, promoCode: 'SUMMER' },
        ),
      ).rejects.toThrow('PROMO_INVALID');
      expect(prisma.entry.create).not.toHaveBeenCalled();
    },
  );

  it('rejects promo when all registration-discounted items prohibit combining', async () => {
    Object.assign(prisma, {
      promoCode: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'p',
          code: 'SUMMER',
          discountPercent: decimal(20),
          revokedAt: null,
        }),
      },
    });
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({ registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 25 }] }),
    );
    await expect(
      createEntryOrder(
        prisma as never,
        { eventId: 'event-1', userId: null, now: NOW },
        { ...ORDER_INPUT, promoCode: 'SUMMER' },
      ),
    ).rejects.toThrow('PROMO_NO_ELIGIBLE_ITEMS');
    expect(prisma.entry.create).not.toHaveBeenCalled();
  });

  it('persists an optional note for an individual entry item', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord());
    prisma.entry.create.mockResolvedValue(
      makeStoredEntry({
        items: [{ ...makeStoredEntry().items[0], note: 'Bezlepková strava.' }],
      }),
    );

    const order = await createEntryOrder(
      prisma as never,
      { eventId: 'event-1', userId: null, now: NOW },
      { ...ORDER_INPUT, items: [{ ...ORDER_INPUT.items[0], note: '  Bezlepková strava.  ' }] },
    );

    expect(prisma.entry.create.mock.calls[0][0].data.items.create[0].note).toBe(
      'Bezlepková strava.',
    );
    expect(order.items[0].note).toBe('Bezlepková strava.');
  });

  it('uses the event prefix for cash orders too', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord({ paymentReferencePrefix: '81' }));
    prisma.entry.create.mockResolvedValue(makeStoredEntry());
    await run();
    expect(prisma.entry.create.mock.calls[0][0].data.paymentReference).toMatch(/^81[0-9]{8}$/);
  });

  it('returns a signed detail access token for a cash order', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord());
    prisma.entry.create.mockResolvedValue(makeStoredEntry());

    const order = await run();

    expect(order.detailAccessToken).toEqual(expect.any(String));
    expect(hasEntryOrderAccess(order.detailAccessToken!, order.id, NOW)).toBe(true);
    expect(mockRematchEntryBankTransactions).toHaveBeenCalledWith(expect.anything(), order.id);
  });

  it.each([
    ['CZ6508000000192000145399', 'CZ6508000000192000145399'],
    ['19-2000145399/0800', 'CZ6508000000192000145399'],
    ['2201340123/2010', 'CZ8020100000002201340123'],
  ])('returns QR Platba instructions with canonical IBAN for %s', async (account, iban) => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({
        bankAccountIban: account,
        bankAccountName: 'OK Chrudim',
        paymentReferencePrefix: '07',
        entryPaymentLifetimeHours: 48,
        paymentMethods: [
          {
            type: 'QR_PAYMENT',
            enabled: true,
            position: 0,
            displayName: null,
            paymentLinkTemplate: null,
          },
        ],
      }),
    );
    prisma.entry.create.mockResolvedValue(makeStoredEntry({ paymentMethod: 'QR_PAYMENT' }));

    const order = await createEntryOrder(
      prisma as never,
      { eventId: 'event-1', userId: null, now: NOW },
      { ...ORDER_INPUT, paymentMethod: 'QR_PAYMENT' },
    );

    const paymentReference = prisma.entry.create.mock.calls[0][0].data.paymentReference;
    expect(paymentReference).toMatch(/^07[0-9]{8}$/);
    expect(prisma.entry.create.mock.calls[0][0].data.paymentDueAt).toEqual(
      new Date(NOW.getTime() + 48 * 3600000),
    );
    expect(prisma.entry.create.mock.calls[0][0].data.paid).toBe(false);
    expect(order.qrPayment).toEqual({
      payload:
        `SPD*1.0*ACC:${iban}*AM:100.00*CC:CZK*X-VS:${paymentReference}` +
        '*X-KS:0308*MSG:OFeed QR payment - Novak Jan',
      bankAccountIban: iban,
      bankAccountName: 'OK Chrudim',
      amount: 100,
      currency: 'CZK',
      paymentReference,
      constantSymbol: '0308',
      recipientMessage: 'OFeed QR payment - Novak Jan',
    });
    expect(prisma.entry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.not.objectContaining({
          paymentAccountIban: expect.anything(),
          paymentAccountName: expect.anything(),
          paymentConstantSymbol: expect.anything(),
          paymentRecipientMessage: expect.anything(),
        }),
      }),
    );
  });

  it('returns a server-interpolated payment URL only for a custom payment link', async () => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({
        paymentMethods: [
          {
            type: 'CUSTOM_PAYMENT_LINK',
            enabled: true,
            position: 0,
            displayName: 'Online payment',
            paymentLinkTemplate:
              'https://pay.example/checkout?amount=#amount#&currency=#currency#&vs=#paymentreference#&email=#email#&lang=#language#',
          },
        ],
      }),
    );
    prisma.entry.create.mockResolvedValue(
      makeStoredEntry({ paymentMethod: 'CUSTOM_PAYMENT_LINK' }),
    );

    const order = await createEntryOrder(
      prisma as never,
      {
        eventId: 'event-1',
        userId: null,
        now: NOW,
        paymentLinkLanguage: 'en-US,en;q=0.9',
      },
      { ...ORDER_INPUT, paymentMethod: 'CUSTOM_PAYMENT_LINK' },
    );

    const paymentReference = prisma.entry.create.mock.calls[0][0].data.paymentReference;
    expect(order.paymentUrl).toBe(
      `https://pay.example/checkout?amount=100.00&currency=CZK&vs=${paymentReference}&email=jan%40example.com&lang=en`,
    );
    expect(order).not.toHaveProperty('paymentLinkTemplate');
  });

  it('rejects an unknown event', async () => {
    prisma.event.findUnique.mockResolvedValue(null);
    await expect(run()).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects a payment method that is not ready for the event', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord());

    await expect(
      createEntryOrder(
        prisma as never,
        { eventId: 'event-1', userId: null, now: NOW },
        { ...ORDER_INPUT, paymentMethod: 'OFEED_PAYMENT' },
      ),
    ).rejects.toThrow('selected payment method is not available');
    expect(prisma.entry.create).not.toHaveBeenCalled();
  });

  it('rejects relay events', async () => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord({ discipline: 'RELAY' }));
    await expect(run()).rejects.toThrow(/non-relay/);
  });

  it('rejects events without configured entries', async () => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({ entriesOpenAt: null, entriesCloseAt: null }),
    );
    await expect(run()).rejects.toThrow(/not configured/);
  });

  it('rejects orders before entries open', async () => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({ entriesOpenAt: new Date('2026-07-05T00:00:00.000Z') }),
    );
    await expect(run()).rejects.toThrow(/not open yet/);
  });

  it('rejects orders after entries close', async () => {
    prisma.event.findUnique.mockResolvedValue(
      makeEventRecord({ entriesCloseAt: new Date('2026-07-01T00:00:00.000Z') }),
    );
    await expect(run()).rejects.toThrow(/closed/);
  });

  it.each([null, '07'])('retries payment reference collisions with prefix %j', async (prefix) => {
    prisma.event.findUnique.mockResolvedValue(makeEventRecord({ paymentReferencePrefix: prefix }));
    prisma.entry.create
      .mockRejectedValueOnce({ code: 'P2002' })
      .mockResolvedValue(makeStoredEntry());

    const order = await run();

    expect(prisma.entry.create).toHaveBeenCalledTimes(2);
    for (const [args] of prisma.entry.create.mock.calls) {
      expect(args.data.paymentReference.startsWith(prefix ?? '26')).toBe(true);
      expect(args.data.paymentReference).toHaveLength(10);
    }
    expect(order.id).toBe('entry-1');
  });
});

describe('updateEntryOrderForGraphQL', () => {
  it('allows an event owner to correct an order after public entries close using current discounts', async () => {
    const prisma = makePrismaStub() as PrismaStub & {
      event: PrismaStub['event'] & { findUniqueOrThrow: ReturnType<typeof vi.fn> };
      entry: PrismaStub['entry'] & { findUnique: ReturnType<typeof vi.fn> };
    };
    Object.assign(prisma, {
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'entry-1' }]),
      $transaction: vi.fn(async (callback) => callback(prisma)),
      entryPayment: {
        count: vi.fn().mockResolvedValue(0),
        aggregate: vi.fn().mockResolvedValue({ _sum: { amount: null } }),
      },
    });
    prisma.entry.findUnique = vi.fn().mockResolvedValue({
      id: 'entry-1',
      eventId: 'event-1',
      status: 'RECEIVED',
      currency: 'CZK',
    });
    prisma.event.findUnique.mockResolvedValue({ id: 'event-1', members: [{ userId: 7 }] });
    prisma.user.findUnique.mockResolvedValue({ role: 'USER' });
    prisma.event.findUniqueOrThrow = vi.fn().mockResolvedValue(
      makeEventRecord({
        entriesCloseAt: new Date('2026-07-01T00:00:00.000Z'),
        registrationFeeDiscounts: [{ pattern: 'CHC*', discountPercent: 50 }],
        paymentMethods: [
          {
            type: 'CASH',
            enabled: true,
            position: 0,
            displayName: null,
            paymentLinkTemplate: null,
          },
        ],
      }),
    );

    await updateEntryOrderForGraphQL(
      prisma as never,
      { isAuthenticated: true, type: 'jwt', userId: 7 } as never,
      { entryId: 'entry-1', ...ORDER_INPUT },
    );

    expect(prisma.entry.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'entry-1' },
        data: expect.objectContaining({
          contactEmail: 'jan@example.com',
          paymentMethod: 'CASH',
          totalAmount: 50,
        }),
      }),
    );
    expect(mockRematchEntryBankTransactions).toHaveBeenCalledWith(prisma, 'entry-1');
    // Even after revocation, edits use the saved promo percentage and original registration rule.
    prisma.entry.findUnique.mockResolvedValue({
      id: 'entry-1',
      eventId: 'event-1',
      status: 'RECEIVED',
      currency: 'CZK',
      promoPercent: decimal(20),
      items: [
        {
          id: 123,
          registration: 'CHC9501',
          registrationDiscountPercent: decimal(25),
          allowPromoCode: true,
        },
      ],
    });
    await updateEntryOrderForGraphQL(
      prisma as never,
      { isAuthenticated: true, type: 'jwt', userId: 7 } as never,
      {
        entryId: 'entry-1',
        ...ORDER_INPUT,
        items: [{ ...ORDER_INPUT.items[0]!, entryItemId: 123 }],
      },
    );
    expect(prisma.entry.update.mock.calls.at(-1)![0].data).toMatchObject({
      totalAmount: 60,
      promoEligibleAmount: 75,
      promoDiscountAmount: 15,
    });
  });
});

describe('processEntryOrder', () => {
  let prisma: PrismaStub;

  beforeEach(() => {
    prisma = makePrismaStub();
    mockStoreCompetitor.mockReset();
    mockNotifyEntryOrderProcessed.mockReset();
  });

  const run = () =>
    processEntryOrder(prisma as never, {
      eventId: 'event-1',
      entryId: 'entry-1',
      userId: 42,
    });

  it('rejects a missing order', async () => {
    prisma.entry.findFirst.mockResolvedValue(null);
    await expect(run()).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejects an unapproved order', async () => {
    prisma.entry.findFirst.mockResolvedValue(makeStoredEntry({ status: 'RECEIVED' }));
    await expect(run()).rejects.toThrow(/Only approved/);
  });

  it('rejects an already processed order', async () => {
    prisma.entry.findFirst.mockResolvedValue(makeStoredEntry({ status: 'PROCESSED' }));
    await expect(run()).rejects.toThrow(/already processed/);
  });

  it('stores a competitor per item, links it, and marks the order processed', async () => {
    prisma.entry.findFirst.mockResolvedValue(
      makeStoredEntry({
        status: 'APPROVED',
        event: makeEventRecord(),
        items: [
          { ...makeStoredEntry().items[0], license: 'A', note: 'Potřebuji bezlepkovou stravu.' },
        ],
      }),
    );
    mockStoreCompetitor.mockResolvedValue({ message: 'ok', competitor: { id: 555 } });
    prisma.entry.update.mockResolvedValue(makeStoredEntry({ status: 'PROCESSED' }));

    const order = await run();

    expect(mockStoreCompetitor).toHaveBeenCalledTimes(1);
    expect(mockStoreCompetitor).toHaveBeenCalledWith(
      'event-1',
      expect.objectContaining({
        classId: 10,
        firstname: 'Jan',
        lastname: 'Novak',
        registration: 'CHC9501',
        note: 'Potřebuji bezlepkovou stravu.',
        license: 'A',
        card: 8123456,
      }),
      42,
      'OFFICE',
      expect.objectContaining({ tx: prisma, reservationItemId: 1 }),
    );
    expect(prisma.entryItem.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { competitorId: 555 },
    });
    expect(prisma.entry.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          status: 'PROCESSED',
          statusHistory: { create: { status: 'PROCESSED', changedById: 42 } },
        },
      }),
    );
    expect(order.status).toBe('PROCESSED');
    expect(mockNotifyEntryOrderProcessed).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'entry-1', status: 'PROCESSED' }),
      expect.objectContaining({ id: 'event-1' }),
    );
  });

  it.each([false, true])(
    'builds the enabled PDF after commit and keeps processing successful if generation fails=%s',
    async (fails) => {
      prisma.entry.findFirst.mockResolvedValue(
        makeStoredEntry({
          status: 'APPROVED',
          event: { ...makeEventRecord(), settlementEnabled: true },
        }),
      );
      prisma.entry.update.mockResolvedValue(makeStoredEntry({ status: 'PROCESSED' }));
      mockStoreCompetitor.mockResolvedValue({ competitor: { id: 555 } });
      const pdf = { filename: 'settlement.pdf', content: Buffer.from('%PDF-test') };
      if (fails) mockGenerateSettlement.mockRejectedValueOnce(new Error('PDF failed'));
      else mockGenerateSettlement.mockResolvedValueOnce(pdf);
      const order = await run();
      expect(order.status).toBe('PROCESSED');
      expect(mockGenerateSettlement).toHaveBeenCalledWith(prisma, 'event-1', 'entry-1');
      expect(mockNotifyEntryOrderProcessed).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'entry-1' }),
        expect.anything(),
        fails ? null : pdf,
      );
    },
  );

  it('skips items already linked to a competitor (idempotent retry)', async () => {
    const entry = makeStoredEntry({ status: 'APPROVED', event: makeEventRecord() }) as {
      items: Array<Record<string, unknown>>;
    };
    entry.items[0].competitorId = 900;
    prisma.entry.findFirst.mockResolvedValue(entry);
    prisma.entry.update.mockResolvedValue(makeStoredEntry({ status: 'PROCESSED' }));

    await run();

    expect(mockStoreCompetitor).not.toHaveBeenCalled();
    expect(prisma.entryItem.update).not.toHaveBeenCalled();
  });
});

describe('G19 exclusive start modes', () => {
  it.each(['MassStart', 'WaveStart', 'PursuitStart'] as const)(
    '%s allows two items with the same time without vacancies',
    (startMode) => {
      const items = priceEntryOrderItems(
        [
          makeItem({ startTime: SLOT_A.toISOString() }),
          makeItem({ startTime: SLOT_A.toISOString() }),
        ],
        [makeClass({ startMode })],
        makeContext(),
      );
      expect(items.map((item) => item.startTime)).toEqual([SLOT_A, SLOT_A]);
    },
  );

  it('identifies a taken last slot as SLOT_TAKEN', () => {
    expect(() =>
      priceEntryOrderItems(
        [makeItem({ startTime: SLOT_A.toISOString() })],
        [makeClass({ startMode: 'StartList', slotStartTimes: [], pendingEntryCount: 1 })],
        makeContext(),
      ),
    ).toThrow(expect.objectContaining({ statusCode: 409, errorCode: 'SLOT_TAKEN' }));
  });

  it('locks the event before reading availability even without an idempotency key', async () => {
    const prisma = makePrismaStub();
    prisma.event.findUnique.mockResolvedValue(makeEventRecord());
    prisma.entry.create.mockResolvedValue(makeStoredEntry());
    await createEntryOrder(
      prisma as never,
      { eventId: 'event-1', userId: null, now: NOW },
      ORDER_INPUT,
    );
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      prisma.event.findUnique.mock.invocationCallOrder[0],
    );
  });
});

vi.mock('../../favorites/favorites.notifications.js', () => ({
  captureFavoriteCompetitors: vi.fn().mockResolvedValue([]),
  enqueueFavoriteChanges: vi.fn(),
}));
