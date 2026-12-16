import { canPublishLiveResults, EVENT_DATA_SOURCES } from '@repo/event-core';

import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { EventIntegration, Prisma } from '../../generated/prisma/client.js';
import { decryptStoredSecret, StoredSecretUnreadableError } from '../../lib/crypto/encryption.js';
import { loadIofExportSnapshot } from '../iof-export/iof-export.service.js';
import { apiKeyContext } from './event-integration.service.js';
import {
  documentChunks,
  documentHash,
  hasResults,
  hasStartList,
  publicSnapshot,
} from './live-results.documents.js';
import { LiveResultsUploadError, type LiveResultsUploader } from './oresults.client.js';

const TICK_MS = 5_000;
const BATCH = 5;
/** Longer than both uploads of one run with their timeouts. */
const CLAIM_MS = 120_000;
const DAY_MS = 86_400_000;

/** Around the event results must appear quickly; otherwise only corrections are expected. */
const LIVE_INTERVAL_MS = 15_000;
const IDLE_INTERVAL_MS = 10 * 60_000;
const LIVE_BEFORE_MS = DAY_MS;
const LIVE_AFTER_MS = 2 * DAY_MS;
/** Later corrections are sent by hand. */
const STOP_AFTER_MS = 30 * DAY_MS;
const RETRY_BASE_MS = 15_000;
const RETRY_MAX_MS = 15 * 60_000;

const SOURCES = EVENT_DATA_SOURCES.filter(canPublishLiveResults);

/** When to look for changes next; null ends the automatic uploads. */
export function nextRunAfterSuccess(eventDate: Date, now: Date): Date | null {
  const age = now.getTime() - eventDate.getTime();
  if (age > STOP_AFTER_MS) return null;
  const live = age >= -LIVE_BEFORE_MS && age <= LIVE_AFTER_MS;
  return new Date(now.getTime() + (live ? LIVE_INTERVAL_MS : IDLE_INTERVAL_MS));
}

export function nextRunAfterFailure(failures: number, now: Date): Date {
  const delay = Math.min(RETRY_BASE_MS * 2 ** Math.min(failures - 1, 10), RETRY_MAX_MS);
  return new Date(now.getTime() + delay);
}

const due = (now: Date): Prisma.EventIntegrationWhereInput => ({
  enabled: true,
  nextRunAt: { lte: now },
  OR: [{ claimedUntil: null }, { claimedUntil: { lt: now } }],
  event: { dataSource: { in: SOURCES } },
});

async function uploadChanges(
  db: AppPrismaClient,
  upload: LiveResultsUploader,
  row: EventIntegration,
  now: Date,
  record: (data: Prisma.EventIntegrationUpdateManyMutationInput) => Promise<boolean>,
): Promise<Date | null> {
  const apiKey = decryptStoredSecret(row.apiKeyEncrypted, apiKeyContext(row.eventId, row.provider));
  const loaded = await loadIofExportSnapshot(db, row.eventId);
  if (!loaded) return null;
  const snapshot = publicSnapshot(loaded, now);

  let startListSent = false;
  if (hasStartList(snapshot)) {
    const hash = documentHash('start-list', snapshot);
    if (hash !== row.startListHash) {
      await upload({
        document: 'start-list',
        apiKey,
        chunks: documentChunks('start-list', snapshot, now),
      });
      startListSent = true;
      // Removed or changed meanwhile: do not send anything else.
      if (!(await record({ startListHash: hash, startListUploadedAt: new Date() }))) return null;
    }
  }
  // Results sent before stay up to date even when the last one was withdrawn.
  if (hasResults(snapshot) || row.resultsHash !== null) {
    const hash = documentHash('result-list', snapshot);
    // A new start list may reset the results there, so they follow it.
    if (startListSent || hash !== row.resultsHash) {
      await upload({
        document: 'result-list',
        apiKey,
        chunks: documentChunks('result-list', snapshot, now),
      });
      await record({ resultsHash: hash, resultsUploadedAt: new Date() });
    }
  }
  return nextRunAfterSuccess(snapshot.event.date, now);
}

async function runOne(
  db: AppPrismaClient,
  upload: LiveResultsUploader,
  id: string,
  now: Date,
  reportError: (error: unknown) => void,
): Promise<void> {
  // Conditional claim: one API replica wins each run.
  const claimed = await db.eventIntegration.updateMany({
    where: { id, ...due(now) },
    data: { claimedUntil: new Date(now.getTime() + CLAIM_MS) },
  });
  if (claimed.count === 0) return;
  const row = await db.eventIntegration.findUnique({ where: { id } });
  if (!row) return;
  // Settings saved during the upload win over its outcome.
  const record = async (data: Prisma.EventIntegrationUpdateManyMutationInput) =>
    (await db.eventIntegration.updateMany({ where: { id, revision: row.revision }, data })).count >
    0;
  try {
    const nextRunAt = await uploadChanges(db, upload, row, now, record);
    await record({
      nextRunAt,
      lastCheckedAt: now,
      failures: 0,
      lastErrorCode: null,
      lastErrorDetail: null,
    });
  } catch (error) {
    const failures = row.failures + 1;
    const unreadable = error instanceof StoredSecretUnreadableError;
    const known = error instanceof LiveResultsUploadError;
    if (!unreadable && !known) reportError(error);
    await record({
      failures,
      lastCheckedAt: now,
      lastErrorCode: unreadable ? 'KEY_UNREADABLE' : known ? error.code : 'INTERNAL',
      lastErrorDetail: known ? error.detail.slice(0, 255) : null,
      // Only a new API key helps; saving it plans the next run.
      nextRunAt: unreadable ? null : nextRunAfterFailure(failures, now),
    });
  } finally {
    await db.eventIntegration.updateMany({
      where: { id, claimedUntil: row.claimedUntil },
      data: { claimedUntil: null },
    });
  }
}

export async function runDueEventIntegrations(
  db: AppPrismaClient,
  upload: LiveResultsUploader,
  reportError: (error: unknown) => void,
  now = new Date(),
): Promise<void> {
  const rows = await db.eventIntegration.findMany({
    where: due(now),
    select: { id: true },
    orderBy: { nextRunAt: 'asc' },
    take: BATCH,
  });
  const outcomes = await Promise.allSettled(
    rows.map(({ id }) => runOne(db, upload, id, now, reportError)),
  );
  for (const outcome of outcomes) if (outcome.status === 'rejected') reportError(outcome.reason);
}

/** Sends changed start lists and results of all events with a live results service. */
export function startEventIntegrationWorker(
  db: AppPrismaClient,
  upload: LiveResultsUploader,
  reportError: (error: unknown) => void,
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void>;
  const run = async () => {
    try {
      await runDueEventIntegrations(db, upload, reportError);
    } catch (error) {
      reportError(error);
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          running = run();
        }, TICK_MS);
        timer.unref();
      }
    }
  };
  running = run();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
