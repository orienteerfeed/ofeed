import type { AppPrismaClient } from '../../db/prisma-client.js';

/**
 * Registration number of the signed-in user in a given season, from their linked
 * national federation identity. Null when not linked or not unambiguous.
 * This is the only place to extend for further identity providers. A match
 * grants no access to anything.
 */
export async function findLinkedRegistration(
  prisma: AppPrismaClient,
  userId: number,
): Promise<{ inYear: (year: number) => Promise<string | null> } | null> {
  const identity = await prisma.userIdentity.findUnique({
    where: { userId_provider: { userId, provider: 'ORIS' }, user: { deletedAt: null } },
    select: { providerUserId: true },
  });
  if (!identity) return null;

  return {
    inYear: async (year) => {
      const [registration, other] = await prisma.registration.findMany({
        where: { source: 'ORIS', externalId: identity.providerUserId, sport: 'OB', year },
        select: { registration: true },
        take: 2,
      });
      return !registration || other ? null : registration.registration;
    },
  };
}
