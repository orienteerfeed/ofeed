import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({
  requireEventPermission: vi.fn(),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { listCashdeskSessions } from '../cashdesk.service.js';

const auth: AuthzAuthContext = { isAuthenticated: true, type: 'jwt', userId: 7 };
const session = (clientId: string, overrides: Record<string, unknown> = {}) => ({
  id: `s-${clientId}`,
  eventId: 'e1',
  clientId,
  deviceId: 'web-1',
  operatorId: 7,
  currency: 'CZK',
  openingMinor: 50_000,
  closingMinor: null,
  expectedMinor: null,
  openedAt: new Date('2026-12-12T08:00:00.000Z'),
  closedAt: null,
  closingNote: null,
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({} as never);
});

describe('listCashdeskSessions', () => {
  it('sums receipts per session and reports the closing difference', async () => {
    const db = {
      cashdeskSession: {
        findMany: vi.fn().mockResolvedValue([
          session('a', {
            closingMinor: 74_000,
            expectedMinor: 75_050,
            closedAt: new Date('2026-12-12T12:00:00.000Z'),
          }),
          session('b'),
        ]),
      },
      entryPayment: {
        groupBy: vi.fn().mockResolvedValue([
          {
            cashdeskClientId: 'a',
            method: 'CASH',
            _sum: { amount: new Prisma.Decimal('250.50') },
            _count: { _all: 2 },
          },
          {
            cashdeskClientId: 'a',
            method: 'QR',
            _sum: { amount: new Prisma.Decimal('100.00') },
            _count: { _all: 1 },
          },
        ]),
      },
    };
    const result = await listCashdeskSessions(db as unknown as AppPrismaClient, auth, 'e1');
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'payments.read');
    expect(result[0]).toMatchObject({
      clientId: 'a',
      cashMinor: 25_050,
      otherMinor: 10_000,
      receiptCount: 3,
      expectedMinor: 75_050,
      differenceMinor: -1_050,
      closedAt: '2026-12-12T12:00:00.000Z',
    });
    expect(result[1]).toMatchObject({
      clientId: 'b',
      cashMinor: 0,
      receiptCount: 0,
      differenceMinor: null,
      closedAt: null,
    });
  });

  it('skips the receipt query without sessions and propagates authorization errors', async () => {
    const db = {
      cashdeskSession: { findMany: vi.fn().mockResolvedValue([]) },
      entryPayment: { groupBy: vi.fn() },
    };
    expect(await listCashdeskSessions(db as unknown as AppPrismaClient, auth, 'e1')).toEqual([]);
    expect(db.entryPayment.groupBy).not.toHaveBeenCalled();
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Forbidden', 403));
    await expect(
      listCashdeskSessions(db as unknown as AppPrismaClient, auth, 'e1'),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
