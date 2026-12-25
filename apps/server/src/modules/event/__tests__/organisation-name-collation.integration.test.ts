import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describe, it } from 'vitest';
import { createPrismaClient } from '../../../db/prisma-client.js';
import { upsertOrganisation } from '../organisation.helpers.js';

const url = process.env.ORGANISATION_TEST_DATABASE_URL;
if (
  url &&
  (!['localhost', '127.0.0.1', '::1'].includes(new URL(url).hostname) ||
    !/^\/ofeed_organisation_test(?:_|$)/.test(new URL(url).pathname))
) {
  throw new Error(
    'Organisation integration tests require a local ofeed_organisation_test database',
  );
}

describe.skipIf(!url)('organisation name collation on MariaDB', () => {
  it('keeps clubs that differ only by diacritics or case apart', async () => {
    const db = createPrismaClient(url);
    const rollback = new Error('ROLLBACK_SYNTHETIC_FIXTURES');
    try {
      await db
        .$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email: randomUUID() + '@organisation.invalid',
              firstname: 'Fixture',
              lastname: 'Owner',
              password: 'fixture',
            },
          });
          const sport = await tx.sport.create({ data: { name: 'org-' + randomUUID() } });
          const currency = await tx.currency.create({
            data: { name: 'Organisation fixture', iso4217Alpha3: 'ZZZ' },
          });
          const event = await tx.event.create({
            data: {
              sportId: sport.id,
              currencyId: currency.id,
              createdById: user.id,
              members: { create: { userId: user.id, roles: { create: { role: 'OWNER' } } } },
              name: 'Synthetic organisation fixture',
              date: new Date(),
            },
          });
          const eventId = event.id;

          const kotlarka = await upsertOrganisation(
            { eventId, name: 'Kotlarka', shortName: '019' },
            tx,
          );
          const kotlarkaAccented = await upsertOrganisation(
            { eventId, name: 'Kotlářka', shortName: '012' },
            tx,
          );
          const upper = await upsertOrganisation({ eventId, name: 'KOTLARKA' }, tx);
          const again = await upsertOrganisation(
            { eventId, name: 'Kotlářka', shortName: '012' },
            tx,
          );

          assert.notEqual(kotlarka, kotlarkaAccented);
          assert.notEqual(kotlarka, upper);
          assert.equal(again, kotlarkaAccented);
          const stored = await tx.organisation.findUnique({
            where: { id: kotlarkaAccented! },
            select: { name: true, shortName: true },
          });
          assert.deepEqual(stored, { name: 'Kotlářka', shortName: '012' });
          throw rollback;
        })
        .catch((error) => {
          if (error !== rollback) throw error;
        });
    } finally {
      await db.$disconnect();
    }
  });
});
