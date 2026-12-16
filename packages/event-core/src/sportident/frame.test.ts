import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { siCrc16, siCrcBytes } from './crc.js';
import { SiFrameEncodeError, decodeFrame, encodeFrame } from './frame.js';

const hex = (text: string): Uint8Array =>
  Uint8Array.from(text.split(' ').map(part => Number.parseInt(part, 16)));

describe('siCrc16', () => {
  it.each([
    ['12 34 56', 0xbabb],
    ['12 32 56', 0xbaaf],
    ['12 34 56 78', 0x1e83],
    ['12 32 56 78', 0x1efb],
    ['83 02 00 80', 0xbf17],
    ['EA 05 7E 05 05 05 05', 0xb231],
    ['F0 01 4D', 0x6d0a],
  ])('matches verified vector %s', (input, expected) => {
    expect(siCrc16(hex(input))).toBe(expected);
  });

  it('handles degenerate lengths', () => {
    expect(siCrc16(new Uint8Array(0))).toBe(0);
    expect(siCrc16(Uint8Array.of(0x12))).toBe(0);
    expect(siCrc16(Uint8Array.of(0x12, 0x34))).toBe(0x1234);
  });

  it('returns the CRC high byte first', () => {
    expect([...siCrcBytes(hex('F0 01 4D'))]).toEqual([0x6d, 0x0a]);
  });
});

describe('frame codec', () => {
  it('encodes the set-master command', () => {
    expect([...encodeFrame(0xf0, Uint8Array.of(0x4d))]).toEqual([
      0x02, 0xf0, 0x01, 0x4d, 0x6d, 0x0a, 0x03,
    ]);
  });

  it('round-trips arbitrary extended frames', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0x80, max: 0xfe }),
        fc.uint8Array({ maxLength: 255 }),
        (cmd, data) => {
          const encoded = encodeFrame(cmd, data);
          expect(encoded.length).toBe(data.length + 6);
          const decoded = decodeFrame(encoded);
          expect(decoded).toEqual({ ok: true, frame: { cmd, data } });
        }
      )
    );
  });

  it('rejects invalid input when encoding', () => {
    expect(() => encodeFrame(0x31)).toThrow(SiFrameEncodeError);
    expect(() => encodeFrame(0xef, new Uint8Array(256))).toThrow(SiFrameEncodeError);
  });

  it('reports decode errors', () => {
    const valid = encodeFrame(0xe7, Uint8Array.of(0, 1, 0, 0, 0x30, 0x39));
    const corrupt = valid.slice();
    corrupt[4] = (corrupt[4] ?? 0) ^ 0xff;
    expect(decodeFrame(corrupt)).toMatchObject({ ok: false, error: { code: 'CRC_MISMATCH' } });
    expect(decodeFrame(valid.subarray(0, 8))).toMatchObject({
      ok: false,
      error: { code: 'LENGTH_MISMATCH' },
    });
    const noEtx = valid.slice();
    noEtx[noEtx.length - 1] = 0x00;
    expect(decodeFrame(noEtx)).toMatchObject({ ok: false, error: { code: 'MISSING_ETX' } });
    expect(decodeFrame(Uint8Array.of(0x00, 0xe7))).toMatchObject({
      ok: false,
      error: { code: 'MISSING_STX' },
    });
    expect(decodeFrame(Uint8Array.of(0x02, 0x46, 0x01, 0x03))).toMatchObject({
      ok: false,
      error: { code: 'UNSUPPORTED_PROTOCOL', message: expect.stringContaining('extended') },
    });
  });
});
