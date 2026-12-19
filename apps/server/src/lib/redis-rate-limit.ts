import type { RedisClient } from './redis.js';
import { withRedisDeadline } from './redis.js';

/**
 * Atomic multi-dimension limiter (ADR 0037).
 *
 * A request is checked against every applicable rule at once and counted only
 * when all of them pass, so a rejection by one dimension never consumes
 * budget in another. Two rule kinds:
 *
 * - `sliding`: sliding-window approximation over two fixed windows
 *   (previous window weighted by the remaining fraction of the current one).
 * - `fixed`: a counter keyed by an explicit period (UTC day or month) that
 *   expires after `ttlMs`; used for usage-unit quotas.
 *
 * Standalone Redis (or Sentinel) is required: rule keys for one request may
 * hash to different Cluster slots.
 */
export type LimitRule =
  | { kind: 'sliding'; id: string; key: string; limit: number; windowMs: number; cost: number }
  | {
      kind: 'fixed';
      id: string;
      key: string;
      limit: number;
      ttlMs: number;
      cost: number;
      resetAtMs: number;
    };

export interface LimitDecision {
  allowed: boolean;
  /** Set when rejected: the first rule that would be exceeded. */
  ruleId: string | null;
  retryAfterMs: number;
}

const ALLOWED: LimitDecision = { allowed: true, ruleId: null, retryAfterMs: 0 };

export interface MultiLimiter {
  consume(rules: readonly LimitRule[], nowMs: number): Promise<LimitDecision>;
  /** Adjusts fixed counters after the fact (refunds are negative). Never rejects. */
  adjust(key: string, delta: number, ttlMs: number): Promise<void>;
  /** Reads a fixed counter (0 when missing). */
  read(key: string): Promise<number>;
  acquireLease(
    key: string,
    leaseId: string,
    limit: number,
    ttlMs: number,
    nowMs: number,
  ): Promise<boolean>;
  releaseLease(key: string, leaseId: string): Promise<void>;
}

function slidingKeys(rule: Extract<LimitRule, { kind: 'sliding' }>, nowMs: number) {
  const window = Math.floor(nowMs / rule.windowMs);
  return { current: `${rule.key}:${window}`, previous: `${rule.key}:${window - 1}` };
}

// KEYS: per rule two keys (current, previous; previous is '' placeholder for fixed rules).
// ARGV: now, ruleCount, then per rule: kind(1=sliding,2=fixed), limit, windowOrTtl, cost, resetAt.
const CONSUME_SCRIPT = `
local now = tonumber(ARGV[1])
local count = tonumber(ARGV[2])
for i = 1, count do
  local base = 2 + (i - 1) * 5
  local kind = tonumber(ARGV[base + 1])
  local limit = tonumber(ARGV[base + 2])
  local span = tonumber(ARGV[base + 3])
  local cost = tonumber(ARGV[base + 4])
  local resetAt = tonumber(ARGV[base + 5])
  local current = tonumber(redis.call('GET', KEYS[(i - 1) * 2 + 1]) or '0')
  if kind == 1 then
    local previous = tonumber(redis.call('GET', KEYS[(i - 1) * 2 + 2]) or '0')
    local elapsed = now % span
    local estimate = previous * ((span - elapsed) / span) + current
    if estimate + cost > limit then
      return {0, i, span - elapsed}
    end
  else
    if current + cost > limit then
      return {0, i, math.max(resetAt - now, 1000)}
    end
  end
end
for i = 1, count do
  local base = 2 + (i - 1) * 5
  local kind = tonumber(ARGV[base + 1])
  local span = tonumber(ARGV[base + 3])
  local cost = tonumber(ARGV[base + 4])
  if cost > 0 then
    local key = KEYS[(i - 1) * 2 + 1]
    redis.call('INCRBY', key, cost)
    if kind == 1 then
      redis.call('PEXPIRE', key, span * 2)
    else
      redis.call('PEXPIRE', key, span)
    end
  end
end
return {1, 0, 0}
`;

const LEASE_ACQUIRE_SCRIPT = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then
  return 0
