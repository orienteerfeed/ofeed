import { describe, expect, it } from 'vitest';
import {
  MemoryMultiLimiter,
  utcDayPeriod,
  utcMonthPeriod,
  type LimitRule,
} from '../redis-rate-limit.js';

const sliding = (id: string, key: string, limit: number, cost = 1): LimitRule => ({
  kind: 'sliding',
  id,
  key,
  limit,
  windowMs: 60_000,
  cost,
});

describe('MemoryMultiLimiter', () => {
  it('applies all rules atomically: a rejection consumes nothing', async () => {
    const limiter = new MemoryMultiLimiter();
    const now = 1_000_000;
    const rules = [sliding('user', 'u:1', 10), sliding('tool', 't:1', 2)];
    expect((await limiter.consume(rules, now)).allowed).toBe(true);
    expect((await limiter.consume(rules, now + 1)).allowed).toBe(true);
    const rejected = await limiter.consume(rules, now + 2);
    expect(rejected).toMatchObject({ allowed: false, ruleId: 'tool' });
    expect(rejected.retryAfterMs).toBeGreaterThan(0);
    // The user bucket was not charged by the rejected call: 8 more user-only calls fit.
    for (let index = 0; index < 8; index += 1) {
      expect((await limiter.consume([sliding('user', 'u:1', 10)], now + 3 + index)).allowed).toBe(
        true,
      );
    }
    expect((await limiter.consume([sliding('user', 'u:1', 10)], now + 20)).allowed).toBe(false);
  });

  it('shares a user bucket across grants and sessions (keyed by user, not token)', async () => {
    const limiter = new MemoryMultiLimiter();
    const now = 5_000_000;
    const forGrant = (grant: string) => [
      sliding('user', 'u:7', 3),
      sliding('grant', `g:${grant}`, 100),
    ];
    expect((await limiter.consume(forGrant('a'), now)).allowed).toBe(true);
    expect((await limiter.consume(forGrant('b'), now)).allowed).toBe(true);
    expect((await limiter.consume(forGrant('c'), now)).allowed).toBe(true);
    expect(await limiter.consume(forGrant('d'), now)).toMatchObject({
      allowed: false,
      ruleId: 'user',
    });
  });

  it('slides the window', async () => {
    const limiter = new MemoryMultiLimiter();
    const rule = [sliding('user', 'u:2', 2)];
    expect((await limiter.consume(rule, 0)).allowed).toBe(true);
    expect((await limiter.consume(rule, 1)).allowed).toBe(true);
    expect((await limiter.consume(rule, 2)).allowed).toBe(false);
    expect((await limiter.consume(rule, 200_000)).allowed).toBe(true);
  });

  it('enforces weighted fixed quotas until the UTC period resets', async () => {
    const now = Date.UTC(2026, 11, 19, 23, 59, 0);
    const limiter = new MemoryMultiLimiter(() => now);
    const day = utcDayPeriod(now);
    const quota = (cost: number): LimitRule => ({
      kind: 'fixed',
      id: 'daily_quota',
      key: `q:${day.startMs}`,
      limit: 20,
      ttlMs: 2 * 86_400_000,
      resetAtMs: day.resetAtMs,
      cost,
    });
    expect((await limiter.consume([quota(15)], now)).allowed).toBe(true);
    const rejected = await limiter.consume([quota(10)], now);
    expect(rejected).toMatchObject({ allowed: false, ruleId: 'daily_quota' });
    expect(rejected.retryAfterMs).toBeLessThanOrEqual(60_000);
    await limiter.adjust(`q:${day.startMs}`, -10, 2 * 86_400_000);
    expect(await limiter.read(`q:${day.startMs}`)).toBe(5);
    expect(utcMonthPeriod(now).resetAtMs).toBe(Date.UTC(2027, 0, 1));
  });

  it('limits concurrent leases and frees them on release or expiry', async () => {
    const limiter = new MemoryMultiLimiter();
    expect(await limiter.acquireLease('c:1', 'a', 2, 10_000, 0)).toBe(true);
    expect(await limiter.acquireLease('c:1', 'b', 2, 10_000, 0)).toBe(true);
    expect(await limiter.acquireLease('c:1', 'c', 2, 10_000, 1)).toBe(false);
    await limiter.releaseLease('c:1', 'a');
    expect(await limiter.acquireLease('c:1', 'c', 2, 10_000, 2)).toBe(true);
    expect(await limiter.acquireLease('c:1', 'd', 2, 10_000, 20_000)).toBe(true);
  });
});
