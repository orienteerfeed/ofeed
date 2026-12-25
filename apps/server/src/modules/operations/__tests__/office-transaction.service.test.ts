import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));
const competitors = vi.hoisted(() => ({ storeCompetitor: vi.fn(), updateCompetitor: vi.fn() }));
vi.mock('../../event/event.service.js', () => competitors);
const notifyProcessed = vi.hoisted(() => vi.fn());
vi.mock('../../entry/entry.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../entry/entry.service.js')>()),
  notifyProcessedEntryOrder: notifyProcessed,
}));
vi.mock('../../punch/punch-write.js', () => ({
  eventPunchTransaction: vi.fn(
    async (db: unknown, _eventId: string, operation: (tx: unknown) => unknown) => operation(db),
  ),
}));

import type { OfficeChangeInput, OfficeEntryInput, OfficeTransactionInput } from '@repo/shared';
import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { createOfficeTransaction } from '../office-transaction.service.js';

const auth: AuthzAuthContext = { isAuthenticated: true, type: 'jwt', userId: 7 };
const NOW = new Date('2026-12-16T08:00:00.000Z');
const SLOT = '2026-12-16T10:10:00.000Z';
const SESSION = '22222222-2222-4222-8222-222222222222';
const D = (value: string) => new Prisma.Decimal(value);

const entry = (overrides: Partial<OfficeEntryInput> = {}): OfficeEntryInput => ({
  classId: 3,
  firstname: ' Jana ',
  lastname: 'Nováková',
  registration: 'abc9551',
  card: 8_123_456,
  startTime: SLOT,
  ...overrides,
});

const entryClass = (overrides: Record<string, unknown> = {}) => ({
  id: 3,
  name: 'D21',
  minAge: null,
  maxAge: null,
  maxNumberOfCompetitors: 50,
  startMode: null,
  fee: D('100.00'),
  lateEntryFeeDisabled: false,
  startSlotVacancies: [{ startTime: new Date(SLOT) }],
  competitors: [],
  entryItems: [],
  _count: { competitors: 10, entryItems: 0 },
  ...overrides,
});

const method = (type: string, enabled = true, position = 0) => ({
  type,
  enabled,
  position,
  displayName: null,
  paymentLinkTemplate: null,
});

