import { createHash } from 'node:crypto';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { getSharedRedis } from '../../lib/redis.js';
import {
  MemoryMultiLimiter,
  RedisMultiLimiter,
  utcDayPeriod,
  utcMonthPeriod,
  type LimitDecision,
  type LimitRule,
  type MultiLimiter,
} from '../../lib/redis-rate-limit.js';
import { mcpRedisFailures } from './mcp.metrics.js';
import type { McpLimits, UserLimitOverrides } from './mcp-policy.service.js';

const PREFIX = 'ofeed:mcp:';
const MINUTE = 60_000;
const QUOTA_DAY_TTL_MS = 2 * 86_400_000;
const QUOTA_MONTH_TTL_MS = 33 * 86_400_000;

export type ToolCategory = 'read' | 'write' | 'analytics';

export class LimitExceededError extends Error {
  constructor(
    readonly kind: 'rate' | 'quota' | 'concurrency',
    readonly ruleId: string,
    readonly retryAfterMs: number,
  ) {
    super(kind === 'quota' ? 'Usage quota exhausted' : 'Rate limit exceeded');
    this.name = 'LimitExceededError';
  }
}

/** Enforcement could not be guaranteed (Redis unavailable) for an operation that must fail closed. */
export class EnforcementUnavailableError extends Error {
  constructor() {
    super('Usage enforcement is temporarily unavailable');
    this.name = 'EnforcementUnavailableError';
  }
}

const memoryFallback = new MemoryMultiLimiter();
let limiterOverride: { limiter: MultiLimiter; distributed: boolean } | undefined;

/** Distributed limiter when Redis is ready; otherwise the strict per-replica fallback. */
export function currentLimiter(): { limiter: MultiLimiter; distributed: boolean } {
  if (limiterOverride) return limiterOverride;
  const client = getSharedRedis();
  if (client) return { limiter: new RedisMultiLimiter(client), distributed: true };
  return { limiter: memoryFallback, distributed: false };
}

/** Test seam. */
export function setLimiterForTests(
  value: { limiter: MultiLimiter; distributed: boolean } | undefined,
) {
  limiterOverride = value;
}

export const hashKeyPart = (value: string) =>
  createHash('sha256').update(value).digest('base64url').slice(0, 22);

async function consumeOrFallback(
  rules: LimitRule[],
  failClosed: boolean,
  now: number,
): Promise<LimitDecision> {
  const { limiter, distributed } = currentLimiter();
  // Binding or security-sensitive operations never run on per-replica counters.
  if (!distributed && failClosed) throw new EnforcementUnavailableError();
  try {
    return await limiter.consume(rules, now);
  } catch {
    mcpRedisFailures.inc();
    if (failClosed) throw new EnforcementUnavailableError();
    return memoryFallback.consume(rules, now);
  }
}

export interface TransportLimitInput {
  limits: McpLimits;
  userId: number;
  grantId: string;
  clientRowId: string;
  clientPerMinute?: number;
  userOverrides: UserLimitOverrides;
  ip: string | null;
}

/** Every authenticated HTTP request to /mcp, before any MCP processing. */
export async function enforceTransportLimits(input: TransportLimitInput, now = Date.now()) {
  const { distributed } = currentLimiter();
  const userLimit = input.userOverrides.userPerMinute ?? input.limits.userPerMinute;
  const rules: LimitRule[] = [
    {
      kind: 'sliding',
      id: 'global',
      key: `${PREFIX}g`,
      limit: input.limits.globalPerMinute,
      windowMs: MINUTE,
      cost: 1,
    },
    {
      kind: 'sliding',
      id: 'user',
      key: `${PREFIX}u:${input.userId}`,
      limit: distributed ? userLimit : Math.min(userLimit, input.limits.fallbackUserPerMinute),
      windowMs: MINUTE,
      cost: 1,
    },
    {
      kind: 'sliding',
      id: 'grant',
      key: `${PREFIX}gr:${input.grantId}`,
      limit: input.limits.grantPerMinute,
      windowMs: MINUTE,
      cost: 1,
    },
    {
      kind: 'sliding',
      id: 'client',
      key: `${PREFIX}c:${input.clientRowId}`,
      limit: input.clientPerMinute ?? input.limits.clientPerMinute,
      windowMs: MINUTE,
      cost: 1,
    },
  ];
  if (input.ip) {
    rules.push({
      kind: 'sliding',
      id: 'ip',
      key: `${PREFIX}ip:${hashKeyPart(input.ip)}`,
      limit: input.limits.ipPerMinute,
      windowMs: MINUTE,
      cost: 1,
    });
  }
  const decision = await consumeOrFallback(rules, false, now);
  if (!decision.allowed)
    throw new LimitExceededError('rate', decision.ruleId ?? 'unknown', decision.retryAfterMs);
}

