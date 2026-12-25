import { describe, expect, it } from 'vitest';
import {
  SlidingWindowLimiter,
  allowReaction,
  IP_RULE,
  VIEWER_RULE,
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
  it('limits per viewer key', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    for (let i = 0; i < VIEWER_RULE.limit; i += 1) {
      expect(allowReaction('viewer', `10.0.0.${i}`, limiter)).toBe(true);
    }
    expect(allowReaction('viewer', '10.9.9.9', limiter)).toBe(false);
    limiter.stop();
  });

  it('limits per IP across viewer keys', () => {
    const limiter = new SlidingWindowLimiter(() => 0);
    for (let i = 0; i < IP_RULE.limit; i += 1) {
      expect(allowReaction(`viewer-${i}`, '10.0.0.1', limiter)).toBe(true);
    }
    expect(allowReaction('another', '10.0.0.1', limiter)).toBe(false);
    limiter.stop();
  });
});
