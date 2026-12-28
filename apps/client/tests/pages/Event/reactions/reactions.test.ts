import { describe, expect, it } from 'vitest';
import {
  applyOptimistic,
  pickerReactions,
  summarizeReactions,
} from '@/pages/Event/reactions/reactions';

describe('summarizeReactions', () => {
  it('returns the three most frequent reactions and the total', () => {
    const summary = summarizeReactions([
      { reaction: 'like', count: 2 },
      { reaction: 'fire', count: 5 },
      { reaction: 'rocket', count: 1 },
      { reaction: 'heart', count: 3 },
    ]);
    expect(summary.total).toBe(11);
    expect(summary.top).toEqual(['fire', 'heart', 'like']);
    // The breakdown keeps every reaction, most frequent first.
    expect(summary.breakdown).toEqual([
      { reaction: 'fire', count: 5 },
      { reaction: 'heart', count: 3 },
      { reaction: 'like', count: 2 },
      { reaction: 'rocket', count: 1 },
    ]);
  });

  it('breaks ties in canonical order and ignores zero counts', () => {
    const summary = summarizeReactions([
      { reaction: 'fire', count: 1 },
      { reaction: 'like', count: 1 },
      { reaction: 'bomb', count: 0 },
    ]);
    expect(summary.total).toBe(2);
    expect(summary.top).toEqual(['like', 'fire']);
    expect(summary.breakdown.map(entry => entry.reaction)).toEqual([
      'like',
      'fire',
    ]);
  });

  it('is empty without reactions', () => {
    expect(summarizeReactions([])).toEqual({
      total: 0,
      top: [],
      breakdown: [],
    });
  });
});

describe('pickerReactions', () => {
  it('offers all eight unless positive-only applies', () => {
    expect(pickerReactions('ALLOW', false)).toHaveLength(8);
    expect(pickerReactions('YOUTH_POSITIVE_ONLY', false)).toHaveLength(8);
    expect(pickerReactions('YOUTH_POSITIVE_ONLY', true)).toEqual([
      'like',
      'heart',
      'fire',
      'rocket',
      'hat',
    ]);
    expect(pickerReactions('POSITIVE_ONLY', false)).toHaveLength(5);
  });
});

describe('applyOptimistic', () => {
  it('replaces the previous reaction and drops empty counts', () => {
    const next = applyOptimistic(
      [
        { reaction: 'like', count: 1 },
        { reaction: 'fire', count: 2 },
      ],
      'like',
      'fire'
    );
    expect(next).toEqual([{ reaction: 'fire', count: 3 }]);
  });

  it('clears and never goes negative', () => {
    expect(applyOptimistic([], 'like', null)).toEqual([]);
    expect(
      applyOptimistic([{ reaction: 'like', count: 1 }], 'like', null)
    ).toEqual([]);
  });
});
