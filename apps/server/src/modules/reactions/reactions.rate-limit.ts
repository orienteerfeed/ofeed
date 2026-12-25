/**
 * In-memory sliding-window limiter (per replica). Keys exist only for the window length and
 * never reach the reaction tables (ADR 0035). IPs are used as transient keys only.
 */
export type RateLimitRule = { limit: number; windowMs: number };

export const VIEWER_RULE: RateLimitRule = { limit: 30, windowMs: 60_000 };
export const IP_RULE: RateLimitRule = { limit: 120, windowMs: 60_000 };

export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private sweeper: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly now: () => number = Date.now) {}

  /** Records a hit; returns false when the rule is exceeded (the hit is not counted then). */
  consume(key: string, rule: RateLimitRule): boolean {
    this.ensureSweeper(rule.windowMs);
    const now = this.now();
    const recent = (this.hits.get(key) ?? []).filter((at) => now - at < rule.windowMs);
    if (recent.length >= rule.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }

  sweep(windowMs: number): void {
    const now = this.now();
    for (const [key, times] of this.hits) {
      const recent = times.filter((at) => now - at < windowMs);
      if (recent.length) this.hits.set(key, recent);
      else this.hits.delete(key);
    }
  }

  get size(): number {
    return this.hits.size;
  }

  stop(): void {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = undefined;
  }

  private ensureSweeper(windowMs: number): void {
    if (this.sweeper) return;
    this.sweeper = setInterval(() => this.sweep(windowMs), 60_000);
    this.sweeper.unref();
  }
}

export const reactionLimiter = new SlidingWindowLimiter();

/** Backstops that hold even when viewer keys and IPs are rotated by a client. */
export const COMPETITOR_RULE: RateLimitRule = { limit: 300, windowMs: 60_000 };
export const EVENT_RULE: RateLimitRule = { limit: 3000, windowMs: 60_000 };

export type ReactionLimitKeys = {
  viewerId: string;
  /** Null when no trustworthy client address exists; the shared IP bucket is then skipped. */
  ip: string | null;
  competitorId: number;
  eventId: string;
};

/**
 * Checks every bucket. Viewer keys are client-chosen, so the IP, per-competitor and per-event
 * caps are what bound a client that rotates them. Returns false when any bucket is exceeded.
 */
export function allowReaction(
  keys: ReactionLimitKeys,
  limiter: SlidingWindowLimiter = reactionLimiter,
): boolean {
  return (
    limiter.consume(`v:${keys.viewerId}`, VIEWER_RULE) &&
    (keys.ip === null || limiter.consume(`ip:${keys.ip}`, IP_RULE)) &&
    limiter.consume(`c:${keys.competitorId}`, COMPETITOR_RULE) &&
    limiter.consume(`e:${keys.eventId}`, EVENT_RULE)
  );
}