function database() {
  const stored = new Map<string, Record<string, unknown>>();
  const event = {
    id: 'e1',
    name: 'Podzimní žebříček',
    date: new Date('2026-12-16T09:00:00.000Z'),
    discipline: 'Middle',
    dataSource: 'QUICKEVENT' as string | null,
    startListRevisions: [] as { id: string }[],
    entriesOpenAt: new Date('2026-12-01T00:00:00.000Z') as Date | null,
    entriesCloseAt: new Date('2026-12-16T09:00:00.000Z') as Date | null,
    defaultStartMode: 'StartList',
    vatPayer: false,
    vatRate: null,
    lateEntryFeePercent: D('50'),
    registrationFeeDiscounts: [],
    currency: { iso4217Alpha3: 'CZK' },
    paymentReferencePrefix: null,
    ofeedPaymentAvailable: false,
    bankAccountIban: 'CZ6508000000192000145399' as string | null,
    bankAccountName: null,
    paymentMethods: [method('QR_PAYMENT'), method('CASH', true, 1)],
    services: [{ active: true, price: D('30.50') }],
    classes: [entryClass()],
  };
  const changed = {
    id: 11,
    classId: 3,
    firstname: 'Petr',
    lastname: 'Dvořák',
    registration: 'BRN9001',
    license: 'A',
    card: 8_000_001,
    startTime: new Date('2026-12-16T10:02:00.000Z'),
    status: 'Inactive',
    organisation: { name: 'SK Brno' },
    class: {
      name: 'H21',
      startMode: null,
      event: {
        date: event.date,
        defaultStartMode: 'StartList',
        services: [
          { systemKey: 'CARD_CHANGE', active: true, price: D('20') },
          { systemKey: 'CLASS_CHANGE', active: true, price: D('50') },
          { systemKey: 'START_TIME_CHANGE', active: true, price: null },
          { systemKey: 'NAME_CHANGE', active: false, price: null },
        ],
      },
    },
  };
  let order: Record<string, unknown> = {};
  return {
    stored,
    data: { event, changed },
    event: { findUnique: vi.fn(async () => event) },
    class: {
      findUnique: vi.fn(async () => ({
        event: { dataSource: event.dataSource, startListRevisions: event.startListRevisions },
        competitors: [],
        _count: { startSlotVacancies: event.classes[0]?.startSlotVacancies.length ?? 0 },
      })),
    },
    cashdeskSession: { findUnique: vi.fn().mockResolvedValue({ closedAt: null }) },
    competitor: {
      findFirst: vi.fn(async ({ where }: { where: { id?: number } }) =>
        where.id === 11 ? changed : null,
      ),
      findMany: vi.fn().mockResolvedValue([
        { id: 9, card: 9_000_001 },
        { id: 11, card: 8_000_001 },
      ]),
    },
    entryItem: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    eventRentalCard: { findMany: vi.fn().mockResolvedValue([{ cardNumber: 8_123_456 }]) },
    startSlotVacancy: {
      findUnique: vi.fn().mockResolvedValue({ bibNumber: 77, class: { eventId: 'e1' } }),
    },
    registration: {
      findMany: vi.fn().mockResolvedValue([{ registration: 'ABC9551', license: 'B' }]),
    },
    entry: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        order = data;
        return { id: 'en1', paymentReference: '2612345678' };
      }),
      findFirst: vi.fn(async () => ({
        paid: order.paid,
        currency: 'CZK',
        totalAmount: new Prisma.Decimal(Number(order.totalAmount)),
        paymentReference: '2612345678',
        payments: [],
        event,
      })),
    },
    idempotencyResponse: {
      deleteMany: vi.fn(),
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) => stored.get(where.id) ?? null,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        stored.set(String(data.id), data);
      }),
    },
  };
}

let db: ReturnType<typeof database>;
let permissions: Set<string>;
const run = (overrides: Partial<OfficeTransactionInput>) =>
  createOfficeTransaction(
    db as unknown as AppPrismaClient,
    auth,
    {
      eventId: 'e1',
      requestId: '11111111-1111-4111-8111-111111111111',
      cashdeskSessionClientId: SESSION,
      ...overrides,
    },
    NOW,
  );
const enter = (overrides?: Partial<OfficeEntryInput>) => run({ entries: [entry(overrides)] });
const change = (overrides: Partial<OfficeChangeInput>) =>
  run({ changes: [{ competitorId: 11, ...overrides }] });
const order = () =>
  db.entry.create.mock.calls[0]?.[0].data as Record<string, unknown> & {
    items: { create: Record<string, unknown>[] };
  };
const expectNothingWritten = () => {
  expect(competitors.storeCompetitor).not.toHaveBeenCalled();
  expect(competitors.updateCompetitor).not.toHaveBeenCalled();
  expect(db.entry.create).not.toHaveBeenCalled();
  expect(db.stored.size).toBe(0);
};

beforeEach(() => {
  vi.clearAllMocks();
  db = database();
  permissions = new Set(['entries.create', 'competitors.update', 'payments.read']);
  vi.mocked(requireEventPermission).mockImplementation(async (_db, _auth, _event, permission) => {
    if (permission !== 'competitors.read' && !permissions.has(permission))
      throw new AuthzError('Forbidden', 403);
    return { userId: 7, permissions } as never;
  });
  let id = 500;
  competitors.storeCompetitor.mockImplementation(async () => ({
    competitor: { id: (id += 1), startTime: new Date(SLOT) },
  }));
});

