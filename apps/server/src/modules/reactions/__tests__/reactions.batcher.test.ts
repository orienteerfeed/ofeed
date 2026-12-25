import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReactionBatcher, mergeBursts, type ReactionChange } from '../reactions.batcher.js';

describe('ReactionBatcher', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('flushes all changes of an event once after the interval', async () => {
    const flush = vi.fn().mockResolvedValue(undefined);
    const batcher = new ReactionBatcher(flush, vi.fn(), 500);
    batcher.record('e1', { competitorId: 1, reaction: 'like', delta: 1 });
    batcher.record('e1', { competitorId: 2, reaction: 'fire', delta: 1 });
    batcher.record('e2', { competitorId: 3, reaction: 'heart', delta: 1 });
    expect(flush).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(flush).toHaveBeenCalledTimes(2);
    expect(flush).toHaveBeenCalledWith('e1', [
      { competitorId: 1, reaction: 'like', delta: 1 },
      { competitorId: 2, reaction: 'fire', delta: 1 },
    ]);
  });

  it('reports flush failures instead of swallowing them', async () => {
    const error = new Error('boom');
    const onError = vi.fn();
    const batcher = new ReactionBatcher(vi.fn().mockRejectedValue(error), onError, 500);
    batcher.record('e1', { competitorId: 1, reaction: 'like', delta: 1 });
    await vi.advanceTimersByTimeAsync(500);
    expect(onError).toHaveBeenCalledWith(error);
  });
});

describe('mergeBursts', () => {
  it('merges additions per competitor and reaction and ignores removals', () => {
    const changes: ReactionChange[] = [
      { competitorId: 1, reaction: 'like', delta: 1 },
      { competitorId: 1, reaction: 'like', delta: 1 },
      { competitorId: 1, reaction: 'fire', delta: 1 },
      { competitorId: 1, reaction: 'like', delta: -1 },
    ];
    expect(mergeBursts(changes)).toEqual([
      { competitorId: 1, reaction: 'like', n: 2 },
      { competitorId: 1, reaction: 'fire', n: 1 },
    ]);
  });
});
