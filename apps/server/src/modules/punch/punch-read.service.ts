import { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { requireEventOwnerOrAdmin, type AuthzAuthContext, AuthzError } from '../../utils/authz.js';

export const radioPunchFilterSchema = z.object({
  eventId: z.string().min(1).max(64),
  beforeId: z.number().int().positive().optional(),
  limit: z.number().int().min(1).max(200).default(50),
  controlCode: z.number().int().min(-2).max(65535).optional(),
  card: z.number().int().positive().max(4_294_967_295).optional(),
  deviceId: z.string().min(1).max(128).optional(),
  unmatchedOnly: z.boolean().default(false),
});

/** YAROC ingestion stores receipts as `yaroc:<LiveDevice.id>`. */
const YAROC_DEVICE_PREFIX = 'yaroc:';

/** Radio (SRR) receipts of one event, newest first, including unmatched cards. */
export async function findRadioPunches(
  db: AppPrismaClient,
  auth: AuthzAuthContext | undefined,
  input: unknown,
) {
  if (auth?.type !== 'jwt') throw new AuthzError('User JWT required', 401);
  const filter = radioPunchFilterSchema.parse(input);
  await requireEventOwnerOrAdmin(db, auth, filter.eventId);

  const receipts = await db.punchReceipt.findMany({
    where: {
      eventId: filter.eventId,
      source: 'SRR',
      ...(filter.beforeId ? { id: { lt: filter.beforeId } } : {}),
      ...(filter.deviceId ? { deviceId: filter.deviceId } : {}),
      punch: {
        ...(filter.controlCode === undefined ? {} : { controlCode: filter.controlCode }),
        ...(filter.card === undefined ? {} : { card: filter.card }),
        ...(filter.unmatchedOnly ? { competitorId: null } : {}),
      },
    },
    orderBy: { id: 'desc' },
    take: filter.limit + 1,
    select: {
      id: true,
      deviceId: true,
      receivedAt: true,
      punch: {
        select: {
          card: true,
          controlCode: true,
          punchTime: true,
          superseded: true,
          competitor: {
            select: { firstname: true, lastname: true, class: { select: { name: true } } },
          },
        },
      },
    },
  });

  const page = receipts.slice(0, filter.limit);
  const devices = await db.liveDevice.findMany({
    where: { eventId: filter.eventId },
    select: { id: true, name: true },
    orderBy: { name: 'asc' },
  });
  const deviceName = new Map(
    devices.map((device) => [`${YAROC_DEVICE_PREFIX}${device.id}`, device.name]),
  );

  return {
    hasMore: receipts.length > filter.limit,
    items: page.map(({ id, deviceId, receivedAt, punch }) => ({
      id,
      deviceId,
      deviceName: deviceName.get(deviceId) ?? deviceId,
      receivedAt: receivedAt.toISOString(),
      punchTime: punch.punchTime.toISOString(),
      controlCode: punch.controlCode,
      card: punch.card,
      superseded: punch.superseded,
      competitorName: punch.competitor
        ? `${punch.competitor.lastname} ${punch.competitor.firstname}`.trim()
        : null,
      className: punch.competitor?.class.name ?? null,
    })),
  };
}
