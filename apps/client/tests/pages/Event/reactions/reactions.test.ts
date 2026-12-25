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
    expect(summary).toEqual({ total: 11, top: ['fire', 'heart', 'like'] });
  });

  it('breaks ties in canonical order and ignores zero counts', () => {
    const summary = summarizeReactions([
      { reaction: 'fire', count: 1 },
      { reaction: 'like', count: 1 },
      { reaction: 'bomb', count: 0 },
    ]);
    expect(summary).toEqual({ total: 2, top: ['like', 'fire'] });
  });

  it('is empty without reactions', () => {
    expect(summarizeReactions([])).toEqual({ total: 0, top: [] });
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
    ]);
    expect(pickerReactions('POSITIVE_ONLY', false)).toHaveLength(4);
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
