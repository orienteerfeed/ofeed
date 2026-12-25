import { randomUUID } from 'node:crypto';
import { COMMAND_ENVELOPE_VERSION, getCommandDefinition, type CommandType } from '@repo/event-core';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const settings = vi.hoisted(() => ({ url: process.env.RACE_OFFICE_TEST_DATABASE_URL }));
if (settings.url) {
  const url = new URL(settings.url);
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/^\/ofeed_race_office_test(?:_|$)/.test(url.pathname)
  ) {
    throw new Error('Race office tests require a disposable local ofeed_race_office_test database');
  }
}
vi.mock('../../../utils/context.js', async () => {
  const { createPrismaClient } = await import('../../../db/prisma-client.js');
  return {
    default: createPrismaClient(
      settings.url ?? 'mysql://root@127.0.0.1:13385/ofeed_race_office_test',
    ),
  };
});
vi.mock('../../../utils/subscriptionUtils.js', () => ({
  publishUpdatedCompetitor: vi.fn().mockResolvedValue(undefined),
  publishUpdatedCompetitors: vi.fn().mockResolvedValue(undefined),
}));

import client from '../../../utils/context.js';
import { listCashdeskSessions } from '../cashdesk.service.js';
import {
  getEventCashdeskSettings,
  setEventCashdeskRefundLimit,
} from '../cashdesk-settings.service.js';
import { createOfficeTransaction } from '../office-transaction.service.js';
import { listOfficeCompetitors, listOfficeOrders, searchOffice } from '../office.service.js';
import { ingestCommands } from '../operations.service.js';

