import type { Prisma } from '../../generated/prisma/client.js';

/**
 * Events the user owns: an explicit OWNER membership, or legacy authorship
 * when the event has no OWNER membership yet (ADR 0019).
 */
export function ownedEventWhere(userId: number): Prisma.EventWhereInput {
  return {
    OR: [
      { members: { some: { userId, roles: { some: { role: 'OWNER' } } } } },
      { authorId: userId, members: { none: { roles: { some: { role: 'OWNER' } } } } },
    ],
  };
}

/** Events the user works on in any staff role (including ownership/authorship). */
export function staffEventWhere(userId: number): Prisma.EventWhereInput {
  return { OR: [{ authorId: userId }, { members: { some: { userId } } }] };
}
