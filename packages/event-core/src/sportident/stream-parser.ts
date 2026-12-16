/**
 * Incremental parser turning a raw serial byte stream into SPORTident messages.
 *
 * - Leading/interleaved WAKEUP (0xFF) bytes are skipped silently.
 * - Repeated STX bytes before a frame are tolerated (`FF 02 02 ...`).
 * - A lone ACK/NAK byte outside a frame is a one-byte message.
 * - Corrupted frames and garbage are reported as `error` messages and the parser
 *   resynchronises on the next sync byte (STX, ACK, NAK, WAKEUP).
 * - Basic-protocol frames (CMD < 0x80) are reported as `UNSUPPORTED_PROTOCOL`.
 *
 * The internal buffer never exceeds `maxBufferBytes`. The parser holds no
 * timers: the transport calls `flush()` when the session asks for it (for
 * example after a block timeout) to drop an incomplete frame.
 */
import { siCrc16 } from './crc.js';
import {
  ACK,
  DLE,
  ETX,
  FRAME_OVERHEAD,
  MAX_FRAME_LENGTH,
  NAK,
  STX,
  WAKEUP,
  isExtendedCommand,
} from './frame.js';

export type StreamErrorCode =
  'CRC_MISMATCH' | 'MISSING_ETX' | 'GARBAGE' | 'UNSUPPORTED_PROTOCOL' | 'INCOMPLETE_FRAME';

export type SiMessage =
  | { type: 'frame'; cmd: number; data: Uint8Array }
  | { type: 'ack' }
  | { type: 'nak' }
  | { type: 'error'; code: StreamErrorCode; bytesDiscarded: number };

export interface StreamParserOptions {
  /** Upper bound of buffered bytes. Must hold one maximal frame. Default 4096. */
  maxBufferBytes?: number;
}

export const DEFAULT_MAX_BUFFER_BYTES = 4096;
/** How far a basic-protocol frame is scanned for its ETX before it is dropped. */
const MAX_BASIC_FRAME_SCAN = 2 * MAX_FRAME_LENGTH;
/** Smallest accepted buffer: an incomplete frame left after draining always fits. */
export const MIN_BUFFER_BYTES = 1024;

function isSyncByte(value: number): boolean {
  return value === STX || value === ACK || value === NAK || value === WAKEUP;
}

export class SiStreamParser {
  private readonly buffer: Uint8Array;
  private length = 0;
  private readonly maxBufferBytes: number;

  constructor(options: StreamParserOptions = {}) {
    const max = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    if (!Number.isInteger(max) || max < MIN_BUFFER_BYTES) {
      throw new RangeError(`maxBufferBytes must be an integer >= ${MIN_BUFFER_BYTES}`);
    }
    this.maxBufferBytes = max;
    this.buffer = new Uint8Array(max);
  }

  /** Number of bytes currently buffered (an incomplete frame). */
  get bufferedBytes(): number {
    return this.length;
  }

  /** Feeds a chunk of received bytes and returns every message completed by it. */
  push(chunk: Uint8Array): SiMessage[] {
    const messages: SiMessage[] = [];
    let offset = 0;
    while (offset < chunk.length) {
      const take = Math.min(this.maxBufferBytes - this.length, chunk.length - offset);
      this.buffer.set(chunk.subarray(offset, offset + take), this.length);
      this.length += take;
      offset += take;
      this.drain(messages, false);
    }
    return messages;
  }

  /**
   * Treats the buffered bytes as final: an incomplete frame is reported as
   * `INCOMPLETE_FRAME` and complete messages behind it are still recovered.
   * The buffer is empty afterwards.
   */
  flush(): SiMessage[] {
    const messages: SiMessage[] = [];
    this.drain(messages, true);
    this.length = 0;
    return messages;
  }

  private byteAt(index: number): number {
    return this.buffer[index] ?? 0;
  }

  /** Index after the run of non-sync bytes starting at `from`. */
  private skipToSync(from: number): number {
    let end = from;
    while (end < this.length && !isSyncByte(this.byteAt(end))) {
      end += 1;
    }
    return end;
  }

