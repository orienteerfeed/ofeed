import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  MODERN_LAYOUTS,
  cardTypeFromNumber,
  decodeCard,
  decodeCardNumberSi5,
  decodeModernCard,
  decodeSi5,
  decodeSi6,
  decodeTimeRecord4,
  familyOfCardType,
  toTimingReadout,
  type DecodedCard,
  type SiCardType,
} from './cards.js';
import {
  encodeCardMemory,
  encodeModernMemory,
  encodeSi5Memory,
  encodeSi6Memory,
  type SimulatedCard,
  type SimulatedPunch,
} from './simulator.js';

function makePunches(count: number, codeBase = 31): SimulatedPunch[] {
  return Array.from({ length: count }, (_, i) => ({
    code: codeBase + (i % 200),
    secondsOfHalfDay: (36000 + i * 37) % 43200,
    pm: i % 2 === 1,
    dayOfWeek: i % 7,
    weekCounter: i % 4,
  }));
}

function expectPunchesMatch(decoded: DecodedCard, card: SimulatedCard, max: number): void {
  const expected = card.punches.slice(0, max);
  expect(decoded.punches).toHaveLength(expected.length);
  decoded.punches.forEach((punch, i) => {
    const source = expected[i];
    expect(source).toBeDefined();
    if (!source) return;
    expect(punch.code).toBe(source.code);
    expect(punch.secondsOfHalfDay).toBe(source.secondsOfHalfDay);
    expect(punch.pm).toBe(source.pm ?? false);
    expect(punch.dayOfWeek).toBe(source.dayOfWeek ?? null);
    expect(punch.weekCounter).toBe(source.weekCounter ?? 0);
  });
}

function decodeOk(card: SimulatedCard): DecodedCard {
  const result = decodeCard(familyOfCardType(card.cardType), encodeCardMemory(card));
  if (!result.ok) throw new Error(`${result.code}: ${result.message}`);
  return result.card;
}

describe('card numbers and types', () => {
  it('decodes SI5 numbers without prefix for series 0 and 1', () => {
    expect(decodeCardNumberSi5(0, 0x30, 0x39)).toBe(12345);
    expect(decodeCardNumberSi5(1, 0x30, 0x39)).toBe(12345);
    expect(decodeCardNumberSi5(2, 0x30, 0x39)).toBe(212345);
    expect(decodeCardNumberSi5(4, 0xff, 0xff)).toBe(465535);
  });

  it.each<[number, SiCardType | null]>([
    [0, null],
    [1, 'SI5'],
    [499999, 'SI5'],
    [500000, 'SI6'],
    [999999, 'SI6'],
    [1000000, 'SI9'],
    [1999999, 'SI9'],
    [2000000, 'SI8'],
    [2002999, 'SI8'],
    [2003000, 'SI6'],
    [2003999, 'SI6'],
    [2004000, 'SI8'],
    [2999999, 'SI8'],
    [3000000, null],
    [4000000, 'PCARD'],
    [5000000, null],
    [6000000, 'TCARD'],
    [7000000, 'SI10'],
    [8000000, 'SIAC'],
    [9999999, 'SI11'],
    [10000000, null],
    [14000000, 'FCARD'],
    [16711679, null],
    [16711680, 'SI6_STAR'],
    [16777215, 'SI6_STAR'],
  ])('classifies %i as %s', (cardNumber, expected) => {
    expect(cardTypeFromNumber(cardNumber)).toBe(expected);
  });
});

describe('PTD record decoding', () => {
  it('decodes PM, day of week, week counter, bit 6 code extension and raw bit 7', () => {
    // PTD 0b1101_1011: bit7, bit6 (code + 256), week 01, day 101 (Friday), PM.
    const record = decodeTimeRecord4(Uint8Array.of(0xdb, 0x2c, 0x12, 0x34), 0);
    expect(record).toEqual({
      code: 0x2c + 256,
      cnRaw: 0x2c,
      subsecond256: null,
      secondsOfHalfDay: 0x1234,
      pm: true,
      dayOfWeek: 5,
      weekCounter: 1,
      ptdHighBit: true,
    });
  });

  it('maps day 111 to unknown and 0xEEEE to no time', () => {
    const record = decodeTimeRecord4(Uint8Array.of(0x0e, 0x1f, 0xee, 0xee), 0);
    expect(record.dayOfWeek).toBeNull();
    expect(record.secondsOfHalfDay).toBeNull();
    expect(record.pm).toBe(false);
  });
});

