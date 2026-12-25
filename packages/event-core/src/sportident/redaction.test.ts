import { describe, expect, it } from 'vitest';
import { cardHolderRanges, redactBlocks, redactCardHolderData } from './redaction.js';

const filled = (): Uint8Array => new Uint8Array(128).fill(0x41);

describe('redactCardHolderData', () => {
  it.each([
    ['SI8', 0, [[0x20, 0x80]]],
    ['SI8', 1, [[0x00, 0x08]]],
    ['SI9', 0, [[0x20, 0x38]]],
    ['SI9', 1, []],
    ['PCARD', 1, [[0x00, 0x30]]],
    ['SIAC', 0, [[0x20, 0x80]]],
    ['SIAC', 2, [[0x00, 0x80]]],
    ['SIAC', 4, []],
    ['SI6', 0, [[0x30, 0x80]]],
    ['SI6', 1, [[0x00, 0x80]]],
    ['SI6', 6, []],
    ['SI6', 2, [[0x00, 0x80]]],
    ['SI6_STAR', 2, []],
    ['SI5', 0, []],
    [null, 0, [[0x20, 0x80]]],
    [null, 3, [[0x00, 0x80]]],
  ] as const)('%s block %i redacts %j', (cardType, blockNumber, ranges) => {
    expect(cardHolderRanges(cardType, blockNumber)).toEqual(ranges);
  });

  it('returns a zeroed copy without touching the input', () => {
    const block = filled();
    const redacted = redactCardHolderData(block, 'SI9', 0);
    expect(block.every(byte => byte === 0x41)).toBe(true);
    expect(redacted.subarray(0, 0x20).every(byte => byte === 0x41)).toBe(true);
    expect(redacted.subarray(0x20, 0x38).every(byte => byte === 0)).toBe(true);
    expect(redacted.subarray(0x38).every(byte => byte === 0x41)).toBe(true);
  });

  it('marks every block as redacted, in block order', () => {
    const blocks = new Map([
      [4, filled()],
      [0, filled()],
    ]);
    const result = redactBlocks(blocks, 'SIAC');
    expect(result.map(b => [b.blockNumber, b.redacted])).toEqual([
      [0, true],
      [4, true],
    ]);
  });
});