  private drain(messages: SiMessage[], final: boolean): void {
    let pos = 0;
    while (pos < this.length) {
      const value = this.byteAt(pos);
      if (value === WAKEUP) {
        pos += 1;
        continue;
      }
      if (value === ACK) {
        messages.push({ type: 'ack' });
        pos += 1;
        continue;
      }
      if (value === NAK) {
        messages.push({ type: 'nak' });
        pos += 1;
        continue;
      }
      if (value !== STX) {
        const end = this.skipToSync(pos + 1);
        messages.push({ type: 'error', code: 'GARBAGE', bytesDiscarded: end - pos });
        pos = end;
        continue;
      }
      // value === STX
      if (pos + 1 >= this.length) {
        if (!final) break;
        pos = this.dropIncomplete(messages, pos);
        continue;
      }
      const cmd = this.byteAt(pos + 1);
      if (cmd === STX) {
        // Repeated STX (wakeup sequence): drop the first one.
        pos += 1;
        continue;
      }
      if (!isExtendedCommand(cmd)) {
        const end = this.findBasicFrameEnd(pos + 2, final);
        if (end === null) {
          break;
        }
        messages.push({ type: 'error', code: 'UNSUPPORTED_PROTOCOL', bytesDiscarded: end - pos });
        pos = end;
        continue;
      }
      if (pos + 2 >= this.length) {
        if (!final) break;
        pos = this.dropIncomplete(messages, pos);
        continue;
      }
      const dataLength = this.byteAt(pos + 2);
      const total = dataLength + FRAME_OVERHEAD;
      if (pos + total > this.length) {
        if (!final) break;
        pos = this.dropIncomplete(messages, pos);
        continue;
      }
      if (this.byteAt(pos + total - 1) !== ETX) {
        const end = this.skipToSync(pos + 1);
        messages.push({ type: 'error', code: 'MISSING_ETX', bytesDiscarded: end - pos });
        pos = end;
        continue;
      }
      const expected = siCrc16(this.buffer.subarray(pos + 1, pos + 3 + dataLength));
      const received = (this.byteAt(pos + 3 + dataLength) << 8) | this.byteAt(pos + 4 + dataLength);
      if (expected !== received) {
        messages.push({ type: 'error', code: 'CRC_MISMATCH', bytesDiscarded: total });
        pos += total;
        continue;
      }
      messages.push({
        type: 'frame',
        cmd,
        data: this.buffer.slice(pos + 3, pos + 3 + dataLength),
      });
      pos += total;
    }
    if (pos > 0) {
      this.buffer.copyWithin(0, pos, this.length);
      this.length -= pos;
    }
  }

  /** Final drain: drops an incomplete frame up to the next sync byte and resyncs. */
  private dropIncomplete(messages: SiMessage[], pos: number): number {
    const end = this.skipToSync(pos + 1);
    messages.push({ type: 'error', code: 'INCOMPLETE_FRAME', bytesDiscarded: end - pos });
    return end;
  }

  /**
   * Finds the end (exclusive) of a basic-protocol frame starting before `from`.
   * Basic frames escape control bytes with DLE, so `DLE x` is skipped. Returns
   * null when more input is needed.
   */
  private findBasicFrameEnd(from: number, final: boolean): number | null {
    let index = from;
    while (index < this.length) {
      const value = this.byteAt(index);
      if (value === DLE) {
        index += 2;
        continue;
      }
      if (value === ETX) {
        return index + 1;
      }
      index += 1;
    }
    if (final || this.length - from >= MAX_BASIC_FRAME_SCAN) {
      return Math.min(index, this.length);
    }
    return null;
  }
}

/** Parses a complete byte sequence in one go (convenience for tests and tools). */
export function parseSiStream(bytes: Uint8Array): SiMessage[] {
  const parser = new SiStreamParser();
  return [...parser.push(bytes), ...parser.flush()];
}
