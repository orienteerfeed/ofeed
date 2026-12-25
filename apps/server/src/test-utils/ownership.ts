import type { AppPrismaClient } from '../db/prisma-client.js';
import { grantEventOwnership } from '../modules/organizer/ownership.js';

/** Makes `userId` the current owner of a fixture event created directly through Prisma. */
export async function grantTestOwnership(
  client: AppPrismaClient,
  eventId: string,
  userId: number,
): Promise<void> {
  await client.$transaction((tx) => grantEventOwnership(tx, { eventId, userId }));
}