export interface ToolLimitInput {
  limits: McpLimits;
  userId: number;
  toolName: string;
  category: ToolCategory;
  /** Financially binding or security-sensitive: never runs without distributed enforcement. */
  failClosed: boolean;
  units: number;
  toolPerMinute: number | null;
  userOverrides: UserLimitOverrides;
}

export function quotaKeys(userId: number, now: number) {
  const day = utcDayPeriod(now);
  const month = utcMonthPeriod(now);
  return {
    day: {
      key: `${PREFIX}q:d:${userId}:${day.label}`,
      resetAtMs: day.resetAtMs,
      ttlMs: QUOTA_DAY_TTL_MS,
    },
    month: {
      key: `${PREFIX}q:m:${userId}:${month.label}`,
      resetAtMs: month.resetAtMs,
      ttlMs: QUOTA_MONTH_TTL_MS,
    },
  };
}

/**
 * Per-call limits and quota reservation. Quotas are keyed by user only, so token
 * refresh, reconnecting, another client, a new session, another IP or a replica
 * restart never reset them.
 */
export async function enforceToolLimits(input: ToolLimitInput, now = Date.now()) {
  const keys = quotaKeys(input.userId, now);
  const rules: LimitRule[] = [];
  if (input.toolPerMinute) {
    rules.push({
      kind: 'sliding',
      id: 'tool',
      key: `${PREFIX}t:${input.toolName}:${input.userId}`,
      limit: input.toolPerMinute,
      windowMs: MINUTE,
      cost: 1,
    });
  }
  if (input.category === 'analytics') {
    rules.push({
      kind: 'sliding',
      id: 'analytics',
      key: `${PREFIX}a:${input.userId}`,
      limit: input.limits.analyticsPerUserPerMinute,
      windowMs: MINUTE,
      cost: 1,
    });
  }
  if (input.category === 'write') {
    rules.push({
      kind: 'sliding',
      id: 'writes',
      key: `${PREFIX}w:${input.userId}`,
      limit: input.limits.writesPerUserPerMinute,
      windowMs: MINUTE,
      cost: 1,
    });
  }
  rules.push(
    {
      kind: 'fixed',
      id: 'daily_quota',
      key: keys.day.key,
      limit: input.userOverrides.dailyUnits ?? input.limits.dailyUnits,
      ttlMs: keys.day.ttlMs,
      cost: input.units,
      resetAtMs: keys.day.resetAtMs,
    },
    {
      kind: 'fixed',
      id: 'monthly_quota',
      key: keys.month.key,
      limit: input.userOverrides.monthlyUnits ?? input.limits.monthlyUnits,
      ttlMs: keys.month.ttlMs,
      cost: input.units,
      resetAtMs: keys.month.resetAtMs,
    },
  );
  const decision = await consumeOrFallback(rules, input.failClosed, now);
  if (!decision.allowed) {
    const quota = (decision.ruleId ?? '').endsWith('_quota');
    throw new LimitExceededError(
      quota ? 'quota' : 'rate',
      decision.ruleId ?? 'unknown',
      decision.retryAfterMs,
    );
  }
}

/** Adjusts the reserved units once the actual charge is known (negative = refund). */
export async function adjustQuota(userId: number, delta: number, now = Date.now()) {
  if (delta === 0) return;
  const keys = quotaKeys(userId, now);
  const { limiter } = currentLimiter();
  try {
    await limiter.adjust(keys.day.key, delta, keys.day.ttlMs);
    await limiter.adjust(keys.month.key, delta, keys.month.ttlMs);
  } catch {
    mcpRedisFailures.inc();
  }
}

export async function readQuotaUsage(userId: number, now = Date.now()) {
  const keys = quotaKeys(userId, now);
  const { limiter, distributed } = currentLimiter();
  try {
    const [day, month] = await Promise.all([
      limiter.read(keys.day.key),
      limiter.read(keys.month.key),
    ]);
    return {
      day,
      month,
      dayResetAt: keys.day.resetAtMs,
      monthResetAt: keys.month.resetAtMs,
      distributed,
    };
  } catch {
    mcpRedisFailures.inc();
    return null;
  }
}

const seeded = new Set<string>();

