import { randomUUID } from 'node:crypto';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { logger } from '../../lib/logging.js';
import { getSharedRedis, withRedisDeadline } from '../../lib/redis.js';
import { utcDayPeriod, utcMonthPeriod } from '../../lib/redis-rate-limit.js';
import { mcpGrantsActive } from './mcp.metrics.js';
import { getMcpSettings } from './mcp-policy.service.js';

/**
 * Usage accounting (brief §18). Records hold metadata only — never prompts,
 * arguments, responses or tokens. Token figures are ESTIMATES from payload
 * size (~4 bytes per token); OFeed cannot see the AI assistant's real usage.
 */
export interface UsageRecordInput {
  userId: number | null;
  clientRowId: string | null;
  grantId: string | null;
  kind: 'PROTOCOL' | 'TOOL';
  method: string;
  toolName: string | null;
  outcome: UsageOutcome;
  errorCategory: string | null;
  durationMs: number;
  requestBytes: number;
  responseBytes: number;
  units: number;
  correlationId: string | null;
}

export type UsageOutcome =
  | 'success'
  | 'tool_error'
  | 'invalid_input'
  | 'denied'
  | 'not_found'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'unavailable'
  | 'timeout'
  | 'cancelled'
  | 'server_error'
  | 'unauthenticated';

export const estimateTokens = (bytes: number) => Math.ceil(Math.max(0, bytes) / 4);

const clamp = (value: number, max: number) =>
  Math.max(0, Math.min(max, Math.round(Number.isFinite(value) ? value : 0)));

const MAX_BUFFER = 5000;
let buffer: Prisma.McpUsageRecordCreateManyInput[] = [];
let flushing: Promise<void> | null = null;

export function recordUsage(input: UsageRecordInput) {
  if (buffer.length >= MAX_BUFFER) {
    // Never block requests on accounting; drop the oldest and log once per overflow.
    buffer.shift();
    logger.warn('MCP usage buffer full; dropping oldest record');
  }
  buffer.push({
    userId: input.userId,
    clientRowId: input.clientRowId,
    grantId: input.grantId,
    kind: input.kind,
    method: input.method.slice(0, 64),
    toolName: input.toolName?.slice(0, 64) ?? null,
    outcome: input.outcome,
    errorCategory: input.errorCategory?.slice(0, 32) ?? null,
    durationMs: clamp(input.durationMs, 4_000_000_000),
    requestBytes: clamp(input.requestBytes, 4_000_000_000),
    responseBytes: clamp(input.responseBytes, 4_000_000_000),
    estInputTokens: clamp(estimateTokens(input.requestBytes), 4_000_000_000),
    estOutputTokens: clamp(estimateTokens(input.responseBytes), 4_000_000_000),
    units: clamp(input.units, 65_535),
    correlationId: input.correlationId?.slice(0, 64) ?? null,
  });
}

/**
 * Drops records of accounts erased since they were buffered (GDPR erasure):
 * account deletion removes stored records, but calls still buffered on any
 * replica, or still in flight, would otherwise be written afterwards.
 */
async function withoutErasedUsers(
  db: AppPrismaClient,
  batch: Prisma.McpUsageRecordCreateManyInput[],
): Promise<Prisma.McpUsageRecordCreateManyInput[]> {
  const userIds = [
    ...new Set(batch.flatMap((record) => (record.userId == null ? [] : [record.userId]))),
  ];
  if (userIds.length === 0) return batch;
  const erased = await db.user.findMany({
    where: { id: { in: userIds }, deletedAt: { not: null } },
    select: { id: true },
  });
  if (erased.length === 0) return batch;
  const erasedIds = new Set(erased.map((user) => user.id));
  return batch.filter((record) => record.userId == null || !erasedIds.has(record.userId));
}