describe('entries', () => {
  it('enters several competitors with one order and its QR payment', async () => {
    const result = await run({
      entries: [
        entry({ cardRental: true }),
        entry({ registration: undefined, birthYear: 1995, card: 5, classId: 4 }),
      ],
      ...(db.data.event.classes.push(
        entryClass({ id: 4, name: 'H21', lateEntryFeeDisabled: true }),
      ) && {}),
    });
    expect(competitors.storeCompetitor).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({
        classId: 3,
        firstname: 'Jana',
        registration: 'ABC9551',
        license: 'B',
        bibNumber: 77,
        startTime: new Date(SLOT),
      }),
      7,
      'OFFICE',
      expect.objectContaining({ tx: db }),
    );
    expect(order()).toMatchObject({
      status: 'PROCESSED',
      paid: false,
      userId: null,
      contactEmail: '',
      contactLastname: 'Nováková',
      paymentMethod: 'QR_PAYMENT',
      // (100 + 50 % surcharge + card rental 30.50) + 100 without the surcharge
      totalAmount: 280.5,
    });
    expect(order().items.create).toMatchObject([
      { competitorId: 501, fee: 150, cardRentalFee: 30.5 },
      { competitorId: 502, fee: 100, cardRentalFee: null },
    ]);
    expect(result).toMatchObject({
      entryId: 'en1',
      competitorIds: [501, 502],
      currency: 'CZK',
      totalMinor: 28_050,
      qrPayment: { amount: 280.5, paymentReference: '2612345678' },
    });
    expect(result.qrPayment?.payload).not.toMatch(/Nov/);
    expect(notifyProcessed).not.toHaveBeenCalled();
  });

  it('keeps an optional contact and confirms by e-mail', async () => {
    await run({
      entries: [entry()],
      contact: { firstname: 'Eva', lastname: '', email: 'eva@example.test' },
    });
    expect(order()).toMatchObject({
      contactFirstname: 'Eva',
      contactLastname: 'Nováková',
      contactEmail: 'eva@example.test',
    });
    expect(notifyProcessed).toHaveBeenCalledWith(db, 'e1', 'en1');
  });

  it('returns the first result for a repeated request and stores no names', async () => {
    const first = await enter();
    expect(await enter()).toEqual(first);
    expect(competitors.storeCompetitor).toHaveBeenCalledTimes(1);
    expect(String([...db.stored.values()][0]?.body)).not.toMatch(/Jana|Nov|ABC9551/);
    await expect(enter({ lastname: 'Malá' })).rejects.toMatchObject({
      errorCode: 'REQUEST_ID_REUSED',
    });
  });

  it.each([
    ['CARD_TAKEN', { card: 9_000_001 }, () => undefined],
    [
      'COMPETITOR_ALREADY_ENTERED',
      {},
      () => db.entryItem.findFirst.mockResolvedValueOnce({ registration: 'ABC9551' }),
    ],
    [
      'RENTAL_CARD_UNAVAILABLE',
      { cardRental: true },
      () => db.eventRentalCard.findMany.mockResolvedValueOnce([]),
    ],
    ['SLOT_TAKEN', { startTime: '2026-12-16T10:12:00.000Z' }, () => undefined],
    ['CARD_REQUIRED', { card: undefined }, () => undefined],
    ['CLASS_FULL', {}, () => void (db.data.event.classes[0]!.maxNumberOfCompetitors = 10)],
    ['ENTRIES_CLOSED', {}, () => void (db.data.event.entriesCloseAt = new Date(0))],
    ['ENTRIES_NOT_OPEN', {}, () => void (db.data.event.entriesOpenAt = new Date('2027-01-01'))],
    [
      'ENTRIES_NOT_CONFIGURED',
      {},
      () => {
        db.data.event.entriesOpenAt = null;
        db.data.event.entriesCloseAt = null;
      },
    ],
  ])('refuses with %s and writes nothing', async (errorCode, overrides, arrange) => {
    arrange();
    await expect(enter(overrides)).rejects.toMatchObject({ errorCode });
    expectNothingWritten();
  });

  it('refuses the same card or registration twice in one transaction', async () => {
    await expect(
      run({ entries: [entry(), entry({ registration: 'ABC9552' })] }),
    ).rejects.toMatchObject({ errorCode: 'CARD_TAKEN' });
    await expect(run({ entries: [entry(), entry({ card: 5 })] })).rejects.toMatchObject({
      errorCode: 'COMPETITOR_ALREADY_ENTERED',
    });
    expectNothingWritten();
  });

  it('refuses invalid input and a missing permission before any transaction', async () => {
    await expect(enter({ registration: undefined })).rejects.toMatchObject({
      name: 'ValidationError',
    });
    await expect(run({})).rejects.toMatchObject({ name: 'ValidationError' });
    permissions.delete('entries.create');
    await expect(enter()).rejects.toMatchObject({ statusCode: 403 });
    expect(db.event.findUnique).not.toHaveBeenCalled();
  });
});

