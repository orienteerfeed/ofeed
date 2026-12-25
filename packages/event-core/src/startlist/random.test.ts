import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { canonicalJson, stableHash } from './hash.js';
import { createRandom, cyrb128, shuffle } from './random.js';

describe('seeded random', () => {
  it('matches the reference cyrb128 + sfc32 sequence (golden vector)', () => {
    // Cross-checked against bryc's reference JavaScript implementation.
    expect(cyrb128('ofeed')).toEqual([2370720947, 4075725510, 1157649922, 1943445373]);
    const random = createRandom('ofeed');
    expect([random.nextUint32(), random.nextUint32(), random.nextUint32()]).toEqual([
      3809579360, 3206754727, 2423758946,
    ]);
  });

  it('is reproducible for the same seed and differs for another seed', () => {
    const left = createRandom('seed-a');
    const right = createRandom('seed-a');
    const other = createRandom('seed-b');
    const a = Array.from({ length: 20 }, () => left.nextUint32());
    const b = Array.from({ length: 20 }, () => right.nextUint32());
    const c = Array.from({ length: 20 }, () => other.nextUint32());
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('returns unbiased integers in range', () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 1, max: 2 ** 32 }), (seed, bound) => {
        const random = createRandom(seed);
        for (let index = 0; index < 20; index += 1) {
          const value = random.nextInt(bound);
          if (!Number.isInteger(value) || value < 0 || value >= bound) return false;
        }
        return true;
      })
    );
    const random = createRandom('histogram');
    const counts = [0, 0, 0, 0, 0, 0];
    for (let index = 0; index < 60_000; index += 1) {
      const bucket = random.nextInt(6);
      counts[bucket] = (counts[bucket] ?? 0) + 1;
    }
    for (const count of counts) {
      expect(count).toBeGreaterThan(9_500);
      expect(count).toBeLessThan(10_500);
    }
  });

  it('rejects invalid bounds as programming errors', () => {
    const random = createRandom('x');
    expect(() => random.nextInt(0)).toThrow(RangeError);
    expect(() => random.nextInt(1.5)).toThrow(RangeError);
  });

  it('shuffles into a permutation without mutating the input', () => {
    fc.assert(
      fc.property(fc.string(), fc.array(fc.integer(), { maxLength: 200 }), (seed, items) => {
        const copy = items.slice();
        const shuffled = shuffle(items, createRandom(seed));
        expect(items).toEqual(copy);
        expect(shuffled.slice().sort((a, b) => a - b)).toEqual(copy.sort((a, b) => a - b));
      })
    );
  });
});

describe('canonical JSON and stable hash', () => {
  it('ignores object key order and undefined properties', () => {
    const left = { b: [1, { y: 2, x: 1 }], a: 'x', c: undefined };
    const right = { a: 'x', b: [1, { x: 1, y: 2 }] };
    expect(canonicalJson(left)).toBe('{"a":"x","b":[1,{"x":1,"y":2}]}');
    expect(stableHash(left)).toBe(stableHash(right));
  });

  it('keeps array order significant', () => {
    expect(stableHash([1, 2])).not.toBe(stableHash([2, 1]));
  });

  it('produces a stable 128-bit hex digest (golden vector)', () => {
    expect(stableHash({ a: 1, b: [1, 'x', null] })).toBe('3552b17c3e0ad678a633d9132230d5fd');
  });

  it('normalizes non-finite numbers and rejects unsupported values', () => {
    expect(canonicalJson([Number.NaN, -0, undefined])).toBe('[null,0,null]');
    expect(() => canonicalJson({ f: () => 1 })).toThrow(TypeError);
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(TypeError);
  });
});