export async function flushUsage(db: AppPrismaClient): Promise<void> {
  if (flushing) return flushing;
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  flushing = withoutErasedUsers(db, batch)
    .then(async (kept) => {
      if (kept.length > 0) await db.mcpUsageRecord.createMany({ data: kept });
    })
    .catch((error: unknown) => {
      logger.error('MCP usage flush failed', {
        error: { message: error instanceof Error ? error.message : 'unknown' },
        context: { records: batch.length },
      });
      // Retry once on the next tick; keep the buffer bounded.
      buffer = [...batch, ...buffer].slice(-MAX_BUFFER);
    })
    .finally(() => {
      flushing = null;
    });
  return flushing;
}

/** Test seam. */
export function drainUsageBufferForTests() {
  const copy = buffer;
  buffer = [];
  return copy;
}

const LOCK_KEY = 'ofeed:mcp:rollup-lock';

async function withLeaderLock(task: () => Promise<void>): Promise<void> {
  const redis = getSharedRedis();
  const token = randomUUID();
  if (redis) {
    const acquired = await withRedisDeadline(
      redis.set(LOCK_KEY, token, { NX: true, PX: 10 * 60_000 }),
      1000,
    ).catch(() => null);
    if (acquired !== 'OK') return;
  }
  try {
    await task();
  } finally {
    if (redis) {
      await withRedisDeadline(
        redis.eval(
          "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) else return 0 end",
          { keys: [LOCK_KEY], arguments: [token] },
        ),
        1000,
      ).catch(() => undefined);
    }
  }
}

/** Recomputes daily rows for the given UTC days from raw records (idempotent). */
export async function rollupDays(db: AppPrismaClient, dayStarts: readonly number[]) {
  for (const start of dayStarts) {
    const from = new Date(start);
    const to = new Date(start + 86_400_000);
    const groups = await db.mcpUsageRecord.groupBy({
      by: ['userId', 'clientRowId', 'grantId', 'toolName', 'outcome'],
      where: { occurredAt: { gte: from, lt: to }, kind: 'TOOL', userId: { not: null } },
      _count: { _all: true },
      _sum: {
        units: true,
        requestBytes: true,
        responseBytes: true,
        estInputTokens: true,
        estOutputTokens: true,
        durationMs: true,
      },
      _max: { durationMs: true },
    });
    await db.$transaction(async (tx) => {
      await tx.mcpUsageDaily.deleteMany({ where: { day: from } });
      if (groups.length === 0) return;
      await tx.mcpUsageDaily.createMany({
        data: groups.map((group) => ({
          day: from,
          userId: group.userId ?? 0,
          clientRowId: group.clientRowId ?? '',
          grantId: group.grantId ?? '',
          toolName: group.toolName ?? '',
          outcome: group.outcome,
          calls: group._count._all,
          units: group._sum.units ?? 0,
          requestBytes: BigInt(group._sum.requestBytes ?? 0),
          responseBytes: BigInt(group._sum.responseBytes ?? 0),
          estInputTokens: BigInt(group._sum.estInputTokens ?? 0),
          estOutputTokens: BigInt(group._sum.estOutputTokens ?? 0),
          durationMsSum: BigInt(group._sum.durationMs ?? 0),
          durationMsMax: group._max.durationMs ?? 0,
        })),
      });
    });
  }
}

export async function rollupMonth(db: AppPrismaClient, monthStart: number) {
  const from = new Date(monthStart);
  const next = new Date(from);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const groups = await db.mcpUsageDaily.groupBy({
    by: ['userId', 'clientRowId', 'toolName', 'outcome'],
    where: { day: { gte: from, lt: next } },
    _sum: { calls: true, units: true, estInputTokens: true, estOutputTokens: true },
  });
  await db.$transaction(async (tx) => {
    await tx.mcpUsageMonthly.deleteMany({ where: { month: from } });
    if (groups.length === 0) return;
    await tx.mcpUsageMonthly.createMany({
      data: groups.map((group) => ({
        month: from,
        userId: group.userId,
        clientRowId: group.clientRowId,
        toolName: group.toolName,
        outcome: group.outcome,
        calls: group._sum.calls ?? 0,
        units: group._sum.units ?? 0,
        estInputTokens: group._sum.estInputTokens ?? BigInt(0),
        estOutputTokens: group._sum.estOutputTokens ?? BigInt(0),
      })),
    });
  });
}

