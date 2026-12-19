import {
  sessionWhere,
  assertRadioFence,
  lockRadioInventory,
  sessionActive,
  type RadioScope,
} from '../yaroc/yaroc.session.js';
import { yarocNativeAvailable } from '../yaroc/yaroc.native.js';
import { brokerProfiles } from '../yaroc/yaroc.config.js';
import { heartbeats } from './live-status.metrics.js';
import { createHash, randomBytes } from 'node:crypto';
import {
  heartbeatSchema,
  yarocSettingsSchema,
  liveConnectionStatus,
  liveMetricsSchema,
  registerLiveDeviceSchema,
  type Heartbeat,
  type LiveMetrics,
} from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { AuthzError, requireEventOwnerOrAdmin } from '../../utils/authz.js';
import { notifyLiveStatus, cachedTelemetry } from './live-status.bus.js';

export function currentMetrics(value: unknown): LiveMetrics {
  const metrics = liveMetricsSchema.parse(value);
  if (metrics.positionAt && Date.parse(metrics.positionAt) < Date.now() - 30 * 86400_000) {
    delete metrics.latitude;
    delete metrics.longitude;
    delete metrics.positionAt;
    delete metrics.accuracyMeters;
  }
  return metrics;
}
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export async function authorizeLive(
  db: AppPrismaClient,
  auth: AuthzAuthContext | undefined,
  eventId: string,
) {
  if (auth?.type !== 'jwt') throw new AuthzError('User JWT required', 401);
  return requireEventOwnerOrAdmin(db, auth, eventId);
}
export async function registerDevice(db: AppPrismaClient, eventId: string, input: unknown) {
  const data = registerLiveDeviceSchema.parse(input);
  const token = randomBytes(32).toString('base64url');
  const device = await db.$transaction(async (tx) => {
    if (data.macAddress) {
      await lockRadioInventory(tx);
      if (await tx.systemRadioDevice.findUnique({ where: { macAddress: data.macAddress } }))
        throw new AuthzError('Device ID is reserved for a system device', 409);
    }
    return tx.liveDevice.create({
      data: { ...data, eventId, metrics: {}, tokenHash: tokenHash(token) },
    });
  });
  return { device, token };
}
type StatusDevice = {
  revokedAt: Date | null;
  systemDeviceId: string | null;
  lastSeenAt: Date | null;
  intervalSeconds: number;
};
type StatusSession = { state: string; until: Date; startedAt: Date } | null;

/** Only reports of the present monitoring window (or system session) count. */
export function liveDeviceStatus(
  device: StatusDevice,
  monitoring: { startedAt: Date; until: Date } | null,
  systemSession: StatusSession,
  now = new Date(),
) {
  if (device.revokedAt || (device.systemDeviceId && !sessionActive(systemSession, now)))
    return 'stopped';
  const since = device.systemDeviceId ? systemSession?.startedAt : monitoring?.startedAt;
  return liveConnectionStatus(
    device.lastSeenAt && monitoring && since && device.lastSeenAt >= since
      ? device.lastSeenAt
      : null,
    device.intervalSeconds,
    monitoring?.until ?? null,
    now,
  );
}

