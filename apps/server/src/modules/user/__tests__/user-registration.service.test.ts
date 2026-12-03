import { describe, expect, it, vi } from 'vitest';
import type { AppPrismaClient } from '../../../db/prisma-client.js';
import type { GraphQLAuthContext } from '../../../graphql/context.types.js';
import {
  findCurrentUserRegistrations,
  type VerifiedUserRegistration,
} from '../user-registration.service.js';

const viewer = {
  isAuthenticated: true,
  type: 'jwt',
  userId: 17,
} as const satisfies GraphQLAuthContext;

function fixture() {
  const prisma = {
    userIdentity: {
      findUnique: vi
        .fn<() => Promise<{ providerUserId: string } | null>>()
        .mockResolvedValue({ providerUserId: '5186' }),
    },
    registration: {
      findMany: vi.fn<() => Promise<VerifiedUserRegistration[]>>().mockResolvedValue([]),
    },
  };
  return { prisma, db: prisma as unknown as AppPrismaClient };
}

const syncedAt = new Date('2026-11-20T12:00:00Z');
const foot = { sport: 'OB', registration: 'ABC1234', year: 2026, syncedAt } as const;
const bike = { ...foot, sport: 'MTBO', registration: 'XYZ1234' } as const;

describe('current user registrations', () => {
  it('returns only registrations for the verified ORIS link and current season', async () => {
    const { prisma, db } = fixture();
    prisma.registration.findMany.mockResolvedValue([foot, bike]);
    await expect(findCurrentUserRegistrations(db, viewer, 2026)).resolves.toEqual({
      orisLinked: true,
      registrations: [foot, bike],
    });
    expect(prisma.userIdentity.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_provider: { userId: 17, provider: 'ORIS' }, user: { deletedAt: null } },
      }),
    );
    expect(prisma.registration.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { source: 'ORIS', externalId: '5186', year: 2026 },
      }),
    );
  });

  it('drops expired or ambiguous results as the cache changes', async () => {
    const { prisma, db } = fixture();
    prisma.registration.findMany
      .mockResolvedValueOnce([foot, { ...foot, registration: 'DEF1234' }, bike])
      .mockResolvedValueOnce([]);
    await expect(findCurrentUserRegistrations(db, viewer, 2026)).resolves.toEqual({
      orisLinked: true,
      registrations: [bike],
    });
    await expect(findCurrentUserRegistrations(db, viewer, 2026)).resolves.toEqual({
      orisLinked: true,
      registrations: [],
    });
  });

  it('requires a user JWT and does not query registrations without a linked account', async () => {
    const { prisma, db } = fixture();
    await expect(
      findCurrentUserRegistrations(db, { isAuthenticated: false, type: null }),
    ).rejects.toThrow('JWT credentials are required');
    prisma.userIdentity.findUnique.mockResolvedValue(null);
    await expect(findCurrentUserRegistrations(db, viewer)).resolves.toEqual({
      orisLinked: false,
      registrations: [],
    });
    expect(prisma.registration.findMany).not.toHaveBeenCalled();
  });
});