describe('before the start list is drawn', () => {
  beforeEach(() => {
    db.data.event.classes = [entryClass({ startSlotVacancies: [] })];
  });

  it.each(['OFEED', 'ORIS'])('enters without a start time and card with %s', async (source) => {
    db.data.event.dataSource = source;
    await enter({ startTime: undefined, card: undefined });
    expect(competitors.storeCompetitor.mock.calls[0]?.[1]).toMatchObject({
      classId: 3,
      card: undefined,
      startTime: undefined,
    });
    expect(order().items.create[0]).toMatchObject({ startTime: null, card: null });
  });

  it('still counts the places of the class', async () => {
    db.data.event.dataSource = 'OFEED';
    db.data.event.classes[0]!.maxNumberOfCompetitors = 10;
    await expect(enter({ startTime: undefined })).rejects.toMatchObject({
      errorCode: 'CLASS_FULL',
    });
  });

  it('takes everybody into a class without a limit', async () => {
    db.data.event.dataSource = 'OFEED';
    db.data.event.classes[0]!.maxNumberOfCompetitors = null;
    const { competitorIds } = await enter({ startTime: undefined, card: undefined });
    expect(competitorIds).toHaveLength(1);
  });

  it.each(['QUICKEVENT', 'MEOS', 'IOF_XML', null])(
    'refuses everybody when the data come from %s',
    async (source) => {
      db.data.event.dataSource = source;
      await expect(enter()).rejects.toMatchObject({ errorCode: 'SLOT_TAKEN' });
      expectNothingWritten();
    },
  );

  it('needs a free slot once OFeed published a start list', async () => {
    db.data.event.dataSource = 'OFEED';
    db.data.event.startListRevisions = [{ id: 'r1' }];
    await expect(enter()).rejects.toMatchObject({ errorCode: 'SLOT_TAKEN' });
  });
});

describe('cash desk', () => {
  it.each([
    ['missing', null, undefined],
    ['unknown', SESSION, null],
    ['closed', SESSION, { closedAt: NOW }],
  ])('refuses when the cash desk is %s', async (_, session, row) => {
    if (row !== undefined) db.cashdeskSession.findUnique.mockResolvedValue(row);
    await expect(
      run({ entries: [entry()], cashdeskSessionClientId: session }),
    ).rejects.toMatchObject({ errorCode: 'CASHDESK_NOT_OPEN' });
    expectNothingWritten();
  });

  it('is optional for the owner, who then takes QR payments only', async () => {
    permissions.add('cashdesk.optional');
    const result = await run({ entries: [entry()], cashdeskSessionClientId: null });
    expect(result.qrPayment).not.toBeNull();

    db = database();
    db.data.event.paymentMethods = [method('CASH')];
    await expect(run({ entries: [entry()], cashdeskSessionClientId: null })).rejects.toMatchObject({
      errorCode: 'PAYMENT_UNAVAILABLE',
    });
  });

  it('waives the fee only with the permission', async () => {
    const waived = { entries: [entry()], feeWaived: true };
    await expect(run(waived)).rejects.toMatchObject({ statusCode: 403 });
    permissions.add('cashdesk.optional');
    const result = await run({ ...waived, cashdeskSessionClientId: null });
    expect(result).toMatchObject({ totalMinor: 0, qrPayment: null });
    expect(order()).toMatchObject({
      paid: true,
      totalAmount: 0,
      priceAdjustment: -150,
      priceAdjustedById: 7,
      paymentMethod: null,
    });
  });

  it('follows the payment methods of the event', async () => {
    db.data.event.paymentMethods = [method('CASH'), method('QR_PAYMENT', false, 1)];
    const result = await enter();
    expect(result.qrPayment).toBeNull();
    expect(order().paymentMethod).toBe('CASH');
  });
});

