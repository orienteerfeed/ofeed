import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import {
  getEventCashdeskSettings,
  setEventCashdeskRefundLimit,
} from '../cashdesk-settings.service.js';

const auth: AuthzAuthContext = { isAuthenticated: true, type: 'jwt', userId: 7 };

function database(limit: string | null) {
  const event = {
    id: 'e1',
    cashdeskRefundLimit: limit === null ? null : new Prisma.Decimal(limit),
    currency: { iso4217Alpha3: 'CZK' },
  };
  const db = {
    $transaction: vi.fn(),
    auditLog: { create: vi.fn() },
    event: {
      findUniqueOrThrow: vi.fn(async () => event),
      update: vi.fn(async ({ data }: { data: object }) => ({ ...event, ...data })),
    },
  };
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => unknown) =>
    operation(db),
  );
  return db;
}
const asDb = (db: unknown) => db as AppPrismaClient;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({ userId: 7, organizationId: null } as never);
});

describe('event cashdesk settings', () => {
  it('reads the limit in minor units with payments.read', async () => {
    const db = database('199.90');
    expect(await getEventCashdeskSettings(asDb(db), auth, 'e1')).toEqual({
      eventId: 'e1',
      currency: 'CZK',
      refundLimitMinor: 19_990,
    });
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'payments.read');
  });

  it('sets and clears the limit with payments.refund and audits the change', async () => {
    const db = database(null);
    const set = (refundLimitMinor: number | null) =>
      setEventCashdeskRefundLimit(asDb(db), auth, { eventId: 'e1', refundLimitMinor });
    expect(await set(50_050)).toMatchObject({ refundLimitMinor: 50_050 });
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'payments.refund');
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'event.cashdesk.refundLimit',
        details: { from: null, to: 50_050 },
      }),
    });

    const limited = database('500');
    expect(
      await setEventCashdeskRefundLimit(asDb(limited), auth, {
        eventId: 'e1',
        refundLimitMinor: null,
      }),
    ).toMatchObject({ refundLimitMinor: null });
    await set(null);
    expect(db.event.update).toHaveBeenCalledTimes(1);
  });

  it('refuses invalid amounts and a missing permission', async () => {
    const db = database(null);
    for (const refundLimitMinor of [0, -1, 1.5, 10_000_000_000]) {
      await expect(
        setEventCashdeskRefundLimit(asDb(db), auth, { eventId: 'e1', refundLimitMinor }),
      ).rejects.toMatchObject({ name: 'ValidationError' });
    }
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Forbidden', 403));
    await expect(
      setEventCashdeskRefundLimit(asDb(db), auth, { eventId: 'e1', refundLimitMinor: 100 }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(db.event.update).not.toHaveBeenCalled();
  });
});