describe('SI5', () => {
  const card: SimulatedCard = {
    cardType: 'SI5',
    cardNumber: 212345,
    start: { secondsOfHalfDay: 3600 },
    finish: { secondsOfHalfDay: 7200 },
    check: null,
    punches: makePunches(36),
  };

  it('round-trips 30 timed and 6 code-only punches', () => {
    const decoded = decodeOk(card);
    expect(decoded.cardNumber).toBe(212345);
    expect(decoded.cardType).toBe('SI5');
    expect(decoded.punchCount).toBe(36);
    expect(decoded.truncated).toBe(false);
    expect(decoded.startRaw?.secondsOfHalfDay).toBe(3600);
    expect(decoded.startRaw?.pm).toBeNull();
    expect(decoded.finishRaw?.secondsOfHalfDay).toBe(7200);
    expect(decoded.checkRaw).toBeNull();
    expect(decoded.punches).toHaveLength(36);
    decoded.punches.forEach((punch, i) => {
      const source = card.punches[i];
      expect(punch.code).toBe(source?.code);
      expect(punch.pm).toBeNull();
      expect(punch.dayOfWeek).toBeNull();
      expect(punch.secondsOfHalfDay).toBe(i < 30 ? source?.secondsOfHalfDay : null);
    });
  });

  it('decodes series 1 numbers without prefix', () => {
    const decoded = decodeOk({ ...card, cardNumber: 54321, si5Series: 1 });
    expect(decoded.cardNumber).toBe(54321);
  });

  it('flags punch counts above memory capacity as truncated', () => {
    const decoded = decodeOk({ ...card, storedPunchCount: 40 });
    expect(decoded.punchCount).toBe(40);
    expect(decoded.punches).toHaveLength(36);
    expect(decoded.truncated).toBe(true);
  });

  it('handles 0xEEEE punch times', () => {
    const decoded = decodeOk({
      ...card,
      punches: [{ code: 31, secondsOfHalfDay: null }],
    });
    expect(decoded.punches[0]).toMatchObject({ code: 31, secondsOfHalfDay: null });
  });

  it('rejects blocks of the wrong size', () => {
    expect(decodeSi5(new Uint8Array(10))).toMatchObject({ ok: false, code: 'INVALID_BLOCK' });
  });
});

describe('SI6', () => {
  it('round-trips 64 punches with start, finish, check and clear', () => {
    const card: SimulatedCard = {
      cardType: 'SI6',
      cardNumber: 765432,
      start: { code: 1, secondsOfHalfDay: 100, pm: false, dayOfWeek: 1 },
      finish: { code: 2, secondsOfHalfDay: 4000, pm: false, dayOfWeek: 1 },
      check: { code: 3, secondsOfHalfDay: 50, pm: false, dayOfWeek: 1 },
      clear: { code: 4, secondsOfHalfDay: 40, pm: false, dayOfWeek: 1 },
      punches: makePunches(64),
    };
    const decoded = decodeOk(card);
    expect(decoded).toMatchObject({ cardNumber: 765432, cardType: 'SI6', punchCount: 64 });
    expect(decoded.truncated).toBe(false);
    expect(decoded.startRaw).toMatchObject({ secondsOfHalfDay: 100, dayOfWeek: 1, pm: false });
    expect(decoded.finishRaw?.secondsOfHalfDay).toBe(4000);
    expect(decoded.checkRaw?.secondsOfHalfDay).toBe(50);
    expect(decoded.clearRaw?.secondsOfHalfDay).toBe(40);
    expectPunchesMatch(decoded, card, 64);
  });

  it('round-trips SI6* with 100 punches across blocks 6, 7, 2 and 3', () => {
    const card: SimulatedCard = {
      cardType: 'SI6_STAR',
      cardNumber: 16711700,
      punches: makePunches(100),
    };
    const decoded = decodeOk(card);
    expect(decoded.cardType).toBe('SI6_STAR');
    expect(decoded.startRaw).toBeNull();
    expectPunchesMatch(decoded, card, 100);
  });

  it('marks the readout truncated when punch blocks are missing', () => {
    const blocks = encodeSi6Memory({
      cardType: 'SI6',
      cardNumber: 765432,
      punches: makePunches(40),
    });
    blocks.delete(7);
    const result = decodeSi6(blocks);
    expect(result).toMatchObject({ ok: true, card: { truncated: true } });
    if (result.ok) expect(result.card.punches).toHaveLength(32);
  });
});

