import type { ReactionKey } from '@repo/shared';

export type ReactionChange = { competitorId: number; reaction: ReactionKey; delta: 1 | -1 };

export type ReactionFlush = (eventId: string, changes: ReactionChange[]) => Promise<void>;

export const REACTION_BATCH_INTERVAL_MS = 500;

/**
 * Coalesces reaction changes per event and flushes them at most every `intervalMs`, so a burst of
 * taps becomes one subscription message instead of one per tap.
 */
export class ReactionBatcher {
  private readonly pending = new Map<string, ReactionChange[]>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private readonly flush: ReactionFlush,
    private readonly onError: (error: unknown) => void,
    private readonly intervalMs: number = REACTION_BATCH_INTERVAL_MS,
  ) {}

  record(eventId: string, change: ReactionChange): void {
    const list = this.pending.get(eventId) ?? [];
    list.push(change);
    this.pending.set(eventId, list);
    if (this.timers.has(eventId)) return;
    const timer = setTimeout(() => {
      void this.flushEvent(eventId);
    }, this.intervalMs);
    timer.unref();
    this.timers.set(eventId, timer);
  }

  async flushEvent(eventId: string): Promise<void> {
    const timer = this.timers.get(eventId);
    if (timer) clearTimeout(timer);
    this.timers.delete(eventId);
    const changes = this.pending.get(eventId);
    this.pending.delete(eventId);
    if (!changes?.length) return;
    try {
      await this.flush(eventId, changes);
    } catch (error) {
      this.onError(error);
    }
  }

  async flushAll(): Promise<void> {
    await Promise.all([...new Set([...this.pending.keys()])].map((id) => this.flushEvent(id)));
  }
}

export type ReactionBurst = { competitorId: number; reaction: ReactionKey; n: number };

/** Only additions animate; removals update counts silently. */
export function mergeBursts(changes: ReactionChange[]): ReactionBurst[] {
  const merged = new Map<string, ReactionBurst>();
  for (const change of changes) {
    if (change.delta !== 1) continue;
    const key = `${change.competitorId}:${change.reaction}`;
    const existing = merged.get(key);
    if (existing) existing.n += 1;
    else merged.set(key, { competitorId: change.competitorId, reaction: change.reaction, n: 1 });
  }
  return [...merged.values()];
}
