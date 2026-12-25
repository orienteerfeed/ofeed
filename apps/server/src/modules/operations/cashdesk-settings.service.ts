import { setCashdeskRefundLimitInputSchema } from '@repo/shared';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ValidationError } from '../../exceptions/index.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { writeAudit } from '../organizer/audit.js';

export interface EventCashdeskSettings {
  eventId: string;
  currency: string;
  /** Most a cash desk operator may return per entry; null means nothing. */
  refundLimitMinor: number | null;
}

const select = {
  id: true,
  cashdeskRefundLimit: true,
  currency: { select: { iso4217Alpha3: true } },
} as const;

function settingsOf(event: Prisma.EventGetPayload<{ select: typeof select }>) {
  return {
    eventId: event.id,
    currency: event.currency.iso4217Alpha3,
    refundLimitMinor: event.cashdeskRefundLimit?.mul(100).toNumber() ?? null,
  };
}

export async function getEventCashdeskSettings(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<EventCashdeskSettings> {
  await requireEventPermission(db, auth, eventId, 'payments.read');
  return settingsOf(await db.event.findUniqueOrThrow({ where: { id: eventId }, select }));
}

/**
 * Sets how much a cash desk operator may return per entry. Only somebody who
 * may return money without a limit can pass this right on.
 */
export async function setEventCashdeskRefundLimit(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<EventCashdeskSettings> {
  const parsed = setCashdeskRefundLimitInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      `Invalid cashdesk refund limit: ${parsed.error.issues
        .map((issue) => issue.message)
        .join('; ')}`,
    );
  }
  const { eventId, refundLimitMinor } = parsed.data;
  const access = await requireEventPermission(db, auth, eventId, 'payments.refund');
  return db.$transaction(async (tx) => {
    const before = settingsOf(await tx.event.findUniqueOrThrow({ where: { id: eventId }, select }));
    if (before.refundLimitMinor === refundLimitMinor) return before;
    const updated = await tx.event.update({
      where: { id: eventId },
      data: {
        cashdeskRefundLimit:
          refundLimitMinor === null ? null : new Prisma.Decimal(refundLimitMinor).div(100),
      },
      select,
    });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: access.organizationId,
      action: 'event.cashdesk.refundLimit',
      targetType: 'event',
      targetId: eventId,
      details: { from: before.refundLimitMinor, to: refundLimitMinor },
    });
    return settingsOf(updated);
  });
}
