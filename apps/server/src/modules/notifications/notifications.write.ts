import { resolveStaffRecipients } from '../organizer/recipients.js';
import type { Prisma } from '../../generated/prisma/client.js';

type NotificationSource =
  | { kind: 'ENTRY_ORDER_RECEIVED'; entryId: string; itemCount: number }
  | {
      kind: 'ENTRY_PAYMENT_RECEIVED';
      entryId: string;
      paymentId: string;
      amount: Prisma.Decimal;
      currency: string;
      method: string;
    };

/** Must be called inside the transaction that creates the source record. */
export async function enqueueUserNotification(
  tx: Prisma.TransactionClient,
  eventId: string,
  source: NotificationSource,
) {
  const event = await tx.event.findUnique({
    where: { id: eventId },
    select: { name: true },
  });
  if (!event) return;
  // Recipients are the staff holding the relevant permission right now (ADR 0034).
  const recipients = await resolveStaffRecipients(
    tx,
    eventId,
    source.kind === 'ENTRY_PAYMENT_RECEIVED' ? 'payments.read' : 'entries.read',
  );
  // Account anonymization takes the same row lock before erasing its inbox.
  // A receipt racing erasure must not recreate messages for the deleted user.
  // Ascending id order keeps the lock order consistent between writers.
  const lockedIds: number[] = [];
  for (const recipient of recipients) {
    const rows = await tx.$queryRaw<Array<{ deletedAt: Date | null }>>`
      SELECT deletedAt FROM User WHERE id = ${recipient.userId} FOR UPDATE
    `;
    if (rows.length && !rows[0].deletedAt) lockedIds.push(recipient.userId);
  }
  if (lockedIds.length === 0) return;
  const payment = source.kind === 'ENTRY_PAYMENT_RECEIVED';
  await tx.userNotification.createMany({
    data: lockedIds.map((userId) => ({
      userId,
      eventId,
      entryId: source.entryId,
      kind: source.kind,
      sourceKey: payment ? `payment:${source.paymentId}` : `order:${source.entryId}`,
      eventName: event.name,
      ...(payment
        ? { amount: source.amount, currency: source.currency, method: source.method }
        : { itemCount: source.itemCount }),
    })),
    skipDuplicates: true,
  });
}
