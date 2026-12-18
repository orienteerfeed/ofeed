import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { GraphQLAuthContext } from '../../graphql/context.types.js';
import type { RegistrationSport } from '@repo/shared';
import { getAuthenticatedJwtUserId } from './user.service.js';

export type VerifiedUserRegistration = {
  sport: RegistrationSport;
  registration: string;
  year: number;
  syncedAt: Date;
};

export async function findCurrentUserRegistrations(
  prisma: AppPrismaClient,
  auth: GraphQLAuthContext,
  year = new Date().getUTCFullYear(),
) {
  const userId = getAuthenticatedJwtUserId(auth);
  const identity = await prisma.userIdentity.findUnique({
    where: { userId_provider: { userId, provider: 'ORIS' }, user: { deletedAt: null } },
    select: { providerUserId: true },
  });
  if (!identity) return { orisLinked: false, registrations: [] };

  const rows = await prisma.registration.findMany({
    where: { source: 'ORIS', externalId: identity.providerUserId, year },
    select: { sport: true, registration: true, year: true, syncedAt: true },
    orderBy: { sport: 'asc' },
  });
  const bySport = new Map<RegistrationSport, VerifiedUserRegistration | null>();
  for (const row of rows) {
    bySport.set(row.sport, bySport.has(row.sport) ? null : row);
  }

  return {
    orisLinked: true,
    registrations: [...bySport.values()].filter((row) => row !== null),
  };
}