/** Last report and connection of the devices in use: not revoked, still assigned. */
export async function deviceConnections(db: AppPrismaClient, eventId: string, now = new Date()) {
  const [devices, monitoring, systemSession] = await Promise.all([
    db.liveDevice.findMany({
      where: {
        eventId,
        revokedAt: null,
        OR: [
          { systemDeviceId: null },
          { systemAssignments: { some: { eventId, endedAt: null, currentFor: { isNot: null } } } },
        ],
      },
      select: { revokedAt: true, systemDeviceId: true, lastSeenAt: true, intervalSeconds: true },
    }),
    db.liveMonitoring.findUnique({ where: { eventId } }),
    db.yarocSession.findUnique({ where: sessionWhere(eventId, 'system') }),
  ]);
  return devices.map((device) => ({
    lastSeenAt: device.lastSeenAt,
    status: liveDeviceStatus(device, monitoring, systemSession, now),
  }));
}
export async function snapshot(db: AppPrismaClient, eventId: string) {
  const [devices, monitoring, session, event, yarocAvailable, systemSession] = await Promise.all([
    db.liveDevice.findMany({
      where: { eventId },
      orderBy: { name: 'asc' },
      omit: { metrics: true },
      include: {
        systemDevice: {
          select: {
            currentAssignment: { select: { eventId: true, liveDeviceId: true, endedAt: true } },
          },
        },
      },
    }),
    db.liveMonitoring.findUnique({ where: { eventId } }),
    db.yarocSession.findUnique({ where: sessionWhere(eventId) }),
    db.event.findUniqueOrThrow({ where: { id: eventId }, select: { yarocSettings: true } }),
    yarocNativeAvailable(),
    db.yarocSession.findUnique({ where: sessionWhere(eventId, 'system') }),
  ]);
  return {
    yarocSettings: yarocSettingsSchema.parse(
      event.yarocSettings ?? { checkCode: 3, startCode: 1, finishCode: 2 },
    ),
    yarocAvailable,
    sessionUntil: session?.until.toISOString() ?? null,
    brokerProfiles: Object.keys(brokerProfiles()),
    monitoringStartedAt: monitoring?.startedAt.toISOString() ?? null,
    monitoringUntil: monitoring?.until.toISOString() ?? null,
    sessionState: session?.state ?? 'stopped',
    sessionError: session?.error ?? null,
    systemSessionState: sessionActive(systemSession)
      ? systemSession!.state
      : systemSession?.state === 'error'
        ? 'error'
        : 'stopped',
    systemSessionUntil: systemSession?.until.toISOString() ?? null,
    systemSessionError: systemSession?.error ?? null,
    devices: await Promise.all(
      devices.map(async (d) => {
        const metrics = await cachedTelemetry(eventId, d.id, d.version, () =>
          db.liveDevice.findUniqueOrThrow({
            where: { id: d.id },
            select: { metrics: true, version: true },
          }),
        );
        return {
          id: d.id,
          systemDevice: !!d.systemDeviceId,
          currentlyAssigned:
            !!d.systemDeviceId &&
            d.systemDevice?.currentAssignment?.eventId === eventId &&
            d.systemDevice.currentAssignment.liveDeviceId === d.id &&
            !d.systemDevice.currentAssignment.endedAt,
          name: d.name,
          revoked: d.revokedAt !== null,
          sourceType: d.sourceType,
          macAddress: d.macAddress,
          intervalSeconds: d.intervalSeconds,
          lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
          status: liveDeviceStatus(d, monitoring, systemSession),
          ...currentMetrics(metrics),
        };
      }),
    ),
  };
}
type DeviceTx = Pick<AppPrismaClient, 'liveDevice'>;
/** A name used by another device in the event is ignored so telemetry is never rejected. */
async function renameInstance(tx: DeviceTx, eventId: string, deviceId: string, name: string) {
  const taken = await tx.liveDevice.findFirst({
    where: { eventId, name, id: { not: deviceId } },
    select: { id: true },
  });
  if (taken) return;
  try {
    await tx.liveDevice.update({ where: { id: deviceId }, data: { name } });
  } catch (cause) {
    // Lost a race for the name; MariaDB keeps the transaction usable after a unique violation.
    if (!(cause && typeof cause === 'object' && 'code' in cause && cause.code === 'P2002'))
      throw cause;
  }
}
export async function ingestHeartbeat(
  db: AppPrismaClient,
  deviceId: string,
  input: Heartbeat,
  activityAt?: Date,
  fence?: { eventId: string; owner: string; generation: number; scope?: RadioScope },
  // Instance name reported by the application; applied only if this heartbeat is accepted as fresh.
  instanceName?: string,
) {
  const message = heartbeatSchema.parse(input);
  const receivedAt = new Date();
  const measuredAt = new Date(message.measuredAt);
  if (measuredAt.getTime() > receivedAt.getTime() + 60_000)
    throw new RangeError('Measurement is in the future');
  const result = await db.$transaction(async (tx) => {
    if (fence) {
      await assertRadioFence(tx, fence.eventId, deviceId, fence, receivedAt);
    }
    await tx.$queryRaw`SELECT id FROM LiveDevice WHERE id = ${deviceId} FOR UPDATE`;
    const device = await tx.liveDevice.findUniqueOrThrow({ where: { id: deviceId } });
    if (device.revokedAt) throw new AuthzError('Device revoked', 401);
    if (
      await tx.liveHeartbeatReceipt.findUnique({
        where: { deviceId_messageId: { deviceId, messageId: message.messageId } },
      })
    )
      return { duplicate: true, eventId: device.eventId };
    const monitoring = await tx.liveMonitoring.findUnique({ where: { eventId: device.eventId } });
    if (!monitoring || monitoring.until <= receivedAt)
      throw new AuthzError('Monitoring is not active', 409);
    await tx.liveHeartbeatReceipt.create({
      data: { deviceId, messageId: message.messageId, receivedAt },
    });
    const fresh = !device.measuredAt || measuredAt > device.measuredAt;
    // Receipt time is transport metadata, not proof of current device activity.
    // Clamp the tolerated producer clock skew so it cannot extend availability.
    const seenAt = activityAt ?? new Date(Math.min(+measuredAt, +receivedAt));
    const nextSeen =
      fresh && (!device.lastSeenAt || seenAt > device.lastSeenAt) ? seenAt : device.lastSeenAt;
    if (seenAt > receivedAt) throw new RangeError('Activity is in the future');
    if (fresh) {
      if (
        device.lastSeenAt &&
        device.lastSeenAt >= monitoring.startedAt &&
        nextSeen &&
        +nextSeen - +device.lastSeenAt > device.intervalSeconds * 4000
      ) {
        const gapStart =
          monitoring.checkedAt && monitoring.checkedAt > monitoring.startedAt
            ? monitoring.checkedAt
            : monitoring.startedAt;
        const unknown = +nextSeen - +gapStart > 15_000;
        const startedAt = unknown
          ? gapStart
          : new Date(+device.lastSeenAt + device.intervalSeconds * 4000);
        await tx.liveDeviceOutage.upsert({
          where: { deviceId_startedAt: { deviceId, startedAt } },
          create: { deviceId, startedAt, endedAt: nextSeen, kind: unknown ? 'unknown' : 'offline' },
          update: { endedAt: nextSeen },
        });
      }
      if (instanceName && instanceName !== device.name)
        await renameInstance(tx, device.eventId, deviceId, instanceName);
      await tx.liveDevice.update({
        where: { id: deviceId },
        data: {
          lastSeenAt: nextSeen,
          measuredAt,
          metrics: { ...currentMetrics(device.metrics), ...message.metrics },
          version: { increment: 1 },
        },
      });
      if (nextSeen && (!device.lastSeenAt || nextSeen > device.lastSeenAt))
        await tx.liveDeviceOutage.updateMany({
          where: { deviceId, endedAt: null, startedAt: { lte: nextSeen } },
          data: { endedAt: nextSeen },
        });
    }
    if (!fresh && message.metrics.lastPunchAt) {
      const previous = currentMetrics(device.metrics);
      if (
        !previous.lastPunchAt ||
        Date.parse(message.metrics.lastPunchAt) > Date.parse(previous.lastPunchAt)
      ) {
        await tx.liveDevice.update({
          where: { id: deviceId },
          data: {
            metrics: { ...previous, lastPunchAt: message.metrics.lastPunchAt },
            version: { increment: 1 },
          },
        });
      }
    }
    const minute = new Date(Math.floor(measuredAt.getTime() / 60_000) * 60_000);
    if (minute.getTime() >= receivedAt.getTime() - 30 * 86400_000) {
      const previous = await tx.liveDeviceSample.findUnique({
        where: { deviceId_minute: { deviceId, minute } },
      });
      const minimum: LiveMetrics = liveMetricsSchema.parse(previous?.minimum ?? {});
      const maximum: LiveMetrics = liveMetricsSchema.parse(previous?.maximum ?? {});
      for (const [key, value] of Object.entries(message.metrics))
        if (typeof value === 'number') {
          const k = key as keyof LiveMetrics;
          Object.assign(minimum, { [k]: Math.min(Number(minimum[k] ?? value), value) });
          Object.assign(maximum, { [k]: Math.max(Number(maximum[k] ?? value), value) });
        }
      const metrics =
        !previous || measuredAt >= previous.lastAt
          ? message.metrics
          : liveMetricsSchema.parse(previous.metrics);
      await tx.liveDeviceSample.upsert({
        where: { deviceId_minute: { deviceId, minute } },
        create: {
          deviceId,
          minute,
          count: 1,
          firstAt: measuredAt,
          lastAt: measuredAt,
          metrics,
          minimum,
          maximum,
        },
        update: {
          count: { increment: 1 },
          firstAt: previous && previous.firstAt < measuredAt ? previous.firstAt : measuredAt,
          lastAt: previous && previous.lastAt > measuredAt ? previous.lastAt : measuredAt,
          maxGapMs: Math.min(
            2147483647,
            Math.max(
              previous?.maxGapMs ?? 0,
              device.measuredAt && fresh ? measuredAt.getTime() - device.measuredAt.getTime() : 0,
            ),
          ),
          metrics,
          minimum,
          maximum,
        },
      });
    }
    return { duplicate: false, eventId: device.eventId };
  });
  heartbeats.inc({ outcome: result.duplicate ? 'duplicate' : 'stored' });
  if (!result.duplicate) await notifyLiveStatus(result.eventId);
  return { duplicate: result.duplicate, receivedAt: receivedAt.toISOString() };
}
export async function deviceHistory(
  db: AppPrismaClient,
  eventId: string,
  deviceId: string,
  from: string,
  to: string,
) {
  const start = new Date(from),
    end = new Date(to);
  if (
    !Number.isFinite(+start) ||
    !Number.isFinite(+end) ||
    start > end ||
    +start < Date.now() - 30 * 86400_000 ||
    +end - +start > 30 * 86400_000
  )
    throw new Error('Invalid history range');
  const device = await db.liveDevice.findFirst({ where: { id: deviceId, eventId } });
  if (!device) throw new AuthzError('Device not found', 404);
  const [samples, outages] = await Promise.all([
    db.liveDeviceSample.findMany({
      where: { deviceId, minute: { gte: start, lte: end } },
      orderBy: { minute: 'asc' },
    }),
    db.liveDeviceOutage.findMany({
      where: {
        deviceId,
        startedAt: { lte: end },
        OR: [{ endedAt: null }, { endedAt: { gte: start } }],
      },
      orderBy: { startedAt: 'asc' },
    }),
  ]);
  return {
    samples: samples.map((s) => ({
      minute: s.minute.toISOString(),
      count: s.count,
      maxGapMs: s.maxGapMs,
      ...liveMetricsSchema.parse(s.metrics),
    })),
    outages: outages.map((o) => ({
      kind: o.kind,
      startedAt: o.startedAt.toISOString(),
      endedAt: o.endedAt?.toISOString() ?? null,
    })),
  };
}