end
redis.call('ZADD', KEYS[1], tonumber(ARGV[1]) + tonumber(ARGV[4]), ARGV[2])
redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[4]) * 2)
return 1
`;

export class RedisMultiLimiter implements MultiLimiter {
  constructor(
    private readonly client: RedisClient,
    private readonly deadlineMs = 250,
  ) {}

  async consume(rules: readonly LimitRule[], nowMs: number): Promise<LimitDecision> {
    if (rules.length === 0) return ALLOWED;
    const keys: string[] = [];
    const args: string[] = [String(nowMs), String(rules.length)];
    for (const rule of rules) {
      if (rule.kind === 'sliding') {
        const { current, previous } = slidingKeys(rule, nowMs);
        keys.push(current, previous);
        args.push('1', String(rule.limit), String(rule.windowMs), String(rule.cost), '0');
      } else {
        keys.push(rule.key, `${rule.key}:unused`);
        args.push(
          '2',
          String(rule.limit),
          String(rule.ttlMs),
          String(rule.cost),
          String(rule.resetAtMs),
        );
      }
    }
    const raw = (await withRedisDeadline(
      this.client.eval(CONSUME_SCRIPT, { keys, arguments: args }),
      this.deadlineMs,
    )) as unknown;
    if (!Array.isArray(raw) || raw.length !== 3) throw new Error('Unexpected limiter reply');
    const [allowed, index, retry] = raw.map((value) => Number(value));
    if (allowed === 1) return ALLOWED;
    const rule = rules[(index ?? 1) - 1];
    return {
      allowed: false,
      ruleId: rule?.id ?? 'unknown',
      retryAfterMs: Math.max(1, Math.ceil(retry ?? 1000)),
    };
  }

  async adjust(key: string, delta: number, ttlMs: number): Promise<void> {
    if (delta === 0) return;
    await withRedisDeadline(
      this.client.multi().incrBy(key, delta).pExpire(key, ttlMs).exec(),
      this.deadlineMs,
    );
  }

  async read(key: string): Promise<number> {
    const value = await withRedisDeadline(this.client.get(key), this.deadlineMs);
    const parsed = Number(value ?? 0);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  async acquireLease(key: string, leaseId: string, limit: number, ttlMs: number, nowMs: number) {
    const result = await withRedisDeadline(
      this.client.eval(LEASE_ACQUIRE_SCRIPT, {
        keys: [key],
        arguments: [String(nowMs), leaseId, String(limit), String(ttlMs)],
      }),
      this.deadlineMs,
    );
    return Number(result) === 1;
  }

  async releaseLease(key: string, leaseId: string): Promise<void> {
    await withRedisDeadline(this.client.zRem(key, leaseId), this.deadlineMs);
  }
}

/**
 * Same semantics in process memory. Used for tests and as the strict per-replica
 * fallback for read-only traffic while Redis is unavailable.
 */
export class MemoryMultiLimiter implements MultiLimiter {
  private readonly counters = new Map<string, { value: number; expiresAt: number }>();
  private readonly leases = new Map<string, Map<string, number>>();

  constructor(private readonly clock: () => number = Date.now) {}

  private get(key: string, now: number): number {
    const entry = this.counters.get(key);
    if (!entry) return 0;
    if (entry.expiresAt <= now) {
      this.counters.delete(key);
      return 0;
    }
    return entry.value;
  }

  private incr(key: string, delta: number, ttlMs: number, now: number) {
    this.counters.set(key, { value: this.get(key, now) + delta, expiresAt: now + ttlMs });
  }

  async consume(rules: readonly LimitRule[], nowMs: number): Promise<LimitDecision> {
    for (const rule of rules) {
      if (rule.kind === 'sliding') {
        const { current, previous } = slidingKeys(rule, nowMs);
        const elapsed = nowMs % rule.windowMs;
        const estimate =
          this.get(previous, nowMs) * ((rule.windowMs - elapsed) / rule.windowMs) +
          this.get(current, nowMs);
        if (estimate + rule.cost > rule.limit) {
          return { allowed: false, ruleId: rule.id, retryAfterMs: rule.windowMs - elapsed };
        }
      } else if (this.get(rule.key, nowMs) + rule.cost > rule.limit) {
        return {
          allowed: false,
          ruleId: rule.id,
          retryAfterMs: Math.max(rule.resetAtMs - nowMs, 1000),
        };
      }
    }
    for (const rule of rules) {
      if (rule.cost <= 0) continue;
      if (rule.kind === 'sliding') {
        this.incr(slidingKeys(rule, nowMs).current, rule.cost, rule.windowMs * 2, nowMs);
      } else {
        this.incr(rule.key, rule.cost, rule.ttlMs, nowMs);
      }
    }
    return ALLOWED;
  }

  async adjust(key: string, delta: number, ttlMs: number): Promise<void> {
    if (delta === 0) return;
    this.incr(key, delta, ttlMs, this.clock());
  }

  async read(key: string): Promise<number> {
    return this.get(key, this.clock());
  }

  async acquireLease(key: string, leaseId: string, limit: number, ttlMs: number, nowMs: number) {
    const set = this.leases.get(key) ?? new Map<string, number>();
    for (const [id, expiresAt] of set) if (expiresAt <= nowMs) set.delete(id);
    if (set.size >= limit) {
      this.leases.set(key, set);
      return false;
    }
    set.set(leaseId, nowMs + ttlMs);
    this.leases.set(key, set);
    return true;
  }

  async releaseLease(key: string, leaseId: string): Promise<void> {
    this.leases.get(key)?.delete(leaseId);
  }
}

/** UTC calendar periods used for quota keys and reset times. */
export function utcDayPeriod(nowMs: number) {
  const date = new Date(nowMs);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  return {
    label: new Date(start).toISOString().slice(0, 10),
    startMs: start,
    resetAtMs: start + 86_400_000,
  };
}

export function utcMonthPeriod(nowMs: number) {
  const date = new Date(nowMs);
  const start = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
  const next = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
  return { label: new Date(start).toISOString().slice(0, 7), startMs: start, resetAtMs: next };
}