describe('changes', () => {
  it('prices each changed field and keeps the previous values', async () => {
    const result = await change({ classId: 3, startTime: SLOT, card: 8_000_002 });
    expect(competitors.updateCompetitor).toHaveBeenCalledWith(
      'e1',
      11,
      'OFFICE',
      { card: 8_000_002, startTime: new Date(SLOT) },
      7,
      expect.objectContaining({ tx: db }),
    );
    expect(order().items.create).toMatchObject([
      {
        actionKey: 'START_TIME_CHANGE',
        fee: 0,
        previousValue: { startTime: '2026-12-16T10:02:00.000Z' },
        competitorId: 11,
      },
      { actionKey: 'CARD_CHANGE', fee: 20, previousValue: { card: 8_000_001 } },
    ]);
    expect(result.totalMinor).toBe(2_000);
  });

  it('moves to another class with one of its free start times', async () => {
    db.data.changed.classId = 2;
    await change({ classId: 3, startTime: SLOT });
    expect(competitors.updateCompetitor.mock.calls[0]?.[3]).toEqual({
      classId: 3,
      startTime: new Date(SLOT),
    });
    expect(order()).toMatchObject({ totalAmount: 50 });
    expect(order().items.create).toMatchObject([
      { actionKey: 'CLASS_CHANGE', classId: 3, previousValue: { className: 'H21' } },
    ]);
  });

  it('combines an entry and a change in one payment, also after the deadline of changes', async () => {
    const result = await run({
      entries: [entry()],
      changes: [{ competitorId: 11, card: 8_000_002 }],
    });
    expect(result).toMatchObject({ totalMinor: 17_000, competitorIds: [11, 501] });
    db.data.event.entriesCloseAt = new Date(0);
    await expect(
      run({
        requestId: '33333333-3333-4333-8333-333333333333',
        changes: [{ competitorId: 11, card: 8_000_003 }],
      }),
    ).resolves.toMatchObject({ totalMinor: 2_000 });
  });

  it.each([
    ['CHANGE_NOT_OFFERED', { firstname: 'Pavel' }, () => undefined],
    ['CARD_TAKEN', { card: 9_000_001 }, () => undefined],
    ['SLOT_TAKEN', { classId: 3 }, () => void (db.data.changed.classId = 2)],
    ['COMPETITOR_STARTED', { startTime: SLOT }, () => void (db.data.changed.status = 'Active')],
    ['COMPETITOR_NOT_FOUND', { competitorId: 12, card: 5 }, () => undefined],
  ])('refuses with %s', async (errorCode, overrides, arrange) => {
    arrange();
    const promise = expect(change(overrides)).rejects;
    if (errorCode === 'SLOT_TAKEN') {
      // No start time chosen in a class with a start list.
      await promise.toMatchObject({ name: 'ValidationError' });
    } else await promise.toMatchObject({ errorCode });
    expectNothingWritten();
  });

  it('needs competitors.update', async () => {
    permissions.delete('competitors.update');
    await expect(change({ card: 5 })).rejects.toMatchObject({ statusCode: 403 });
  });
});