describe('modern cards', () => {
  it.each<[SiCardType, number, number]>([
    ['SI8', 2123456, 30],
    ['SI9', 1234567, 50],
    ['PCARD', 4123456, 20],
    ['SI10', 7123456, 128],
    ['SI11', 9123456, 128],
    ['SIAC', 8123456, 128],
  ])('round-trips %s with %i punches at capacity', (cardType, cardNumber, punchCount) => {
    const card: SimulatedCard = {
      cardType,
      cardNumber,
      start: { code: 1, secondsOfHalfDay: 1000, pm: true, dayOfWeek: 0 },
      finish: { code: 2, secondsOfHalfDay: 5000, pm: true, dayOfWeek: 0 },
      check: { code: 3, secondsOfHalfDay: 900, pm: true, dayOfWeek: 0 },
      punches: makePunches(punchCount, 100),
    };
    const decoded = decodeOk(card);
    expect(decoded).toMatchObject({ cardNumber, cardType, punchCount, truncated: false });
    expect(decoded.startRaw).toMatchObject({ code: 1, secondsOfHalfDay: 1000, pm: true });
    expect(decoded.finishRaw).toMatchObject({ code: 2, secondsOfHalfDay: 5000 });
    expect(decoded.checkRaw).toMatchObject({ code: 3, secondsOfHalfDay: 900 });
    expect(decoded.clearRaw).toBeNull();
    expectPunchesMatch(decoded, card, punchCount);
  });

  it('decodes control codes above 255 through PTD bit 6', () => {
    const card: SimulatedCard = {
      cardType: 'SIAC',
      cardNumber: 8000001,
      punches: [
        { code: 256, secondsOfHalfDay: 10, pm: false },
        { code: 511, secondsOfHalfDay: 20, pm: false },
      ],
    };
    expect(decodeOk(card).punches.map(punch => punch.code)).toEqual([256, 511]);
  });

  it('reports UNSUPPORTED_CARD for tCard and fCard', () => {
    for (const [cardType, cardNumber] of [
      ['TCARD', 6000001],
      ['FCARD', 14000001],
    ] as const) {
      const result = decodeModernCard(encodeModernMemory({ cardType, cardNumber, punches: [] }));
      expect(result).toMatchObject({ ok: false, code: 'UNSUPPORTED_CARD' });
    }
  });

  it('round-trips arbitrary modern cards (property)', () => {
    const cardArb = fc
      .record({
        cardType: fc.constantFrom<SiCardType>('SI8', 'SI9', 'PCARD', 'SI10', 'SIAC'),
        punches: fc.array(
          fc.record({
            code: fc.integer({ min: 0, max: 511 }),
            secondsOfHalfDay: fc.option(fc.integer({ min: 0, max: 43199 }), { nil: null }),
            pm: fc.boolean(),
            dayOfWeek: fc.integer({ min: 0, max: 6 }),
            weekCounter: fc.integer({ min: 0, max: 3 }),
          }),
          { maxLength: 128 }
        ),
      })
      .map(({ cardType, punches }) => {
        const numbers: Partial<Record<SiCardType, number>> = {
          SI8: 2100000,
          SI9: 1100000,
          PCARD: 4100000,
          SI10: 7100000,
          SIAC: 8100000,
        };
        const max = MODERN_LAYOUTS[cardType]?.maxPunches ?? 0;
        return {
          cardType,
          cardNumber: numbers[cardType] ?? 0,
          punches: punches.slice(0, max),
        } satisfies SimulatedCard;
      });
    fc.assert(
      fc.property(cardArb, card => {
        expectPunchesMatch(decodeOk(card), card, card.punches.length);
      })
    );
  });
});

describe('toTimingReadout', () => {
  it('maps a decoded card to the timing readout shape', () => {
    const decoded = decodeOk({
      cardType: 'SI10',
      cardNumber: 7000123,
      start: { code: 1, secondsOfHalfDay: 600, pm: false },
      finish: null,
      punches: [
        { code: 31, secondsOfHalfDay: 700, pm: false },
        { code: 32, secondsOfHalfDay: null },
      ],
    });
    const readout = toTimingReadout(decoded, {
      deviceId: 'bsm-1',
      readAtMs: 123,
      resolve: (seconds, pm) => ({
        timeMs: (seconds + (pm === true ? 43200 : 0)) * 1000,
        ambiguous: pm === null,
      }),
    });
    expect(readout).toMatchObject({
      transponderId: 'si:7000123',
      cardType: 'SI10',
      deviceId: 'bsm-1',
      readAtMs: 123,
      start: { timeMs: 600000, ambiguous: false },
      finish: null,
      check: null,
      punches: [
        { controlCode: 31, timeMs: 700000, ambiguous: false },
        { controlCode: 32, timeMs: null, ambiguous: false },
      ],
    });
  });

  it('passes unknown AM/PM of SI5 to the resolver', () => {
    const decoded = decodeOk({
      cardType: 'SI5',
      cardNumber: 12345,
      punches: [{ code: 31, secondsOfHalfDay: 700 }],
    });
    const seen: (boolean | null)[] = [];
    toTimingReadout(decoded, {
      deviceId: 'bsm-1',
      readAtMs: 0,
      resolve: (seconds, pm) => {
        seen.push(pm);
        return { timeMs: seconds * 1000, ambiguous: true };
      },
    });
    expect(seen).toEqual([null]);
  });
});

describe('encoders', () => {
  it('produces 128-byte SI5 memory', () => {
    expect(encodeSi5Memory({ cardType: 'SI5', cardNumber: 1, punches: [] })).toHaveLength(128);
  });
});
