import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

export interface AuditEntry {
  actorId: number | null;
  organizationId?: string | null;
  eventId?: string | null;
  action: string;
  targetType: string;
  targetId: string;
  /** Ids, role names and changed field names only — no personal data. */
  details?: Prisma.InputJsonValue;
  correlationId?: string | null;
}

/** Writes inside the caller's transaction so the audit row commits with the change. */
export async function writeAudit(db: Db, entry: AuditEntry): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: entry.actorId,
      organizationId: entry.organizationId ?? null,
      eventId: entry.eventId ?? null,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      ...(entry.details === undefined ? {} : { details: entry.details }),
      correlationId: entry.correlationId ?? null,
    },
  });
}