/** Deletes expired data according to the configurable retention (GDPR data minimisation). */
export async function applyRetention(db: AppPrismaClient, now = Date.now()) {
  const { retention } = await getMcpSettings(db);
  const day = 86_400_000;
  const monthCutoff = new Date(now);
  monthCutoff.setUTCMonth(monthCutoff.getUTCMonth() - retention.monthlyAggregateMonths);
  await db.mcpUsageRecord.deleteMany({
    where: { occurredAt: { lt: new Date(now - retention.usageRecordDays * day) } },
  });
  await db.mcpUsageDaily.deleteMany({
    where: { day: { lt: new Date(now - retention.dailyAggregateDays * day) } },
  });
  await db.mcpUsageMonthly.deleteMany({ where: { month: { lt: monthCutoff } } });
  await db.auditLog.deleteMany({
    where: {
      occurredAt: { lt: new Date(now - retention.auditDays * day) },
      OR: [{ action: { startsWith: 'mcp.' } }, { action: { startsWith: 'connector.' } }],
    },
  });
  // Expired OAuth artefacts and drafts are useless after expiry.
  const expired = new Date(now - day);
  await db.connectorAuthRequest.deleteMany({ where: { expiresAt: { lt: expired } } });
  await db.connectorAuthCode.deleteMany({ where: { expiresAt: { lt: expired } } });
  await db.connectorRefreshToken.deleteMany({ where: { expiresAt: { lt: expired } } });
  await db.entryDraft.deleteMany({ where: { expiresAt: { lt: new Date(now) } } });
  await db.mcpOperationProposal.updateMany({
    where: { status: 'PENDING', expiresAt: { lt: new Date(now) } },
    data: { status: 'EXPIRED' },
  });
  await db.mcpOperationProposal.deleteMany({
    where: { createdAt: { lt: new Date(now - retention.auditDays * day) } },
  });
}

export async function runUsageMaintenance(db: AppPrismaClient, now = Date.now()) {
  await flushUsage(db);
  await withLeaderLock(async () => {
    const today = utcDayPeriod(now).startMs;
    const { retention } = await getMcpSettings(db);
    // Rebuilding a day replaces its aggregates; never rebuild one whose raw
    // records retention has already started deleting.
    const rawCutoff = now - retention.usageRecordDays * 86_400_000;
    await rollupDays(
      db,
      [today - 86_400_000, today].filter((day) => day >= rawCutoff),
    );
    const month = utcMonthPeriod(now).startMs;
    const previousMonth = utcMonthPeriod(month - 1).startMs;
    await rollupMonth(db, previousMonth);
    await rollupMonth(db, month);
    await applyRetention(db, now);
  });
  mcpGrantsActive.set(await db.connectorGrant.count({ where: { revokedAt: null } }));
}

/**
 * Keeps retention running while the connector is off, so data stored earlier is
 * still deleted on time (GDPR storage limitation). The deletes are idempotent,
 * so replicas need no leader lock.
 */
export function startMcpRetentionWorker(
  db: AppPrismaClient,
  onError: (error: unknown) => void,
): () => Promise<void> {
  const timer = setInterval(() => void applyRetention(db).catch(onError), 10 * 60_000);
  timer.unref();
  return async () => clearInterval(timer);
}

/** Starts the flush (2 s) and maintenance (10 min) loops; returns a stopper that flushes. */
export function startMcpUsageWorkers(
  db: AppPrismaClient,
  onError: (error: unknown) => void,
): () => Promise<void> {
  const flushTimer = setInterval(() => void flushUsage(db).catch(onError), 2000);
  flushTimer.unref();
  const maintenanceTimer = setInterval(
    () => void runUsageMaintenance(db).catch(onError),
    10 * 60_000,
  );
  maintenanceTimer.unref();
  return async () => {
    clearInterval(flushTimer);
    clearInterval(maintenanceTimer);
    await flushUsage(db).catch(onError);
  };
}
