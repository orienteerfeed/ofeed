import type { Prisma } from '../../generated/prisma/client.js';
import { deleteAllEventData } from '../event/event.service.js';
import { writeAudit } from '../organizer/audit.js';
import {
  bumpAuthorityEpoch,
  ownedEventWhere,
  revokeEventOwnership,
  revokeUserOfflineGrants,
} from '../organizer/ownership.js';

type Tx = Prisma.TransactionClient;

export interface AccountEventOutcome {
  /** Personal events the account owned and that were deleted on request. */
  deleted: string[];
  /** Events left without an owner (organization events, or kept personal events). */
  vacated: string[];
}

/**
 * Settles the events of an account that is being deleted or anonymized
 * (ADR 0034). Selection is by *current ownership* (OWNER membership), never by
 * historical authorship, so events transferred to someone else are untouched
 * whichever account is removed:
 *
 * - `deleteEvents` deletes only personal events (no organization) the account
 *   still owns. Organization-owned events are never deleted by an individual.
 * - Every other owned event loses its owner membership. Organization events
 *   stay managed by the organization roles; personal events are queued in
 *   `EventOwnershipReview` for a platform admin. Nothing is assigned to a
 *   guessed account.
 * - All remaining memberships of the account end, and offline authority is
 *   invalidated through `authorityEpoch`.
 *
 * Event rows are locked in ascending id order, then ownership is re-read under
 * the lock, so a concurrent ownership transfer cannot be overtaken.
 */
export async function settleAccountEvents(
  tx: Tx,
  params: { userId: number; actorId: number | null; deleteEvents: boolean },
): Promise<AccountEventOutcome> {
  const candidates = await tx.event.findMany({
    where: ownedEventWhere(params.userId),
    select: { id: true },
    orderBy: { id: 'asc' },
  });
  const memberships = await tx.eventMember.findMany({
    where: { userId: params.userId },
    select: { eventId: true },
  });
  const lockIds = [
    ...new Set([...candidates, ...memberships.map((m) => ({ id: m.eventId }))].map((e) => e.id)),
  ].sort();
  for (const id of lockIds) {
    await tx.$queryRaw`SELECT id FROM Event WHERE id = ${id} FOR UPDATE`;
  }

  const owned = await tx.event.findMany({
    where: ownedEventWhere(params.userId),
    select: { id: true, organizerOrganizationId: true },
    orderBy: { id: 'asc' },
  });

  const deleted: string[] = [];
  const vacated: string[] = [];
  for (const event of owned) {
    if (params.deleteEvents && event.organizerOrganizationId === null) {
      await deleteAllEventData(event.id, tx);
      await tx.event.delete({ where: { id: event.id } });
      deleted.push(event.id);
      continue;
    }
    await revokeEventOwnership(tx, event.id);
    await revokeUserOfflineGrants(tx, event.id, params.userId);
    await bumpAuthorityEpoch(tx, event.id);
    if (event.organizerOrganizationId === null) {
      await tx.eventOwnershipReview.upsert({
        where: { eventId: event.id },
        create: {
          eventId: event.id,
          createdById: params.userId,
          reason: 'OWNER_ACCOUNT_DELETED',
        },
        update: { createdById: params.userId, reason: 'OWNER_ACCOUNT_DELETED', resolvedAt: null },
      });
    }
    await writeAudit(tx, {
      actorId: params.actorId,
      eventId: event.id,
      organizationId: event.organizerOrganizationId,
      action: 'event.owner.vacated',
      targetType: 'user',
      targetId: String(params.userId),
      details: {
        reason: 'account_removed',
        organizationEvent: event.organizerOrganizationId !== null,
      },
    });
    vacated.push(event.id);
  }

  // Remaining (non-owner) memberships end with the account.
  const deletedSet = new Set(deleted);
  const remaining = await tx.eventMember.findMany({
    where: { userId: params.userId },
    select: { id: true, eventId: true },
  });
  for (const member of remaining) {
    if (deletedSet.has(member.eventId)) continue;
    await tx.eventMember.delete({ where: { id: member.id } });
    await revokeUserOfflineGrants(tx, member.eventId, params.userId);
  }
  return { deleted, vacated };
}
