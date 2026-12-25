import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import { AuthzError, requireAdmin, type AuthzAuthContext } from '../../utils/authz.js';
import { writeAudit } from './audit.js';
import { bumpAuthorityEpoch, grantEventOwnership } from './ownership.js';

/**
 * Review queue of events that have no owner (ADR 0034): created by the
 * ownership migration for events without a usable creator and by account
 * deletion for personal events that lost their owner. Only a platform
 * administrator works the queue; nothing is ever assigned automatically.
 * GDPR: the queue holds user ids and event ids only, no personal data.
 */
export interface OwnershipReviewItem {
  eventId: string;
  eventName: string;
  eventDate: Date;
  reason: string;
  previousUserId: number | null;
  createdAt: Date;
}

const resolveInputSchema = z.object({
  eventId: z.string().min(1),
  newOwnerUserId: z.number().int().positive(),
});

export async function listOwnershipReviews(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
): Promise<OwnershipReviewItem[]> {
  await requireAdmin(db, auth);
  const rows = await db.eventOwnershipReview.findMany({
    where: { resolvedAt: null },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  const events = await db.event.findMany({
    where: { id: { in: rows.map((row) => row.eventId) } },
    select: { id: true, name: true, date: true },
  });
  const byId = new Map(events.map((event) => [event.id, event]));
  return rows.flatMap((row) => {
    const event = byId.get(row.eventId);
    // A review row of a deleted event is moot; the foreign key is not enforced.
    if (!event) return [];
    return [
      {
        eventId: row.eventId,
        eventName: event.name,
        eventDate: event.date,
        reason: row.reason,
        previousUserId: row.createdById,
        createdAt: row.createdAt,
      },
    ];
  });
}

/** Assigns an owner to an ownerless event and resolves its review. */
export async function resolveOwnershipReview(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<{ eventId: string; ownerUserId: number }> {
  const admin = await requireAdmin(db, auth);
  const parsed = resolveInputSchema.safeParse(input);
  if (!parsed.success) throw new ValidationError('Invalid ownership review input.');
  const { eventId, newOwnerUserId } = parsed.data;
  return db.$transaction(
    async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT id FROM Event WHERE id = ${eventId} FOR UPDATE`;
      const review = await tx.eventOwnershipReview.findUnique({ where: { eventId } });
      if (!review || review.resolvedAt) throw new AuthzError('Ownership review not found', 404);
      const target = await tx.user.findUnique({
        where: { id: newOwnerUserId },
        select: { id: true, deletedAt: true, active: true },
      });
      if (!target || target.deletedAt || !target.active) {
        throw new ValidationError('The new owner must be an active user.');
      }
      const owner = await tx.eventMemberRole.findFirst({
        where: { role: 'OWNER', member: { eventId } },
        select: { memberId: true },
      });
      if (owner) throw new ConflictError('The event already has an owner.');
      // Resolves the review row itself (grantEventOwnership).
      await grantEventOwnership(tx, { eventId, userId: newOwnerUserId, invitedById: admin.userId });
      await bumpAuthorityEpoch(tx, eventId);
      await writeAudit(tx, {
        actorId: admin.userId,
        eventId,
        action: 'event.owner.assigned',
        targetType: 'user',
        targetId: String(newOwnerUserId),
        details: { reason: review.reason, via: 'ownership_review' },
      });
      return { eventId, ownerUserId: newOwnerUserId };
    },
    { isolationLevel: 'ReadCommitted' },
  );
}
