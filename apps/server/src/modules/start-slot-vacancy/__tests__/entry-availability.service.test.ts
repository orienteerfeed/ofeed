import { describe, expect, it, vi } from 'vitest';

import { listEventEntryAvailability } from '../start-slot-vacancy.service.js';

const DEADLINE = new Date('2026-06-10T23:59:59.000Z');

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    entriesOpenAt: new Date('2026-05-01T00:00:00.000Z'),
    entriesCloseAt: DEADLINE,
    defaultStartMode: 'StartList',
    vatPayer: false,
    vatRate: null,
    lateEntryFeePercent: null,
    currency: { iso4217Alpha3: 'CZK', name: 'Czech koruna' },
    services: [],
    classes: [],
    ...overrides,
  };
}

function makeClass(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    name: 'H21E',
    sex: 'M',
    minAge: null,
    maxAge: null,
    maxNumberOfCompetitors: 100,
    startMode: null,
    fee: null,
    lateEntryFeeDisabled: false,
    startSlotVacancies: [],
    entryItems: [],
    _count: { competitors: 0, entryItems: 0 },
    ...overrides,
  };
}

describe('listEventEntryAvailability', () => {
  it('returns null when event does not exist', async () => {
    const prisma = { event: { findUnique: vi.fn().mockResolvedValue(null) } };
    await expect(listEventEntryAvailability(prisma as never, 'missing-id')).resolves.toBeNull();
  });

  it('exposes registration discounts for public checkout estimates', async () => {
    const rules = [{ pattern: 'CHC*', discountPercent: 100 }];
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(makeEvent({ registrationFeeDiscounts: rules })),
      },
    };
    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result?.registrationFeeDiscounts).toEqual(rules);
  });

  it.each([
    ['OFEED', { startTimeRequired: false, availableCount: 90, isFull: false }],
    ['QUICKEVENT', { startTimeRequired: true, availableCount: 0, isFull: true }],
  ])('counts an undrawn class by the source %s', async (dataSource, expected) => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            dataSource,
            startListRevisions: [],
            classes: [makeClass({ _count: { competitors: 10, entryItems: 0 } })],
          }),
        ),
      },
    };
    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result?.classes[0]).toMatchObject({ startMode: 'StartList', slots: [], ...expected });
  });

  it('maps event-level metadata correctly', async () => {
    const prisma = {
      event: { findUnique: vi.fn().mockResolvedValue(makeEvent()) },
    };
    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result?.currency).toEqual({ code: 'CZK', name: 'Czech koruna' });
    expect(result?.vatPayer).toBe(false);
    expect(result?.defaultStartMode).toBe('StartList');
  });

  it('returns entry action availability and event add-ons', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            services: [
              {
                id: 1,
                systemKey: 'CARD_CHANGE',
                active: true,
                name: 'Stored card change',
                description: 'Stored description',
                price: { toNumber: () => 15 },
                maxQuantity: null,
              },
              {
                id: 2,
                systemKey: null,
                active: true,
                name: 'Parking',
                description: 'Nearby parking',
                price: { toNumber: () => 50 },
                maxQuantity: 20,
              },
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');

    expect(result?.entryActions).toEqual(
      expect.arrayContaining([
        { key: 'CARD_CHANGE', enabled: true, price: 15 },
        { key: 'NAME_CHANGE', enabled: false, price: null },
        { key: 'START_TIME_CHANGE', enabled: false, price: null },
      ]),
    );
    expect(result?.addOns).toEqual([
      {
        id: 2,
        enabled: true,
        name: 'Parking',
        description: 'Nearby parking',
        price: 50,
        maxQuantity: 20,
      },
    ]);
  });

  it('StartList class: availableCount = vacancyCount, slots populated', async () => {
    const slot1 = { id: 1, startTime: new Date('2026-06-15T08:00:00.000Z'), bibNumber: 10 };
    const slot2 = { id: 2, startTime: new Date('2026-06-15T08:02:00.000Z'), bibNumber: null };
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: null,
                startSlotVacancies: [slot1, slot2],
                _count: { competitors: 80 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    const cls = result!.classes[0];
    expect(cls.availableCount).toBe(2);
    expect(cls.isFull).toBe(false);
    expect(cls.slots).toEqual([slot1, slot2]);
    expect(cls.startMode).toBe('StartList');
    expect(cls.competitorCount).toBe(80);
  });

  it('FreeStart class: availableCount = max - competitorCount, slots empty', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: 'FreeStart',
                maxNumberOfCompetitors: 50,
                startSlotVacancies: [],
                _count: { competitors: 17 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    const cls = result!.classes[0];
    expect(cls.availableCount).toBe(33);
    expect(cls.slots).toEqual([]);
    expect(cls.startMode).toBe('FreeStart');
  });

  it('null max: no limit for FreeStart', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: 'FreeStart',
                maxNumberOfCompetitors: null,
                _count: { competitors: 5 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0].unlimited).toBe(true);
    expect(result!.classes[0].isFull).toBe(false);
  });

  it('null max: the vacant slots are the limit for StartSlot', async () => {
    const slot = { id: 1, startTime: new Date('2026-06-15T08:00:00.000Z'), bibNumber: null };
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: null,
                maxNumberOfCompetitors: null,
                startSlotVacancies: [slot],
                _count: { competitors: 10 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0].availableCount).toBe(1);
    expect(result!.classes[0].maxNumberOfCompetitors).toBe(11);
    expect(result!.classes[0].isFull).toBe(false);
  });

  it('StartSlot: maximum includes existing competitors and caps availableCount', async () => {
    const slots = Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      startTime: new Date(Date.UTC(2026, 5, 15, 8, i * 2)),
      bibNumber: null,
    }));
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: null,
                maxNumberOfCompetitors: 120,
                startSlotVacancies: slots,
                _count: { competitors: 105 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    const cls = result!.classes[0];
    expect(cls.maxNumberOfCompetitors).toBe(120); // min(120, 105 competitors + 25 slots)
    expect(cls.availableCount).toBe(15); // min(25 slots, 120-105=15 headroom)
  });

  it('StartSlot: maximum is limited by all available start-list positions', async () => {
    const slots = Array.from({ length: 5 }, (_, i) => ({
      id: i + 1,
      startTime: new Date(Date.UTC(2026, 5, 15, 8, i * 2)),
      bibNumber: null,
    }));
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: null,
                maxNumberOfCompetitors: 100,
                startSlotVacancies: slots,
                _count: { competitors: 10 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    const cls = result!.classes[0];
    expect(cls.maxNumberOfCompetitors).toBe(15); // min(100, 10 competitors + 5 slots)
    expect(cls.availableCount).toBe(5); // min(5 slots, 100-10=90 headroom)
  });

  it('FreeStart: maxNumberOfCompetitors = dbMax (slots ignored)', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: 'FreeStart',
                maxNumberOfCompetitors: 50,
                startSlotVacancies: [],
                _count: { competitors: 17 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0].maxNumberOfCompetitors).toBe(50);
  });

  it('subtracts active, unprocessed entry items from the available count', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startMode: 'FreeStart',
                maxNumberOfCompetitors: 50,
                _count: { competitors: 17, entryItems: 3 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0].availableCount).toBe(30);
    expect(result!.classes[0].competitorCount).toBe(20);
  });

  it('removes a start slot reserved by an active, unprocessed entry item', async () => {
    const reservedSlot = {
      id: 1,
      startTime: new Date('2026-06-15T08:00:00.000Z'),
      bibNumber: null,
    };
    const availableSlot = {
      id: 2,
      startTime: new Date('2026-06-15T08:02:00.000Z'),
      bibNumber: null,
    };
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                maxNumberOfCompetitors: 27,
                startSlotVacancies: [reservedSlot, availableSlot],
                entryItems: [{ startTime: reservedSlot.startTime }],
                _count: { competitors: 25, entryItems: 1 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');

    expect(result!.classes[0]).toMatchObject({
      maxNumberOfCompetitors: 27,
      competitorCount: 26,
      availableCount: 1,
      isFull: false,
      slots: [availableSlot],
    });
  });

  it('hides occupied times and deduplicates vacancies before computing capacity', async () => {
    const occupied = { id: 1, startTime: new Date('2026-06-15T08:00:00Z'), bibNumber: null };
    const free = { id: 2, startTime: new Date('2026-06-15T08:02:00Z'), bibNumber: null };
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            classes: [
              makeClass({
                startSlotVacancies: [occupied, free, { ...free, id: 3 }],
                competitors: [{ startTime: occupied.startTime }],
                _count: { competitors: 1, entryItems: 0 },
              }),
            ],
          }),
        ),
      },
    };
    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0]).toMatchObject({
      slots: [free],
      availableCount: 1,
      maxNumberOfCompetitors: 2,
    });
  });

  it('class inherits event defaultStartMode when startMode is null', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            defaultStartMode: 'MassStart',
            classes: [makeClass({ startMode: null })],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0].startMode).toBe('MassStart');
  });

  it('computes fee fields using computeClassFee', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(
          makeEvent({
            entriesCloseAt: DEADLINE,
            vatPayer: true,
            vatRate: { toNumber: () => 21 },
            lateEntryFeePercent: { toNumber: () => 50 },
            classes: [
              makeClass({
                fee: { toNumber: () => 242 },
              }),
            ],
          }),
        ),
      },
    };

    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    const cls = result!.classes[0];
    expect(cls.fee).toEqual({ amount: 363, net: 300, vat: 63 });
  });

  it('fee is null when no fee is configured on the class', async () => {
    const prisma = {
      event: {
        findUnique: vi.fn().mockResolvedValue(makeEvent({ classes: [makeClass({ fee: null })] })),
      },
    };
    const result = await listEventEntryAvailability(prisma as never, 'event-1');
    expect(result!.classes[0].fee).toBeNull();
  });

  it('calls prisma with the correct select shape', async () => {
    const prisma = {
      event: { findUnique: vi.fn().mockResolvedValue(makeEvent()) },
    };

    await listEventEntryAvailability(prisma as never, 'event-42');

    expect(prisma.event.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'event-42' },
      }),
    );
    const select = prisma.event.findUnique.mock.calls[0][0].select;
    expect(select.services).toBeDefined();
    expect(select.classes.select).toHaveProperty('startSlotVacancies');
    expect(select.classes.select.entryItems).toMatchObject({
      where: {
        competitorId: null,
        entry: { status: { in: ['RECEIVED', 'APPROVED'] } },
      },
      select: { startTime: true },
    });
    expect(select.classes.select).toHaveProperty('_count');
    expect(select.currency).toBeDefined();
  });
});
