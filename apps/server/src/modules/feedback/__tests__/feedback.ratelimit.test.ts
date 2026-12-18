import { describe, expect, it } from 'vitest';

import { createFeedbackRateLimiter } from '../feedback.ratelimit.js';

const HOUR = 3_600_000;

describe('createFeedbackRateLimiter', () => {
  const make = (hourly = 5, daily = 20) =>
    createFeedbackRateLimiter({ hourly: () => hourly, daily: () => daily });

  it('allows the hourly budget then blocks with Retry-After', () => {
    const limiter = make();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) expect(limiter.consume('ip', t0 + i).allowed).toBe(true);
    const blocked = limiter.consume('ip', t0 + 10);
    expect(blocked.allowed).toBe(false);
    if (blocked.allowed === false) {
      expect(blocked.retryAfterSeconds).toBeGreaterThan(3500);
      expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(3600);
    }
  });

  it('slides: allowed again after the window passes', () => {
    const limiter = make();
    const t0 = 0;
    for (let i = 0; i < 5; i++) limiter.consume('ip', t0);
    expect(limiter.consume('ip', t0 + HOUR - 1).allowed).toBe(false);
    expect(limiter.consume('ip', t0 + HOUR + 1).allowed).toBe(true);
  });

  it('enforces the daily budget across hours', () => {
    const limiter = make(5, 7);
    let now = 0;
    for (let i = 0; i < 7; i++) {
      expect(limiter.consume('ip', now).allowed).toBe(true);
      now += HOUR + 1; // never trips the hourly limit
    }
    expect(limiter.consume('ip', now).allowed).toBe(false);
  });

  it('keeps keys independent and does not count rejected attempts', () => {
    const limiter = make(1, 5);
    expect(limiter.consume('a', 0).allowed).toBe(true);
    expect(limiter.consume('a', 1).allowed).toBe(false);
    expect(limiter.consume('b', 1).allowed).toBe(true);
    expect(limiter.consume('a', HOUR + 1).allowed).toBe(true);
  });
});
