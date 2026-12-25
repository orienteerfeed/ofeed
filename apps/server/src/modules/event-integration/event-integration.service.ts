import { canPublishLiveResults } from '@repo/event-core';
import {
  eventIntegrationProviderSchema,
  eventIntegrationTargetSchema,
  saveEventIntegrationInputSchema,
  type EventIntegrationProviderValue,
} from '@repo/shared';
import type { z } from 'zod';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import type { EventIntegration, Prisma } from '../../generated/prisma/client.js';
import { encryptStoredSecret } from '../../lib/crypto/encryption.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { writeAudit } from '../organizer/audit.js';

/** Settings and state shown to the organizer. The API key itself is write-only. */
export interface EventIntegrationSettings {
  eventId: string;
  provider: EventIntegrationProviderValue;
  /** Whether the event's data source allows the integration (ADR 0022). */
  available: boolean;
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  startListUploadedAt: Date | null;
  resultsUploadedAt: Date | null;
  lastCheckedAt: Date | null;
  nextRunAt: Date | null;
  failures: number;
  lastErrorCode: string | null;
  lastErrorDetail: string | null;
}

type Db = AppPrismaClient | Prisma.TransactionClient;

const HINT_LENGTH = 4;
/** A hint of a shorter key would reveal too much of it. */
const HINT_MIN_KEY_LENGTH = 16;

/** Binds the ciphertext to its row; see `encryptStoredSecret`. */
export const apiKeyContext = (eventId: string, provider: EventIntegrationProviderValue): string =>
  `event-integration:${eventId}:${provider}`;

function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  // Only paths and messages: the input may hold the API key.
  throw new ValidationError(
    `Invalid integration: ${result.error.issues
      .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
      .join('; ')}`,
  );
}

const settingsOf = (
  eventId: string,
  provider: EventIntegrationProviderValue,
  available: boolean,
  row: EventIntegration | null,
): EventIntegrationSettings => ({
  eventId,
  provider,
  available,
  enabled: row?.enabled ?? false,
  hasApiKey: row !== null,
  apiKeyHint: row?.apiKeyHint ?? null,
  startListUploadedAt: row?.startListUploadedAt ?? null,
  resultsUploadedAt: row?.resultsUploadedAt ?? null,
  lastCheckedAt: row?.lastCheckedAt ?? null,
  nextRunAt: row?.nextRunAt ?? null,
  failures: row?.failures ?? 0,
  lastErrorCode: row?.lastErrorCode ?? null,
  lastErrorDetail: row?.lastErrorDetail ?? null,
});

async function isAvailable(db: Db, eventId: string): Promise<boolean> {
  const event = await db.event.findUniqueOrThrow({
    where: { id: eventId },
    select: { dataSource: true },
  });
  return canPublishLiveResults(event.dataSource);
}

export async function listEventIntegrations(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<EventIntegrationSettings[]> {
  await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  const [available, rows] = await Promise.all([
    isAvailable(db, eventId),
    db.eventIntegration.findMany({ where: { eventId } }),
  ]);
  return eventIntegrationProviderSchema.options.map((provider) =>
    settingsOf(eventId, provider, available, rows.find((row) => row.provider === provider) ?? null),
  );
}

/** Saves the settings; a new API key belongs to another event there, so everything is sent again. */
export async function saveEventIntegration(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<EventIntegrationSettings> {
  const { eventId, provider, enabled, apiKey } = parse(saveEventIntegrationInputSchema, input);
  const access = await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  return db.$transaction(async (tx) => {
    // The data source and the integration must not change at the same time.
    await tx.$queryRaw`SELECT id FROM Event WHERE id = ${eventId} FOR UPDATE`;
    const available = await isAvailable(tx, eventId);
    if (!available) {
      throw new ConflictError(
        'Live results can be sent only for events with the data source OFeed or ORIS.',
        'DATA_SOURCE_MISMATCH',
      );
    }
    const where = { eventId_provider: { eventId, provider } };
    const current = await tx.eventIntegration.findUnique({ where });
    const now = new Date();
    const schedule = {
      enabled,
      nextRunAt: enabled ? now : null,
      failures: 0,
      lastErrorCode: null,
      lastErrorDetail: null,
    };
    const key =
      apiKey === undefined
        ? null
        : {
            apiKeyEncrypted: encryptStoredSecret(apiKey, apiKeyContext(eventId, provider)),
            apiKeyHint: apiKey.length >= HINT_MIN_KEY_LENGTH ? apiKey.slice(-HINT_LENGTH) : null,
            startListHash: null,
            startListUploadedAt: null,
            resultsHash: null,
            resultsUploadedAt: null,
            lastCheckedAt: null,
          };
    let row: EventIntegration;
    if (current) {
      row = await tx.eventIntegration.update({
        where,
        // Ends the lease too: the new settings are used at once.
        data: { ...schedule, ...(key ?? {}), revision: { increment: 1 }, claimedUntil: null },
      });
    } else {
      if (!key) throw new ValidationError('Enter the API key of the event.');
      row = await tx.eventIntegration.create({ data: { eventId, provider, ...schedule, ...key } });
    }
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: access.organizationId,
      action: 'event.integration.save',
      targetType: 'event_integration',
      targetId: row.id,
      details: { provider, enabled, apiKeyChanged: key !== null },
    });
    return settingsOf(eventId, provider, available, row);
  });
}

/** Removes the integration with its API key. Data already sent stay at the other service. */
export async function removeEventIntegration(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<EventIntegrationSettings> {
  const { eventId, provider } = parse(eventIntegrationTargetSchema, input);
  const access = await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  return db.$transaction(async (tx) => {
    const { count } = await tx.eventIntegration.deleteMany({ where: { eventId, provider } });
    if (count > 0) {
      await writeAudit(tx, {
        actorId: access.userId,
        eventId,
        organizationId: access.organizationId,
        action: 'event.integration.remove',
        targetType: 'event',
        targetId: eventId,
        details: { provider },
      });
    }
    return settingsOf(eventId, provider, await isAvailable(tx, eventId), null);
  });
}

/** Sends the current start list and results again, even when nothing changed. */
export async function requestEventIntegrationUpload(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
): Promise<EventIntegrationSettings> {
  const { eventId, provider } = parse(eventIntegrationTargetSchema, input);
  await requireEventPermission(db, auth, eventId, 'event.integrations.manage');
  const { count } = await db.eventIntegration.updateMany({
    where: { eventId, provider, enabled: true },
    data: {
      nextRunAt: new Date(),
      startListHash: null,
      resultsHash: null,
      revision: { increment: 1 },
    },
  });
  if (count === 0) throw new NotFoundError('The integration is not turned on.');
  const [available, row] = await Promise.all([
    isAvailable(db, eventId),
    db.eventIntegration.findUnique({ where: { eventId_provider: { eventId, provider } } }),
  ]);
  return settingsOf(eventId, provider, available, row);
}