/**
 * A lost Redis counter (flush, failover) would otherwise reset the quota. On the
 * first use of a period key per replica, raise it to the units already recorded
 * in the database for that period.
 */
export async function seedQuotaFromDatabase(db: AppPrismaClient, userId: number, now = Date.now()) {
  const keys = quotaKeys(userId, now);
  const marker = `${keys.day.key}|${keys.month.key}`;
  if (seeded.has(marker)) return;
  const { limiter, distributed } = currentLimiter();
  if (!distributed) return;
  try {
    const [dayCurrent, monthCurrent] = await Promise.all([
      limiter.read(keys.day.key),
      limiter.read(keys.month.key),
    ]);
    const day = utcDayPeriod(now);
    const month = utcMonthPeriod(now);
    const [dayRecorded, monthRecorded] = await Promise.all([
      db.mcpUsageRecord.aggregate({
        where: { userId, occurredAt: { gte: new Date(day.startMs) } },
        _sum: { units: true },
      }),
      db.mcpUsageDaily.aggregate({
        where: { userId, day: { gte: new Date(month.startMs), lt: new Date(day.startMs) } },
        _sum: { units: true },
      }),
    ]);
    const dayUnits = dayRecorded._sum.units ?? 0;
    const monthUnits = (monthRecorded._sum.units ?? 0) + dayUnits;
    if (dayUnits > dayCurrent)
      await limiter.adjust(keys.day.key, dayUnits - dayCurrent, keys.day.ttlMs);
    if (monthUnits > monthCurrent) {
      await limiter.adjust(keys.month.key, monthUnits - monthCurrent, keys.month.ttlMs);
    }
    if (seeded.size > 100_000) seeded.clear();
    seeded.add(marker);
  } catch {
    mcpRedisFailures.inc();
  }
}

export async function acquireConcurrencyLease(
  userId: number,
  leaseId: string,
  limit: number,
  ttlMs: number,
  failClosed: boolean,
  now = Date.now(),
): Promise<() => Promise<void>> {
  const key = `${PREFIX}cc:${userId}`;
  const { limiter, distributed } = currentLimiter();
  if (!distributed && failClosed) throw new EnforcementUnavailableError();
  let active: MultiLimiter = limiter;
  let acquired: boolean;
  try {
    acquired = await limiter.acquireLease(key, leaseId, limit, ttlMs, now);
  } catch {
    mcpRedisFailures.inc();
    if (failClosed) throw new EnforcementUnavailableError();
    active = memoryFallback;
    acquired = await memoryFallback.acquireLease(key, leaseId, limit, ttlMs, now);
  }
  if (!acquired) throw new LimitExceededError('concurrency', 'concurrency', 1000);
  return async () => {
    try {
      await active.releaseLease(key, leaseId);
    } catch {
      mcpRedisFailures.inc();
    }
  };
}

export type OAuthEndpoint = 'authorize' | 'token' | 'register' | 'revoke';

const OAUTH_LIMITS: Record<OAuthEndpoint, { perIpPerMinute: number; failClosed: boolean }> = {
  authorize: { perIpPerMinute: 30, failClosed: false },
  token: { perIpPerMinute: 60, failClosed: true },
  register: { perIpPerMinute: 5, failClosed: true },
  revoke: { perIpPerMinute: 30, failClosed: false },
};

/** Abuse prevention for OAuth endpoints, separate from MCP usage quotas. */
export async function enforceOAuthEndpointLimit(
  endpoint: OAuthEndpoint,
  ip: string | null,
  clientId: string | null,
  now = Date.now(),
) {
  const config = OAUTH_LIMITS[endpoint];
  const rules: LimitRule[] = [
    {
      kind: 'sliding',
      id: `oauth_${endpoint}_ip`,
      key: `${PREFIX}oa:${endpoint}:ip:${hashKeyPart(ip ?? 'unknown')}`,
      limit: config.perIpPerMinute,
      windowMs: MINUTE,
      cost: 1,
    },
  ];
  if (clientId) {
    rules.push({
      kind: 'sliding',
      id: `oauth_${endpoint}_client`,
      key: `${PREFIX}oa:${endpoint}:c:${hashKeyPart(clientId)}`,
      limit: config.perIpPerMinute * 4,
      windowMs: MINUTE,
      cost: 1,
    });
  }
  const decision = await consumeOrFallback(rules, config.failClosed, now);
  if (!decision.allowed)
    throw new LimitExceededError('rate', decision.ruleId ?? 'unknown', decision.retryAfterMs);
}
