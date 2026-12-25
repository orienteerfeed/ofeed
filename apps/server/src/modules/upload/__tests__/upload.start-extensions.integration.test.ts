import { randomUUID } from 'node:crypto';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import db from '../../../db/prisma.js';
import type { AppBindings } from '../../../types/index.js';
import uploadRoutes from '../upload.routes.js';

vi.mock('../upload.xsd-cache.js', async () => {
  const { readFileSync } = await import('node:fs');
  const schema = readFileSync(
    new URL('../../../../../../docs/agent-context/IOF.xsd', import.meta.url),
    'utf8',
  );
  return { getXsdSchema: async () => schema };
});

describe.runIf(process.env.RUN_IOF_NAMESPACE_DB_TESTS === '1')('IOF XML namespace upload', () => {
  const app = new Hono<AppBindings>();
  const eventId = randomUUID();
  let userId: number;
  let sportId: number;
  let currencyId: number;
  let ownCurrency = false;

  app.use('*', async (c, next) => {
    c.set('prisma', db);
    c.set('authContext', { isAuthenticated: true, type: 'jwt', userId });
    await next();
  });
  app.route('/rest/v1/upload', uploadRoutes);

  beforeAll(async () => {
    userId = (
      await db.user.create({
        data: {
          email: `${eventId}@example.invalid`,
          firstname: 'IOF',
          lastname: 'Test',
          password: 'not-a-login',
        },
      })
    ).id;
    sportId = (await db.sport.create({ data: { name: eventId } })).id;
    const currency = await db.currency.findUnique({ where: { iso4217Alpha3: 'CZK' } });
    ownCurrency = !currency;
    currencyId =
      currency?.id ??
      (
        await db.currency.create({
          data: { iso4217Alpha3: 'CZK', name: 'Czech koruna' },
        })
      ).id;
    await db.event.create({
      data: {
        id: eventId,
        sportId,
        currencyId,
        createdById: userId,
        members: { create: { userId: userId, roles: { create: { role: 'OWNER' } } } },
        date: new Date(),
        name: 'OFEED namespace test',
      },
    });
  });

  afterAll(async () => {
    await db.class.deleteMany({ where: { eventId } });
    await db.event.deleteMany({ where: { id: eventId } });
    if (userId) await db.user.delete({ where: { id: userId } });
    if (sportId) await db.sport.delete({ where: { id: sportId } });
    if (ownCurrency && currencyId) await db.currency.delete({ where: { id: currencyId } });
    await db.$disconnect();
  });

  async function sendXml(xml: string) {
    const form = new FormData();
    form.set('eventId', eventId);
    form.set('file', new Blob([xml], { type: 'application/xml' }), 'iof.xml');
    return await app.request('/rest/v1/upload/iof', { method: 'POST', body: form });
  }

  it('accepts a legacy start list and canonical result list, keeping the omitted boundary', async () => {
    const legacy = await sendXml(`
      <StartList xmlns="http://www.orienteering.org/datastandard/3.0"
                 xmlns:qe="http://quickevent.cz/datastandard/extensions" iofVersion="3.0">
        <Event><Name>OFEED namespace test</Name></Event>
        <ClassStart><Class><Id>C10</Id><Name>H21</Name><Extensions>
          <qe:StartMode>FreeStart</qe:StartMode>
          <qe:StartWindow>
            <qe:StartTime>2026-12-03T08:00:00Z</qe:StartTime>
            <qe:EndTime>2026-12-03T10:00:00Z</qe:EndTime>
          </qe:StartWindow>
        </Extensions></Class></ClassStart>
      </StartList>`);
    expect(legacy.status, await legacy.clone().text()).toBe(200);
    const before = await db.class.findFirstOrThrow({ where: { eventId, externalId: 'C10' } });
    expect(before.startMode).toBe('FreeStart');

    const current = await sendXml(`
      <ResultList xmlns="http://www.orienteering.org/datastandard/3.0"
                  xmlns:x="https://ofeed.live/xml/extensions/1" iofVersion="3.0">
        <Event><Name>OFEED namespace test</Name></Event>
        <ClassResult><Class><Id>C10</Id><Name>H21</Name><Extensions>
          <x:StartMode>WaveStart</x:StartMode>
          <x:StartWindow><x:StartTime>2026-12-03T09:00:00Z</x:StartTime></x:StartWindow>
        </Extensions></Class></ClassResult>
      </ResultList>`);
    expect(current.status, await current.clone().text()).toBe(200);
    const after = await db.class.findUniqueOrThrow({ where: { id: before.id } });
    expect(after).toMatchObject({
      startMode: 'WaveStart',
      startWindowFrom: new Date('2026-12-03T09:00:00Z'),
      startWindowTo: new Date('2026-12-03T10:00:00Z'),
    });
    expect(await db.class.count({ where: { eventId } })).toBe(1);
  });
});
