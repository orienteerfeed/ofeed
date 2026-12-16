import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({
  requireEventPermission: vi.fn(),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { AuthzError, type AuthzAuthContext } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { listOfficeCompetitors, listOfficeOrders, searchOffice } from '../office.service.js';

const auth: AuthzAuthContext = { isAuthenticated: true, type: 'jwt', userId: 7 };
const D = (value: string) => new Prisma.Decimal(value);

function grant(...permissions: string[]) {
  vi.mocked(requireEventPermission).mockResolvedValue({
    userId: 7,
    eventId: 'e1',
    organizationId: null,
    subject: {} as never,
    permissions: new Set(permissions) as never,
  });
}

function database() {
  return {
    competitor: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 11,
          firstname: 'Jana',
          lastname: 'Nováková',
          registration: 'ABC1234',
          classId: 3,
          card: 8_123_456,
          bibNumber: 42,
          startTime: new Date('2026-12-16T10:00:00.000Z'),
          class: { name: 'D21' },
        },
      ]),
    },
    entry: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'en1',
          paymentReference: '4711',
          status: 'ACCEPTED',
          paid: false,
          contactFirstname: 'Jana',
          contactLastname: 'Nováková',
          currency: 'CZK',
          totalAmount: D('350.00'),
          payments: [
            { amount: D('100.50'), currency: 'CZK' },
            { amount: D('20.00'), currency: 'EUR' },
          ],
          items: [{ firstname: 'Jana', lastname: 'Nováková', class: { name: 'D21' } }],
        },
        {
          id: 'en2',
          paymentReference: '4712',
          status: 'ACCEPTED',
          paid: true,
          contactFirstname: 'Petr',
          contactLastname: 'Novák',
          currency: 'CZK',
          totalAmount: D('200.00'),
          payments: [],
          items: [],
        },
      ]),
    },
  };
}

beforeEach(() => vi.clearAllMocks());

describe('searchOffice', () => {
  it('returns competitors and entry balances in minor units', async () => {
    grant('competitors.read', 'payments.read');
    const db = database();
    const result = await searchOffice(db as unknown as AppPrismaClient, auth, 'e1', {
      q: ' 8123456 ',
      limit: 20,
    });

    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'competitors.read');
    expect(result.competitors).toEqual([
      {
        id: 11,
        firstname: 'Jana',
        lastname: 'Nováková',
        registration: 'ABC1234',
        classId: 3,
        className: 'D21',
        card: 8_123_456,
        bibNumber: 42,
        startTime: new Date('2026-12-16T10:00:00.000Z'),
      },
    ]);
    expect(result.entries?.[0]).toMatchObject({
      id: 'en1',
      totalMinor: 35_000,
      receivedMinor: 10_050, // the EUR receipt does not count towards a CZK entry
      outstandingMinor: 24_950,
      refundedMinor: 0,
      legacyPaid: false,
      competitors: [{ firstname: 'Jana', lastname: 'Nováková', className: 'D21' }],
    });
    expect(result.entries?.[1]).toMatchObject({ legacyPaid: true, outstandingMinor: 0 });
    expect(result.entries?.[0]).not.toHaveProperty('contactEmail');

    const competitorWhere = db.competitor.findMany.mock.calls[0][0].where;
    expect(competitorWhere.class).toEqual({ eventId: 'e1' });
    expect(competitorWhere.OR).toContainEqual({ card: 8_123_456 });
    expect(competitorWhere.OR).toContainEqual({ bibNumber: 8_123_456 });
    expect(competitorWhere.OR).toContainEqual({ organisation: { name: { contains: '8123456' } } });
    expect(db.entry.findMany.mock.calls[0][0].where.eventId).toBe('e1');
  });

  it('omits entries without payments.read and clamps the limit', async () => {
    grant('competitors.read');
    const db = database();
    const result = await searchOffice(db as unknown as AppPrismaClient, auth, 'e1', {
      q: 'Nov',
      limit: 500,
    });

    expect(result.entries).toBeNull();
    expect(db.entry.findMany).not.toHaveBeenCalled();
    expect(db.competitor.findMany.mock.calls[0][0].take).toBe(50);
    expect(db.competitor.findMany.mock.calls[0][0].where.OR).not.toContainEqual(
      expect.objectContaining({ card: expect.anything() }),
    );
  });

  it('propagates authorization failures', async () => {
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Event not found', 404));
    await expect(
      searchOffice(database() as unknown as AppPrismaClient, auth, 'e1', { q: 'No', limit: 5 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe('office lists', () => {
  const order = (overrides: Record<string, unknown> = {}) => ({
    id: 'en1',
    paymentReference: '4711',
    status: 'RECEIVED',
    paid: false,
    contactFirstname: 'Jana',
    contactLastname: 'Nováková',
    currency: 'CZK',
    totalAmount: D('350.00'),
    createdAt: new Date('2026-12-15T08:00:00.000Z'),
    payments: [],
    items: [{ id: 1, firstname: 'Jana', lastname: 'Nováková', class: { name: 'D21' } }],
    ...overrides,
  });

  it('lists everybody with the club', async () => {
    grant('competitors.read');
    const db = database();
    const [row] = await db.competitor.findMany();
    db.competitor.findMany.mockResolvedValue([
      { ...row, status: 'Inactive', organisation: { name: 'SK Brno' } },
    ]);
    const result = await listOfficeCompetitors(db as unknown as AppPrismaClient, auth, 'e1');
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'competitors.read');
    expect(result).toMatchObject([
      { id: 11, className: 'D21', organisation: 'SK Brno', status: 'Inactive' },
    ]);
    expect(result[0]).not.toHaveProperty('class');
  });

  it('splits orders and offers only rental cards nobody holds', async () => {
    grant('payments.read');
    const findMany = vi.fn(async ({ where }: { where: { status: unknown; paid?: boolean } }) =>
      where.status === 'PROCESSED'
        ? where.paid === false
          ? [order({ id: 'unpaid', status: 'PROCESSED' })]
          : [order({ id: 'paid', status: 'PROCESSED', paid: true })]
        : [order()],
    );
    const db = {
      entry: { findMany },
      eventRentalCard: {
        findMany: vi.fn().mockResolvedValue([{ cardNumber: 1 }, { cardNumber: 2 }]),
      },
      competitor: { findMany: vi.fn().mockResolvedValue([{ card: 1 }]) },
      entryItem: { findMany: vi.fn().mockResolvedValue([]) },
    };
    const result = await listOfficeOrders(db as unknown as AppPrismaClient, auth, 'e1');
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'payments.read');
    expect(result.waiting).toMatchObject([
      { id: 'en1', outstandingMinor: 35_000, items: [{ className: 'D21' }] },
    ]);
    expect(result.unpaid.map((item) => item.id)).toEqual(['unpaid']);
    expect(result.recent).toMatchObject([{ id: 'paid', outstandingMinor: 0 }]);
    expect(result.rentalCards).toEqual([2]);
    for (const [args] of findMany.mock.calls) {
      expect(args).not.toHaveProperty('select.contactEmail');
    }
  });

  it('needs payments.read for orders', async () => {
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Forbidden', 403));
    await expect(
      listOfficeOrders({} as unknown as AppPrismaClient, auth, 'e1'),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
