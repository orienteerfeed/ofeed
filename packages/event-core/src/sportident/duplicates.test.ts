import { describe, expect, it } from 'vitest';
import type { DecodedCard } from './cards.js';
import { DuplicateReadoutDetector, fnv1a32, punchSignature, readoutKey } from './duplicates.js';

const record = (code: number, seconds: number | null) => ({
  code,
  cnRaw: code,
  subsecond256: null,
  secondsOfHalfDay: seconds,
  pm: false,
  dayOfWeek: 6,
  weekCounter: 0,
  ptdHighBit: false,
});

const base: DecodedCard = {
  cardNumber: 8100200,
  cardType: 'SIAC',
  startRaw: null,
  finishRaw: record(2, 5000),
  checkRaw: record(3, 100),
  clearRaw: null,
  punches: [record(31, 1000), record(32, 2000)],
  punchCount: 2,
  truncated: false,
  battery: null,
};

describe('duplicate readout detection', () => {
  it('uses a stable FNV-1a hash', () => {
    expect(fnv1a32('')).toBe('811c9dc5');
    expect(fnv1a32('a')).toBe('e40c292c');
    expect(punchSignature(base)).toBe(punchSignature({ ...base, punches: [...base.punches] }));
  });

  it('keys by card number, finish and punches', () => {
    const key = readoutKey(base);
    expect(key.startsWith('si:8100200:')).toBe(true);
    expect(readoutKey({ ...base, cardNumber: 8100201 })).not.toBe(key);
    expect(readoutKey({ ...base, finishRaw: record(2, 5001) })).not.toBe(key);
    expect(readoutKey({ ...base, punches: [record(31, 1000), record(33, 2000)] })).not.toBe(key);
    expect(readoutKey({ ...base, punches: [...base.punches].reverse() })).not.toBe(key);
  });

  it('reports NEW then DUPLICATE and can forget a readout', () => {
    const detector = new DuplicateReadoutDetector();
    const first = detector.check(base);
    expect(first.status).toBe('NEW');
    expect(
      detector.check({
        ...base,
        finishRaw: record(2, 5000),
        punches: base.punches.map(punch => ({ ...punch })),
      }).status
    ).toBe('DUPLICATE');
    expect(detector.size).toBe(1);
    expect(detector.forget(first.key)).toBe(true);
    expect(detector.check(base).status).toBe('NEW');
  });
});
