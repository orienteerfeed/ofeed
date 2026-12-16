import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { requireEventPermission } from '../organizer/access.service.js';

export interface CashdeskSessionSummary {
  clientId: string;
  deviceId: string;
  operatorId: number;
  currency: string;
  openingMinor: number;
  /** Cash receipts recorded in the session so far (minor units). */
  cashMinor: number;
  /** Non-cash receipts linked to the session (minor units). */
  otherMinor: number;
  receiptCount: number;
  closingMinor: number | null;
  expectedMinor: number | null;
  /** closing − expected; negative means missing cash. */
  differenceMinor: number | null;
  openedAt: string;
  closedAt: string | null;
}

/** Cashdesk sessions of an event with receipt totals, newest first. */
export async function listCashdeskSessions(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<CashdeskSessionSummary[]> {
  await requireEventPermission(db, auth, eventId, 'payments.read');
  const sessions = await db.cashdeskSession.findMany({
    where: { eventId },
    orderBy: [{ openedAt: 'desc' }, { id: 'desc' }],
    take: 200,
  });
  if (sessions.length === 0) return [];
  const totals = await db.entryPayment.groupBy({
    by: ['cashdeskClientId', 'method'],
    where: { eventId, cashdeskClientId: { in: sessions.map((session) => session.clientId) } },
    _sum: { amount: true },
    _count: { _all: true },
  });
  return sessions.map((session) => {
    let cashMinor = 0;
    let otherMinor = 0;
    let receiptCount = 0;
    for (const total of totals) {
      if (total.cashdeskClientId !== session.clientId) continue;
      const minor = total._sum.amount
        ? total._sum.amount.mul(100).toDecimalPlaces(0).toNumber()
        : 0;
      if (total.method === 'CASH') cashMinor += minor;
      else otherMinor += minor;
      receiptCount += total._count._all;
    }
    return {
      clientId: session.clientId,
      deviceId: session.deviceId,
      operatorId: session.operatorId,
      currency: session.currency,
      openingMinor: session.openingMinor,
      cashMinor,
      otherMinor,
      receiptCount,
      closingMinor: session.closingMinor,
      expectedMinor: session.expectedMinor,
      differenceMinor:
        session.closingMinor === null || session.expectedMinor === null
          ? null
          : session.closingMinor - session.expectedMinor,
      openedAt: session.openedAt.toISOString(),
      closedAt: session.closedAt ? session.closedAt.toISOString() : null,
    };
  });
}
