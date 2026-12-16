/**
 * Seeded, platform-stable pseudo-random numbers for start drawing.
 *
 * - Seed derivation: `cyrb128` (public domain, bryc) hashes the seed string's
 *   UTF-16 code units into four 32-bit words.
 * - Generator: `sfc32` (Small Fast Counter, Chris Doty-Humphrey, PractRand).
 *
 * Both use only 32-bit integer operations (`Math.imul`, `| 0`, `>>> 0`), so the
 * sequence for a given seed is identical in every ECMAScript engine (browser,
 * Node.js, Edge/Desk). Not suitable for cryptographic purposes; the draw only
 * needs reproducibility and an even distribution.
 *
 * Changing anything in this file changes every drawn start list for the same
 * seed: bump `RANDOM_ALGORITHM_VERSION` and the strategy versions when doing so.
 */

export const RANDOM_ALGORITHM_VERSION = 'sfc32+cyrb128/1';

const TWO_POW_32 = 4294967296;
/** Upper bound for rejection sampling; the chance to reach it is below 2^-64. */
const MAX_REJECTION_ATTEMPTS = 64;
/** sfc32 warm-up rounds recommended by the author to decorrelate similar seeds. */
const WARM_UP_ROUNDS = 15;

export interface Random {
  /** Uniform integer in [0, 2^32). */
  nextUint32(): number;
  /** Uniform integer in [0, maxExclusive); `maxExclusive` must be an integer in [1, 2^32]. */
  nextInt(maxExclusive: number): number;
  /** Uniform float in [0, 1) with 32-bit resolution. */
  nextFloat(): number;
}

/** cyrb128 string hash → four unsigned 32-bit words. */
export function cyrb128(input: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let index = 0; index < input.length; index += 1) {
    const k = input.charCodeAt(index);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/** Creates an sfc32 generator seeded from an arbitrary string. */
export function createRandom(seed: string): Random {
  let [a, b, c, d] = cyrb128(seed);

  const nextUint32 = (): number => {
    // PractRand sfc32: tmp = a + b + counter++; a = b ^ (b >> 9);
    // b = c + (c << 3); c = rotl(c, 21) + tmp.
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };

  for (let round = 0; round < WARM_UP_ROUNDS; round += 1) {
    nextUint32();
  }

  const nextInt = (maxExclusive: number): number => {
    if (!Number.isInteger(maxExclusive) || maxExclusive < 1 || maxExclusive > TWO_POW_32) {
      throw new RangeError(`nextInt bound must be an integer in [1, 2^32], got ${maxExclusive}`);
    }
    // Rejection sampling removes modulo bias: accept only values below the
    // largest multiple of `maxExclusive` that fits into 32 bits.
    const limit = TWO_POW_32 - (TWO_POW_32 % maxExclusive);
    let value = nextUint32();
    for (let attempt = 1; attempt < MAX_REJECTION_ATTEMPTS && value >= limit; attempt += 1) {
      value = nextUint32();
    }
    return value % maxExclusive;
  };

  return {
    nextUint32,
    nextInt,
    nextFloat: () => nextUint32() / TWO_POW_32,
  };
}

/** Fisher–Yates (Durstenfeld) shuffle; returns a new array and leaves the input untouched. */
export function shuffle<T>(items: readonly T[], random: Random): T[] {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapWith = random.nextInt(index + 1);
    const current = result[index] as T;
    result[index] = result[swapWith] as T;
    result[swapWith] = current;
  }
  return result;
}
