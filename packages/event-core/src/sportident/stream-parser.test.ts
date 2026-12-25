import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { encodeFrame } from './frame.js';
import { concatBytes } from './simulator.js';
import { SiStreamParser, parseSiStream, type SiMessage } from './stream-parser.js';

type Piece =
  | { kind: 'frame'; cmd: number; data: Uint8Array; wakeup: 0 | 1 | 2 }
  | { kind: 'ack' }
  | { kind: 'nak' };

const pieceArb: fc.Arbitrary<Piece> = fc.oneof(
  fc.record({
    kind: fc.constant('frame' as const),
    cmd: fc.integer({ min: 0x80, max: 0xfe }),
    data: fc.uint8Array({ maxLength: 140 }),
    wakeup: fc.constantFrom(0 as const, 1 as const, 2 as const),
  }),
  fc.constant({ kind: 'ack' as const }),
  fc.constant({ kind: 'nak' as const })
);

function encodePiece(piece: Piece): Uint8Array {
  if (piece.kind === 'ack') return Uint8Array.of(0x06);
  if (piece.kind === 'nak') return Uint8Array.of(0x15);
  const prefix = piece.wakeup === 0 ? [] : piece.wakeup === 1 ? [0xff] : [0xff, 0x02];
  return concatBytes([Uint8Array.from(prefix), encodeFrame(piece.cmd, piece.data)]);
}

function expectedMessage(piece: Piece): SiMessage {
  if (piece.kind === 'frame') return { type: 'frame', cmd: piece.cmd, data: piece.data };
  return { type: piece.kind };
}

function splitAt(bytes: Uint8Array, cuts: number[]): Uint8Array[] {
  const points = [...new Set(cuts.map(cut => cut % (bytes.length + 1)))].sort((a, b) => a - b);
  const chunks: Uint8Array[] = [];
  let previous = 0;
  for (const point of [...points, bytes.length]) {
    chunks.push(bytes.subarray(previous, point));
    previous = point;
  }
  return chunks;
}

const e7 = encodeFrame(0xe7, Uint8Array.of(0x00, 0x01, 0x00, 0x00, 0x30, 0x39));

describe('SiStreamParser', () => {
  it('yields the same messages for any chunking of a valid stream', () => {
    fc.assert(
      fc.property(
        fc.array(pieceArb, { maxLength: 12 }),
        fc.array(fc.nat(), { maxLength: 40 }),
        (pieces, cuts) => {
          const stream = concatBytes(pieces.map(encodePiece));
          const parser = new SiStreamParser();
          const messages = splitAt(stream, cuts).flatMap(chunk => parser.push(chunk));
          expect(messages).toEqual(pieces.map(expectedMessage));
          expect(parser.bufferedBytes).toBe(0);
        }
      )
    );
  });

  it('tolerates wakeup bytes and repeated STX', () => {
    const stream = concatBytes([Uint8Array.of(0xff, 0xff, 0x02, 0x02), e7]);
    expect(parseSiStream(stream)).toEqual([
      { type: 'frame', cmd: 0xe7, data: Uint8Array.of(0, 1, 0, 0, 0x30, 0x39) },
    ]);
  });

  it('treats lone ACK/NAK bytes as one-byte messages', () => {
    expect(parseSiStream(Uint8Array.of(0x06, 0x15))).toEqual([{ type: 'ack' }, { type: 'nak' }]);
  });

  it('resynchronises after garbage', () => {
    const stream = concatBytes([Uint8Array.of(0x41, 0x42, 0x00), e7]);
    const messages = parseSiStream(stream);
    expect(messages).toEqual([
      { type: 'error', code: 'GARBAGE', bytesDiscarded: 3 },
      { type: 'frame', cmd: 0xe7, data: expect.any(Uint8Array) },
    ]);
  });

  it('reports CRC failures and continues with the next frame', () => {
    const corrupt = e7.slice();
    corrupt[corrupt.length - 2] = (corrupt[corrupt.length - 2] ?? 0) ^ 0x01;
    const messages = parseSiStream(concatBytes([corrupt, e7]));
    expect(messages[0]).toEqual({ type: 'error', code: 'CRC_MISMATCH', bytesDiscarded: 12 });
    expect(messages[1]).toMatchObject({ type: 'frame', cmd: 0xe7 });
    expect(messages).toHaveLength(2);
  });

  it('reports a missing ETX and resynchronises', () => {
    const broken = e7.slice();
    broken[broken.length - 1] = 0x00;
    const messages = parseSiStream(concatBytes([broken, e7]));
    expect(messages[0]).toMatchObject({ type: 'error', code: 'MISSING_ETX' });
    expect(messages.at(-1)).toMatchObject({ type: 'frame', cmd: 0xe7 });
  });

  it('keeps an incomplete frame until flush and recovers frames behind it', () => {
    const truncated = encodeFrame(0xef, new Uint8Array(131).fill(0x41)).subarray(0, 20);
    const parser = new SiStreamParser();
    expect(parser.push(concatBytes([truncated, e7]))).toEqual([]);
    expect(parser.bufferedBytes).toBe(32);
    const flushed = parser.flush();
    expect(flushed[0]).toEqual({ type: 'error', code: 'INCOMPLETE_FRAME', bytesDiscarded: 20 });
    expect(flushed.at(-1)).toMatchObject({ type: 'frame', cmd: 0xe7 });
    expect(parser.bufferedBytes).toBe(0);
  });

  it('rejects basic-protocol frames with UNSUPPORTED_PROTOCOL', () => {
    const basic = Uint8Array.of(0x02, 0x46, 0x10, 0x03, 0x31, 0x03);
    const messages = parseSiStream(concatBytes([basic, e7]));
    expect(messages).toEqual([
      { type: 'error', code: 'UNSUPPORTED_PROTOCOL', bytesDiscarded: 6 },
      { type: 'frame', cmd: 0xe7, data: expect.any(Uint8Array) },
    ]);
  });

  it('keeps the buffer bounded for large inputs', () => {
    const frames = Array.from({ length: 100 }, (_, i) =>
      encodeFrame(0xef, new Uint8Array(131).fill(i & 0x7f))
    );
    const parser = new SiStreamParser({ maxBufferBytes: 1024 });
    const messages = parser.push(concatBytes(frames));
    expect(messages).toHaveLength(100);
    expect(parser.bufferedBytes).toBe(0);
    expect(() => new SiStreamParser({ maxBufferBytes: 512 })).toThrow(RangeError);
  });

  it('never throws and never exceeds the buffer on random bytes', () => {
    fc.assert(
      fc.property(fc.array(fc.uint8Array({ maxLength: 600 }), { maxLength: 10 }), chunks => {
        const parser = new SiStreamParser({ maxBufferBytes: 1024 });
        for (const chunk of chunks) {
          parser.push(chunk);
          expect(parser.bufferedBytes).toBeLessThanOrEqual(1024);
        }
        parser.flush();
        expect(parser.bufferedBytes).toBe(0);
      })
    );
  });
});
