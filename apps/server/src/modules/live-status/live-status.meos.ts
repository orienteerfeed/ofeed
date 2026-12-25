import { randomUUID } from 'node:crypto';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { LiveMetrics } from '@repo/shared';
import { logger } from '../../lib/logging.js';
import { registerExternalDevice, legacySourceId } from './live-status.external.js';
import { ingestHeartbeat } from './live-status.service.js';

/** Records activity of one MeOS binding. Telemetry never changes the XML response. */
async function noteMeosActivity(
  db: AppPrismaClient,
  eventId: string,
  bindingId: number,
  metrics: () => LiveMetrics,
) {
  try {
    const device = await registerExternalDevice(
      db,
      { isAuthenticated: true, type: 'eventBasic', eventId },
      eventId,
      {
        sourceType: 'meos',
        sourceId: legacySourceId(eventId, `meos:${bindingId}`),
        name: `MeOS MOP ${bindingId}`,
      },
    );
    const monitoring = await db.liveMonitoring.findUnique({ where: { eventId } });
    if (!monitoring || monitoring.until <= new Date()) return;
    await ingestHeartbeat(db, device.id, {
      version: 1,
      messageId: randomUUID(),
      measuredAt: new Date().toISOString(),
      metrics: metrics(),
    });
  } catch (error) {
    logger.warn('MeOS: auxiliary telemetry unavailable', {
      eventId,
      bindingId,
      error: error instanceof Error ? { name: error.name, message: error.message } : String(error),
    });
  }
}

/** Call only after the existing MOP password check succeeded. */
export async function noteMeosUpload(
  db: AppPrismaClient,
  eventId: string,
  bindingId: number,
  state: NonNullable<LiveMetrics['uploadState']>,
  bytes: number,
  startedAt: number,
) {
  await noteMeosActivity(db, eventId, bindingId, () => ({
    uploadState: state,
    uploadBytes: bytes,
    ...(state === 'processing'
      ? {}
      : {
          uploadCompletedAt: new Date().toISOString(),
          uploadDurationMs: Math.max(0, Date.now() - startedAt),
        }),
    errorCode: state === 'failed' ? 'MOP_IMPORT_FAILED' : '',
    errorMessage: state === 'failed' ? 'MeOS MOP import failed' : '',
  }));
}

/**
 * MeOS uploads only on changes but polls MIP continuously, so a successful poll keeps the
 * device online. Upload metrics stay untouched.
 */
export async function noteMeosPoll(db: AppPrismaClient, eventId: string, bindingId: number) {
  await noteMeosActivity(db, eventId, bindingId, () => ({}));
}
