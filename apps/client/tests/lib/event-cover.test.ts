import { describe, expect, it } from 'vitest';
import {
  buildContours,
  COVER_HEIGHT,
  COVER_WIDTH,
  fnv1a,
  mulberry32,
} from '@/lib/eventCover';

describe('event cover contours', () => {
  it('hashes text deterministically with FNV-1a', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
    expect(fnv1a('event-1')).toBe(fnv1a('event-1'));
    expect(fnv1a('event-1')).not.toBe(fnv1a('event-2'));
  });

  it('produces a repeatable pseudo random sequence in [0, 1)', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const values = Array.from({ length: 5 }, () => a());
    expect(values).toEqual(Array.from({ length: 5 }, () => b()));
    for (const value of values) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('builds closed paths with every fifth line marked as an index contour', () => {
    const paths = buildContours('event-1');
    expect(paths.length).toBeGreaterThan(20);
    expect(COVER_WIDTH).toBe(660);
    expect(COVER_HEIGHT).toBe(300);
    paths.forEach((path, i) => {
      expect(path.d.startsWith('M')).toBe(true);
      expect(path.d.endsWith('Z')).toBe(true);
      expect(path.index).toBe(i % 5 === 4);
    });
  });

  it('is deterministic per id and memoised', () => {
    const first = buildContours('event-x');
    expect(buildContours('event-x')).toBe(first);
    expect(buildContours('event-y')[0]?.d).not.toBe(first[0]?.d);
  });
});
