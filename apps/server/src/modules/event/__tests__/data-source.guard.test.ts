import { describe, expect, it, vi } from 'vitest';

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { assertCompetitorExternalIdWrite } from '../data-source.guard.js';

interface Row {
  id: number;
  externalId: string | null;
}

function database(dataSource: string | null, competitors: Row[]) {
  return {
    event: { findUnique: vi.fn(async () => ({ dataSource })) },
    competitor: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: number } }) =>
          competitors.find((row) => row.id === where.id) ?? null,
      ),
      findFirst: vi.fn(
        async ({ where }: { where: { externalId: string; NOT?: { id: number } } }) =>
          competitors.find(
            (row) => row.externalId === where.externalId && row.id !== where.NOT?.id,
          ) ?? null,
      ),
    },
  };
}

const asDb = (db: ReturnType<typeof database>) => db as unknown as AppPrismaClient;

describe('assertCompetitorExternalIdWrite', () => {
  it('accepts a free id of the source system', async () => {
    const db = database('QUICKEVENT', [{ id: 1, externalId: '27' }]);
    await expect(
      assertCompetitorExternalIdWrite(asDb(db), 'e1', null, '28'),
    ).resolves.toBeUndefined();
    expect(db.competitor.findFirst).toHaveBeenCalledWith({
      where: { class: { eventId: 'e1' }, externalId: '28' },
      select: { id: true },
    });
  });

  it('refuses an id another competitor of the event has', async () => {
    const db = database('MEOS', [
      { id: 1, externalId: '27' },
      { id: 2, externalId: null },
    ]);
    await expect(assertCompetitorExternalIdWrite(asDb(db), 'e1', 2, ' 27 ')).rejects.toMatchObject({
      statusCode: 409,
      errorCode: 'EXTERNAL_ID_TAKEN',
    });
    // Re-saving the competitor's own id is fine.
    await expect(assertCompetitorExternalIdWrite(asDb(db), 'e1', 1, '27')).resolves.toBeUndefined();
  });

  it('refuses ids for OFeed and ORIS events', async () => {
    for (const source of ['OFEED', 'ORIS']) {
      await expect(
        assertCompetitorExternalIdWrite(asDb(database(source, [])), 'e1', null, '27'),
      ).rejects.toMatchObject({ statusCode: 409, errorCode: 'EXTERNAL_ID_NOT_ALLOWED' });
    }
  });

  it('skips the lookup when nothing is written and stays permissive without a source', async () => {
    const db = database('ORIS', []);
    await assertCompetitorExternalIdWrite(asDb(db), 'e1', 1, null);
    await assertCompetitorExternalIdWrite(asDb(db), 'e1', 1, '   ');
    expect(db.event.findUnique).not.toHaveBeenCalled();
    await expect(
      assertCompetitorExternalIdWrite(
        asDb(database(null, [{ id: 1, externalId: '27' }])),
        'e1',
        2,
        '27',
      ),
    ).resolves.toBeUndefined();
  });
});
