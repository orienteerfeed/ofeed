import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ConflictError } from '../../exceptions/index.js';

type Db = AppPrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;

/**
 * Single source of truth for event ownership (ADR 0034): the current owner is
 * the EventMember holding the OWNER role. `Event.createdById` is the historical
 * creator and is never used to authorize anything.
 */

/** Events the user currently owns. */
export function ownedEventWhere(userId: number): Prisma.EventWhereInput {
  return { members: { some: { userId, roles: { some: { role: 'OWNER' } } } } };
}

/** Events the user works on through a direct event membership of any role. */
export function staffEventWhere(userId: number): Prisma.EventWhereInput {
  return { members: { some: { userId } } };
}

export async function findEventOwnerUserId(db: Db, eventId: string): Promise<number | null> {
  const member = await db.eventMember.findFirst({
    where: { eventId, roles: { some: { role: 'OWNER' } } },
    select: { userId: true },
  });
  return member?.userId ?? null;
}

/**
 * Grants OWNER inside the caller's transaction. `EventMemberRole.ownerEventId`
 * is unique, so a concurrent second owner fails with a ConflictError instead
 * of producing two owners.
 */
export async function grantEventOwnership(
  tx: Tx,
  params: { eventId: string; userId: number; invitedById?: number | null },
): Promise<void> {
  const member = await tx.eventMember.upsert({
    where: { eventId_userId: { eventId: params.eventId, userId: params.userId } },
    create: {
      eventId: params.eventId,
      userId: params.userId,
      invitedById: params.invitedById ?? null,
    },
    update: {},
    select: { id: true },
  });
  const existing = await tx.eventMemberRole.findFirst({
    where: { role: 'OWNER', member: { eventId: params.eventId } },
    select: { memberId: true },
  });
  if (existing && existing.memberId !== member.id) {
    throw new ConflictError('The event already has an owner.');
  }
  if (existing) return;
  try {
    await tx.eventMemberRole.create({
      data: { memberId: member.id, role: 'OWNER', ownerEventId: params.eventId },
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError('The event already has an owner.');
    throw error;
  }
  // Any way of assigning an owner closes the open review of an ownerless event.
  await tx.eventOwnershipReview.updateMany({
    where: { eventId: params.eventId, resolvedAt: null },
    data: { resolvedAt: new Date() },
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'P2002'
  );
}

/**
 * Removes OWNER from every holder. The member row is dropped when no role
 * remains, unless `retainAs` explicitly keeps a lesser role for the former
 * owner. Nothing is retained by default (ADR 0034).
 */
export async function revokeEventOwnership(
  tx: Tx,
  eventId: string,
  options: { retainAs?: 'EVENT_DIRECTOR' } = {},
): Promise<number[]> {
  const owners = await tx.eventMember.findMany({
    where: { eventId, roles: { some: { role: 'OWNER' } } },
    select: { id: true, userId: true },
  });
  for (const owner of owners) {
    await tx.eventMemberRole.deleteMany({ where: { memberId: owner.id, role: 'OWNER' } });
    if (options.retainAs) {
      await tx.eventMemberRole.createMany({
        data: [{ memberId: owner.id, role: options.retainAs }],
        skipDuplicates: true,
      });
      continue;
    }
    const remaining = await tx.eventMemberRole.count({ where: { memberId: owner.id } });
    if (remaining === 0) await tx.eventMember.delete({ where: { id: owner.id } });
  }
  return owners.map((owner) => owner.userId);
}

/** Invalidates offline grants and pending commands issued under the old authority. */
export async function bumpAuthorityEpoch(tx: Tx, eventId: string): Promise<number> {
  const event = await tx.event.update({
    where: { id: eventId },
    data: { authorityEpoch: { increment: 1 } },
    select: { authorityEpoch: true },
  });
  return event.authorityEpoch;
}

/**
 * Protocol author for event-scoped integrations (QuickEvent, MeOS) that
 * authenticate with Event Basic credentials. Existing integrations have always
 * recorded the historical creator, so that identity is preserved; the current
 * owner is only the fallback when the creator account is gone. Authorization
 * never uses this value.
 */
export async function resolveIntegrationAuditUserId(
  db: Db,
  eventId: string,
): Promise<number | null> {
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: { createdById: true },
  });
  if (!event) return null;
  return event.createdById ?? (await findEventOwnerUserId(db, eventId));
}

/**
 * Ends the offline authority of one user on one event (role change or removal)
 * without disturbing other staff: their grants are revoked, so commands made
 * under them are refused at reconciliation. Ownership transfer and data resets
 * move the event-wide epochs instead.
 */
export async function revokeUserOfflineGrants(
  tx: Tx,
  eventId: string,
  userId: number,
): Promise<number> {
  const result = await tx.offlineGrant.updateMany({
    where: { eventId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

/**
 * Ends the offline authority a user holds through an organization on every
 * event of that organization (organization role change or removal). Event rows
 * are locked in ascending id order, the same lock the offline operations take,
 * so a grant cannot be used between the role change and its revocation.
 */
export async function revokeOrganizationEventGrants(
  tx: Tx,
  organizationId: string,
  userId: number,
): Promise<number> {
  const events = await tx.event.findMany({
    where: { organizerOrganizationId: organizationId },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  let revoked = 0;
  for (const { id } of events) {
    await tx.$queryRaw`SELECT id FROM Event WHERE id = ${id} FOR UPDATE`;
    revoked += await revokeUserOfflineGrants(tx, id, userId);
  }
  return revoked;
}

/**
 * Ends the offline authority derived from an organization on every one of its
 * events (archive): organization roles stop applying, so grants and pending
 * commands issued under them must be refused. Event rows are locked in
 * ascending id order, as for `revokeOrganizationEventGrants`.
 */
export async function bumpOrganizationEventEpochs(tx: Tx, organizationId: string): Promise<number> {
  const events = await tx.event.findMany({
    where: { organizerOrganizationId: organizationId },
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  for (const { id } of events) {
    await tx.$queryRaw`SELECT id FROM Event WHERE id = ${id} FOR UPDATE`;
    await bumpAuthorityEpoch(tx, id);
  }
  return events.length;
}
