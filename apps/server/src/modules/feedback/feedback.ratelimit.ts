const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SWEEP_THRESHOLD = 10_000;

export type RateLimitDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export type FeedbackRateLimiter = {
  consume: (key: string, now?: number) => RateLimitDecision;
  reset: () => void;
};

/**
 * In-memory sliding-window log, per key, with an hourly and a daily budget.
 * State is per process: with several replicas the effective limit is multiplied.
 * Only the timestamps of the last 24 h are kept; no IP is persisted.
 */
export function createFeedbackRateLimiter(limits: {
  hourly: () => number;
  daily: () => number;
}): FeedbackRateLimiter {
  const hits = new Map<string, number[]>();

  function sweep(now: number): void {
    for (const [key, timestamps] of hits) {
      const last = timestamps[timestamps.length - 1];
      if (last === undefined || last <= now - DAY_MS) hits.delete(key);
    }
  }

  return {
    consume(key, now = Date.now()) {
      if (hits.size > SWEEP_THRESHOLD) sweep(now);
      const timestamps = (hits.get(key) ?? []).filter((t) => t > now - DAY_MS);
      const inHour = timestamps.filter((t) => t > now - HOUR_MS);

      let retryAfterMs = 0;
      if (inHour.length >= limits.hourly()) {
        const oldest = inHour[inHour.length - limits.hourly()] as number;
        retryAfterMs = Math.max(retryAfterMs, oldest + HOUR_MS - now);
      }
      if (timestamps.length >= limits.daily()) {
        const oldest = timestamps[timestamps.length - limits.daily()] as number;
        retryAfterMs = Math.max(retryAfterMs, oldest + DAY_MS - now);
      }
      if (retryAfterMs > 0) {
        hits.set(key, timestamps);
        return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)) };
      }

      timestamps.push(now);
      hits.set(key, timestamps);
      return { allowed: true };
    },
    reset() {
      hits.clear();
    },
  };
}
