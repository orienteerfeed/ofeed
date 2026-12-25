import { describe, expect, it, vi } from 'vitest';
import type { AppPrismaClient } from '../../../db/prisma-client.js';
import type { GraphQLAuthContext } from '../../../graphql/context.types.js';
import { findMySplitDuelCompetitorId } from '../split.service.js';

const auth = {
  isAuthenticated: true,
  type: 'jwt',
  userId: 7,
} as const satisfies GraphQLAuthContext;

function fixture() {
  const prisma = {
    userIdentity: { findUnique: vi.fn().mockResolvedValue({ providerUserId: '5186' }) },
    class: {
      findFirst: vi.fn().mockResolvedValue({ event: { date: new Date('2026-09-01') } }),
      findUnique: vi.fn().mockResolvedValue({
        eventId: 'race',
        event: { members: [{ userId: 7 }], splitPublicationMode: 'UNRESTRICTED' },
      }),
    },
    registration: { findMany: vi.fn().mockResolvedValue([{ registration: 'ABC1201' }]) },
    competitor: { findMany: vi.fn().mockResolvedValue([{ id: 12 }]) },
    user: { findUnique: vi.fn().mockResolvedValue({ role: 'USER' }) },
    // Current staff holding results access may read embargoed splits.
    event: { count: vi.fn().mockResolvedValue(1) },
  };
  return { prisma, db: prisma as unknown as AppPrismaClient };
}

describe('profile match for the split duel', () => {
  it('matches the signed-in user by linked ORIS identity, OB and event year', async () => {
    const { prisma, db } = fixture();
    await expect(findMySplitDuelCompetitorId(db, auth, 42)).resolves.toBe(12);
    expect(prisma.userIdentity.findUnique).toHaveBeenCalledWith({
      where: { userId_provider: { userId: 7, provider: 'ORIS' }, user: { deletedAt: null } },
      select: { providerUserId: true },
    });
    expect(prisma.registration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { source: 'ORIS', externalId: '5186', sport: 'OB', year: 2026 },
      }),
    );
    expect(prisma.competitor.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { classId: 42, registration: 'ABC1201' },
        take: 2,
      }),
    );
  });

  it('requires exactly one OB registration before looking up a competitor', async () => {
    const { prisma, db } = fixture();
    prisma.registration.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ registration: 'ABC1201' }, { registration: 'DEF1201' }]);
    await expect(findMySplitDuelCompetitorId(db, auth, 42)).resolves.toBeNull();
    await expect(findMySplitDuelCompetitorId(db, auth, 42)).resolves.toBeNull();
    expect(prisma.competitor.findMany).not.toHaveBeenCalled();
  });

  it('requires a signed-in user and leaves ambiguous or unlinked entries unselected', async () => {
    const { prisma, db } = fixture();
    await expect(
      findMySplitDuelCompetitorId(db, { isAuthenticated: true, type: 'eventBasic' }, 42),
    ).rejects.toThrow('JWT credentials are required');
    prisma.competitor.findMany.mockResolvedValueOnce([{ id: 12 }, { id: 13 }]);
    await expect(findMySplitDuelCompetitorId(db, auth, 42)).resolves.toBeNull();
    prisma.userIdentity.findUnique.mockResolvedValueOnce(null);
    await expect(findMySplitDuelCompetitorId(db, auth, 42)).resolves.toBeNull();
    expect(prisma.competitor.findMany).toHaveBeenCalledTimes(1);
  });

  it('does not look up entries when split publication denies access', async () => {
    const { prisma, db } = fixture();
    prisma.class.findUnique.mockResolvedValue({
      eventId: 'race',
      event: { splitPublicationMode: 'DISABLED' },
    });
    prisma.event.count.mockResolvedValue(0);
    await expect(findMySplitDuelCompetitorId(db, auth, 42)).rejects.toThrow('not published');
    expect(prisma.registration.findMany).not.toHaveBeenCalled();
    expect(prisma.competitor.findMany).not.toHaveBeenCalled();
  });
});
