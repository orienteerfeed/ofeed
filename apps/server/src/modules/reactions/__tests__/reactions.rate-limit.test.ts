import { describe, expect, it } from 'vitest';
import {
  COMPETITOR_RULE,
  IP_RULE,
  SlidingWindowLimiter,
  VIEWER_RULE,
  allowReaction,
} from '../reactions.rate-limit.js';

describe('SlidingWindowLimiter', () => {
  it('blocks after the limit and recovers when the window passes', () => {
    let now = 0;
    const limiter = new SlidingWindowLimiter(() => now);
    const rule = { limit: 2, windowMs: 1000 };
    expect(limiter.consume('k', rule)).toBe(true);
    expect(limiter.consume('k', rule)).toBe(true);
    expect(limiter.consume('k', rule)).toBe(false);
    now = 1001;
    expect(limiter.consume('k', rule)).toBe(true);
    limiter.stop();
  });

  it('sweeps idle keys', () => {
    let now = 0;
    const limiter = new SlidingWindowLimiter(() => now);
    limiter.consume('a', { limit: 1, windowMs: 1000 });
    now = 5000;
    limiter.sweep(1000);
    expect(limiter.size).toBe(0);
    limiter.stop();
  });
});

describe('allowReaction', () => {
  const keys = (over: Partial<Parameters<typeof allowReaction>[0]> = {}) => ({
    viewerId: 'viewer',
    ip: '10.0.0.1',
    competitorId: 1,
    eventId: 'evt',
    ...over,
  });

  it('limits per viewer key', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    for (let i = 0; i < VIEWER_RULE.limit; i += 1) {
      expect(allowReaction(keys({ ip: `10.0.${i}.1`, competitorId: i }), limiter)).toBe(true);
    }
    expect(allowReaction(keys({ ip: '10.9.9.9', competitorId: 999 }), limiter)).toBe(false);
    limiter.stop();
  });

  it('limits per IP even when the viewer key is rotated', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    for (let i = 0; i < IP_RULE.limit; i += 1) {
      expect(allowReaction(keys({ viewerId: `viewer-${i}`, competitorId: i }), limiter)).toBe(true);
    }
    expect(allowReaction(keys({ viewerId: 'another', competitorId: 9999 }), limiter)).toBe(false);
    limiter.stop();
  });

  it('caps one competitor even when both viewer key and IP are rotated', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    for (let i = 0; i < COMPETITOR_RULE.limit; i += 1) {
      expect(allowReaction(keys({ viewerId: `v${i}`, ip: `10.1.${i % 250}.${i}` }), limiter)).toBe(
        true,
      );
    }
    expect(allowReaction(keys({ viewerId: 'new', ip: '10.2.0.1' }), limiter)).toBe(false);
    limiter.stop();
  });

  it('skips the shared IP bucket when no trustworthy address exists', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    for (let i = 0; i < IP_RULE.limit + 5; i += 1) {
      expect(allowReaction(keys({ viewerId: `v${i}`, ip: null, competitorId: i }), limiter)).toBe(
        true,
      );
    }
    limiter.stop();
  });
});
