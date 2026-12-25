import { describe, expect, it, vi } from 'vitest';

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import type { AuthzAuthContext } from '../../../utils/authz.js';

vi.mock('../../../utils/authz.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../utils/authz.js')>()),
  requireEventOwnerOrAdmin: vi.fn(),
}));

import { findRadioPunches } from '../punch-read.service.js';

const jwt = { isAuthenticated: true, type: 'jwt', userId: 1 } as unknown as AuthzAuthContext;

const receipt = (id: number, competitor: object | null) => ({
  id,
  deviceId: 'yaroc:dev-1',
  receivedAt: new Date('2026-06-14T08:00:01.000Z'),
  punch: {
    card: 2055123,
    controlCode: 31,
    punchTime: new Date('2026-06-14T08:00:00.000Z'),
    superseded: false,
    competitor,
  },
});

function database(receipts: unknown[]) {
  const findMany = vi.fn().mockResolvedValue(receipts);
  const db = {
    punchReceipt: { findMany },
    liveDevice: { findMany: vi.fn().mockResolvedValue([{ id: 'dev-1', name: 'Control 31' }]) },
  } as unknown as AppPrismaClient;
  return { db, findMany };
}

describe('findRadioPunches', () => {
  it('returns matched and unmatched radio punches with device names and paging', async () => {
    const { db, findMany } = database([
      receipt(3, { firstname: 'Elsa', lastname: 'Queen', class: { name: 'D21' } }),
      receipt(2, null),
      receipt(1, null),
    ]);

    const page = await findRadioPunches(db, jwt, { eventId: 'event-1', limit: 2 });

    expect(page.hasMore).toBe(true);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      deviceName: 'Control 31',
      competitorName: 'Queen Elsa',
      className: 'D21',
    });
    expect(page.items[1].competitorName).toBeNull();
    expect(findMany.mock.calls[0][0]).toMatchObject({
      where: { eventId: 'event-1', source: 'SRR' },
      orderBy: { id: 'desc' },
      take: 3,
    });
  });

  it('applies filters', async () => {
    const { db, findMany } = database([]);

    await findRadioPunches(db, jwt, {
      eventId: 'event-1',
      beforeId: 10,
      controlCode: -1,
      card: 2055123,
      deviceId: 'yaroc:dev-1',
      unmatchedOnly: true,
    });

    expect(findMany.mock.calls[0][0].where).toEqual({
      eventId: 'event-1',
      source: 'SRR',
      id: { lt: 10 },
      deviceId: 'yaroc:dev-1',
      punch: { controlCode: -1, card: 2055123, competitorId: null },
    });
  });

  it('rejects callers without a user JWT', async () => {
    const { db } = database([]);

    await expect(findRadioPunches(db, undefined, { eventId: 'event-1' })).rejects.toThrow(
      'User JWT required',
    );
  });
});