describe.skipIf(!settings.url)('race office desk on disposable MariaDB', () => {
  const START = new Date('2026-12-20T09:00:00Z');
  const at = (minutes: number) => new Date(START.getTime() + minutes * 60_000);
  let eventId: string;
  let classId: number;
  let userId: number;
  let sportId: number;
  let currencyId: number;
  let auth: { isAuthenticated: true; type: 'jwt'; userId: number };
  let sequence: number;

  beforeEach(async () => {
    sequence = 0;
    userId = (
      await client.user.create({
        data: {
          email: `${randomUUID()}@office.invalid`,
          firstname: 'Office',
          lastname: 'Test',
          password: 'fixture-only',
        },
      })
    ).id;
    auth = { isAuthenticated: true, type: 'jwt', userId };
    sportId = (await client.sport.create({ data: { name: `office-${randomUUID()}` } })).id;
    currencyId = (
      await client.currency.create({
        data: { name: `Office fixture ${randomUUID()}`, iso4217Alpha3: 'ZZO' },
      })
    ).id;
    eventId = (
      await client.event.create({
        data: {
          name: 'Office fixture',
          date: START,
          sportId,
          currencyId,
          createdById: userId,
          members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } },
          dataSource: 'OFEED',
          defaultStartMode: 'StartList',
          entriesOpenAt: new Date('2026-01-01T00:00:00Z'),
          entriesCloseAt: new Date('2099-01-01T00:00:00Z'),
          bankAccountIban: 'CZ6508000000192000145399',
          paymentMethods: {
            create: [
              { type: 'QR_PAYMENT', enabled: true, position: 0 },
              { type: 'CASH', enabled: true, position: 1 },
            ],
          },
        },
      })
    ).id;
    classId = (
      await client.class.create({
        data: { eventId, name: 'H21', maxNumberOfCompetitors: 50, fee: '350.00' },
      })
    ).id;
    await client.startSlotVacancy.createMany({
      data: [
        { classId, startTime: at(10), bibNumber: 41 },
        { classId, startTime: at(12) },
      ],
    });
  });

  afterEach(async () => {
    if (!eventId) return;
    await client.entryPayment.deleteMany({ where: { eventId } });
    await client.entry.deleteMany({ where: { eventId } });
    await client.protocol.deleteMany({ where: { eventId } });
    await client.competitor.deleteMany({ where: { class: { eventId } } });
    await client.class.deleteMany({ where: { eventId } });
    await client.event.delete({ where: { id: eventId } });
    await client.user.delete({ where: { id: userId } });
    await client.sport.delete({ where: { id: sportId } });
    await client.currency.delete({ where: { id: currencyId } });
  });
  afterAll(async () => {
    await client.$disconnect();
  });

  const enter = (
    overrides: Record<string, unknown> = {},
    requestId: string = randomUUID(),
    cashdeskSessionClientId: string | null = null,
  ) =>
    createOfficeTransaction(client, auth, {
      eventId,
      requestId,
      cashdeskSessionClientId,
      entries: [
        {
          classId,
          firstname: 'Jan',
          lastname: 'Pozdní',
          registration: 'TST9501',
          card: 8_123_456,
          startTime: at(10).toISOString(),
          ...overrides,
        },
      ],
    });
  const submit = async (commandType: CommandType, aggregateId: string, payload: unknown) => {
    sequence += 1;
    const result = await ingestCommands(client, auth, eventId, [
      {
        envelopeVersion: COMMAND_ENVELOPE_VERSION,
        commandId: randomUUID(),
        commandType,
        schemaVersion: 1,
        organizationId: null,
        eventId,
        actorId: userId,
        deviceId: 'desk-1',
        deviceSequence: sequence,
        aggregateType: getCommandDefinition(commandType)?.aggregateType,
        aggregateId,
        expectedAggregateVersion: null,
        createdAt: new Date().toISOString(),
        payload,
        authorizationGrantId: null,
        correlationId: randomUUID(),
        dependencies: [],
      },
    ]);
    return result.outcomes[0];
  };

  it('enters, replays and refuses with the real schema', async () => {
    const requestId = randomUUID();
    const entered = await enter({}, requestId);
    expect(entered).toMatchObject({ totalMinor: 35_000, qrPayment: { amount: 350 } });
    expect(await enter({}, requestId)).toEqual(entered);

    const competitor = await client.competitor.findUniqueOrThrow({
      where: { id: entered.competitorIds[0] },
    });
    expect(competitor).toMatchObject({ bibNumber: 41, card: 8_123_456, startTime: at(10) });
    expect(await client.startSlotVacancy.count({ where: { classId } })).toBe(1);
    expect(
      await client.protocol.findMany({ where: { eventId }, select: { type: true, origin: true } }),
    ).toEqual([{ type: 'competitor_create', origin: 'OFFICE' }]);

    const other = { registration: 'TST9502', startTime: at(12).toISOString() };
    await expect(enter()).rejects.toMatchObject({ errorCode: 'COMPETITOR_ALREADY_ENTERED' });
    await expect(enter(other)).rejects.toMatchObject({ errorCode: 'CARD_TAKEN' });
    await expect(
      enter({ ...other, card: 1234, startTime: at(10).toISOString() }),
    ).rejects.toMatchObject({ errorCode: 'SLOT_TAKEN' });
    expect(await client.entry.count({ where: { eventId } })).toBe(1);
  });

  it('lists everybody and the order, changes the start and opens the old slot', async () => {
    const { competitorIds } = await enter();
    const competitorId = competitorIds[0]!;
    await client.eventService.create({
      data: {
        eventId,
        systemKey: 'START_TIME_CHANGE',
        name: 'Start time change',
        active: true,
        price: '20.00',
      },
    });
    const changed = await createOfficeTransaction(client, auth, {
      eventId,
      requestId: randomUUID(),
      feeWaived: true,
      changes: [{ competitorId, startTime: at(12).toISOString() }],
    });
    expect(changed).toMatchObject({ totalMinor: 0, qrPayment: null });
    expect(await listOfficeCompetitors(client, auth, eventId)).toMatchObject([
      { id: competitorId, className: 'H21', startTime: at(12) },
    ]);
    expect(
      await client.startSlotVacancy.findMany({ where: { classId }, select: { startTime: true } }),
    ).toEqual([{ startTime: at(10) }]);
    const orders = await listOfficeOrders(client, auth, eventId);
    expect(orders).toMatchObject({ waiting: [], unpaid: [{ outstandingMinor: 35_000 }] });
    expect(orders.recent).toHaveLength(2);
  });

  it('enters without a start time until OFeed draws the class', async () => {
    await client.startSlotVacancy.deleteMany({ where: { classId } });
    const { competitorIds } = await enter({ startTime: undefined, card: undefined });
    expect(
      await client.competitor.findUniqueOrThrow({ where: { id: competitorIds[0] } }),
    ).toMatchObject({ startTime: null, card: null });
    await client.event.update({ where: { id: eventId }, data: { dataSource: 'QUICKEVENT' } });
    await expect(enter({ registration: 'TST9502', card: 5 })).rejects.toMatchObject({
      errorCode: 'SLOT_TAKEN',
    });
  });

  it('gives one slot to one of two desks', async () => {
    const results = await Promise.allSettled([
      enter(),
      enter({ registration: 'TST9502', card: 8_123_457 }),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await client.competitor.count({ where: { classId } })).toBe(1);
  });

  it('collects, returns the fee and closes the desk', async () => {
    const { entryId } = await enter();
    const sessionClientId = randomUUID();
    await submit('cashdesk.session.open', sessionClientId, {
      sessionClientId,
      currency: 'ZZO',
      openingMinor: 50_000,
    });
    const money = {
      entryId,
      method: 'CASH',
      amountMinor: 35_000,
      currency: 'ZZO',
      paidAtMs: Date.now(),
      cashdeskSessionClientId: sessionClientId,
    };
    const refund = { ...money, kind: 'REFUND', reason: 'Did not start' };
    expect(await submit('payment.compensate', entryId, refund)).toMatchObject({
      status: 'CONFLICT',
    });
    expect(await submit('payment.record', entryId, money)).toMatchObject({ status: 'APPLIED' });
    expect(
      await submit('payment.compensate', entryId, { ...refund, amountMinor: 20_000 }),
    ).toMatchObject({ status: 'APPLIED' });

    const entry = await client.entry.findUniqueOrThrow({
      where: { id: entryId },
      include: { payments: true },
    });
    expect(entry.totalAmount.toFixed(2)).toBe('150.00');
    expect(entry).toMatchObject({ paid: true, priceAdjustmentReason: 'Did not start' });
    expect(entry.payments.map((payment) => payment.amount.toFixed(2)).sort()).toEqual([
      '-200.00',
      '350.00',
    ]);

    expect(
      await submit('cashdesk.session.close', sessionClientId, {
        sessionClientId,
        closingMinor: 65_000,
        note: null,
        // The refused first refund was counted by the device too.
        paymentCount: 3,
      }),
    ).toMatchObject({ status: 'APPLIED' });
    expect((await listCashdeskSessions(client, auth, eventId))[0]).toMatchObject({
      cashMinor: 15_000,
      expectedMinor: 65_000,
      differenceMinor: 0,
    });
  });

  it('lets a cash desk operator return money up to the event limit', async () => {
    const { entryId } = await enter();
    const money = {
      entryId,
      method: 'QR',
      currency: 'ZZO',
      paidAtMs: Date.now(),
      cashdeskSessionClientId: null,
    };
    await submit('payment.record', entryId, { ...money, amountMinor: 35_000 });
    await setEventCashdeskRefundLimit(client, auth, { eventId, refundLimitMinor: 20_050 });
    // From here the user is a cash desk operator instead of the owner.
    await client.eventMember.deleteMany({ where: { eventId, userId } });
    await client.eventMember.create({
      data: { eventId, userId, roles: { create: { role: 'CASHDESK_OPERATOR' } } },
    });
    const refund = (amountMinor: number) =>
      submit('payment.compensate', entryId, {
        ...money,
        amountMinor,
        kind: 'REFUND',
        reason: 'Did not start',
      });
    expect(await refund(20_051)).toMatchObject({ status: 'REJECTED', code: 'FORBIDDEN' });
    expect(await refund(20_000)).toMatchObject({ status: 'APPLIED' });
    expect(await refund(51)).toMatchObject({ status: 'REJECTED', code: 'FORBIDDEN' });
    expect(await refund(50)).toMatchObject({ status: 'APPLIED' });
    await expect(
      setEventCashdeskRefundLimit(client, auth, { eventId, refundLimitMinor: 99_999 }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(await getEventCashdeskSettings(client, auth, eventId)).toMatchObject({
      refundLimitMinor: 20_050,
    });
  });
});
