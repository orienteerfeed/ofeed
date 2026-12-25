import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const settings = vi.hoisted(() => ({ url: process.env.START_LIST_TEST_DATABASE_URL }));
if (settings.url) {
  const url = new URL(settings.url);
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/^\/ofeed_start_list_test(?:_|$)/.test(url.pathname)
  ) {
    throw new Error('Start list tests require a disposable local ofeed_start_list_test database');
  }
}
vi.mock('../../../utils/context.js', async () => {
  const { createPrismaClient } = await import('../../../db/prisma-client.js');
  return {
    default: createPrismaClient(
      settings.url ?? 'mysql://root@127.0.0.1:13384/ofeed_start_list_test',
    ),
  };
});
vi.mock('../../../utils/subscriptionUtils.js', () => ({
  publishUpdatedCompetitor: vi.fn().mockResolvedValue(undefined),
  publishUpdatedCompetitors: vi.fn().mockResolvedValue(undefined),
}));

import client from '../../../utils/context.js';
import { publishUpdatedCompetitors } from '../../../utils/subscriptionUtils.js';
import { deleteAllEventData, updateCompetitor } from '../../event/event.service.js';
import {
  generateStartListRevision,
  getStartListRevision,
  lockStartListRevision,
  publishStartListRevision,
  updateStartListRevision,
} from '../start-list.service.js';

describe.skipIf(!settings.url)('start list revisions on disposable MariaDB', () => {
  const ZERO = new Date('2026-12-20T09:00:00Z');
  const at = (minutes: number) => new Date(ZERO.getTime() + minutes * 60_000);
  let eventId: string;
  let classId: number;
  let userId: number;
  let sportId: number;
  let currencyId: number;
  let auth: { isAuthenticated: true; type: 'jwt'; userId: number };

  beforeEach(async () => {
    userId = (
      await client.user.create({
        data: {
          email: `${randomUUID()}@start.invalid`,
          firstname: 'Start',
          lastname: 'Test',
          password: 'fixture-only',
        },
      })
    ).id;
    auth = { isAuthenticated: true, type: 'jwt', userId };
    sportId = (await client.sport.create({ data: { name: `start-${randomUUID()}` } })).id;
    currencyId = (
      await client.currency.create({
        data: { name: `Start fixture ${randomUUID()}`, iso4217Alpha3: 'ZZL' },
      })
    ).id;
    eventId = (
      await client.event.create({
        data: {
          name: 'Start fixture',
          date: ZERO,
          sportId,
          currencyId,
          createdById: userId,
          members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } },
          dataSource: 'OFEED',
          defaultStartMode: 'StartList',
        },
      })
    ).id;
    classId = (
      await client.class.create({ data: { eventId, name: 'H21', maxNumberOfCompetitors: 50 } })
    ).id;
    await client.competitor.createMany({
      data: [1, 2, 3, 4].map((index) => ({
        classId,
        firstname: 'Runner',
        lastname: String(index),
        registration: `TST950${index}`,
      })),
    });
    await client.startSlotVacancy.create({ data: { classId, startTime: at(-30) } });
  });

  afterEach(async () => {
    if (!eventId) return;
    await client.auditLog.deleteMany({ where: { eventId } });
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

  const draw = (seed = 'fixture') =>
    generateStartListRevision(client, auth, {
      eventId,
      seed,
      corridors: [{ id: 'A', name: 'Start' }],
      classes: [
        {
          classId,
          corridorId: 'A',
          intervalSeconds: 120,
          drawMethod: 'RANDOM',
          vacantSlotsAfter: 2,
        },
      ],
      firstBibNumber: 1,
    });
  const key = (detail: { revision: number; contentHash: string }) => ({
    eventId,
    revision: detail.revision,
    contentHash: detail.contentHash,
  });
  const runners = () => client.competitor.findMany({ where: { classId }, orderBy: { id: 'asc' } });
  const vacancies = async () =>
    (
      await client.startSlotVacancy.findMany({ where: { classId }, orderBy: { startTime: 'asc' } })
    ).map((slot) => slot.startTime);

  it('draws, edits, publishes and locks with the real schema', async () => {
    const drawn = await draw();
    expect(drawn).toMatchObject({ revision: 1, status: 'VALIDATED', inputChanged: false });
    const [first, second] = drawn.starts;
    const edited = await updateStartListRevision(client, auth, {
      ...key(drawn),
      changes: [
        { competitorId: first.competitorId, startTime: second.startTime },
        { competitorId: second.competitorId, startTime: first.startTime },
      ],
    });
    // The JSON columns keep the content and its hash.
    const reread = await getStartListRevision(client, auth, { eventId, revision: 1 });
    expect(reread.contentHash).toBe(edited.contentHash);
    expect(reread.inputChanged).toBe(false);

    await publishStartListRevision(client, auth, key(edited));
    const times = new Map((await runners()).map((row) => [row.id, row.startTime]));
    expect(times.get(first.competitorId)).toEqual(second.startTime);
    expect([...times.values()].sort((a, b) => Number(a) - Number(b))).toEqual([0, 2, 4, 6].map(at));
    expect(await vacancies()).toEqual([8, 10].map(at));
    expect(await client.protocol.count({ where: { eventId, type: 'start_time_change' } })).toBe(4);
    expect(publishUpdatedCompetitors).toHaveBeenCalledWith(classId);

    await lockStartListRevision(client, auth, { eventId, revision: 1 });
    await expect(
      updateCompetitor(eventId, first.competitorId, 'OFFICE', { startTime: at(8) }, userId),
    ).rejects.toMatchObject({ errorCode: 'START_LIST_LOCKED' });
    await updateCompetitor(eventId, first.competitorId, 'START', { startTime: at(8) }, userId);
    expect(await vacancies()).toEqual([second.startTime, at(10)]);
  });

  it('gives concurrent draws their own revision numbers', async () => {
    const drawn = await Promise.all(['a', 'b', 'c'].map((seed) => draw(seed)));
    expect(drawn.map((item) => item.revision).sort()).toEqual([1, 2, 3]);
  });

  it('publishes one of two concurrent publications of the same revision', async () => {
    const drawn = await draw();
    const results = await Promise.allSettled([
      publishStartListRevision(client, auth, key(drawn)),
      publishStartListRevision(client, auth, key(drawn)),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await client.protocol.count({ where: { eventId, type: 'start_time_change' } })).toBe(4);
  });

  it('refuses to move a competitor with a punch and rolls back', async () => {
    const drawn = await draw();
    const [runner] = await runners();
    await client.punch.create({
      data: { eventId, card: 1, controlCode: 31, punchTime: at(5), competitorId: runner.id },
    });
    await expect(publishStartListRevision(client, auth, key(drawn))).rejects.toMatchObject({
      errorCode: 'START_LIST_EVENT_STARTED',
    });
    expect((await runners()).every((row) => row.startTime === null)).toBe(true);
    expect(await vacancies()).toEqual([at(-30)]);
  });

  it('is removed with all event data', async () => {
    await draw();
    await deleteAllEventData(eventId, client);
    expect(await client.startListRevision.count({ where: { eventId } })).toBe(0);
  });
});
