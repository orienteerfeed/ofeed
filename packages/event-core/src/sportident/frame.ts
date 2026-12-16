/**
 * SPORTident extended-protocol frame codec.
 *
 * Frame layout: `STX | CMD | LEN | DATA[LEN] | CRC_HI | CRC_LO | ETX`
 * (total LEN + 6 bytes). The extended protocol uses no DLE byte stuffing.
 * Only the extended protocol (CMD >= 0x80) is supported.
 */
import { siCrc16 } from './crc.js';

export const STX = 0x02;
export const ETX = 0x03;
export const ACK = 0x06;
export const NAK = 0x15;
export const DLE = 0x10;
export const WAKEUP = 0xff;

/** Frame overhead: STX, CMD, LEN, CRC_HI, CRC_LO, ETX. */
export const FRAME_OVERHEAD = 6;
export const MAX_DATA_LENGTH = 0xff;
export const MAX_FRAME_LENGTH = MAX_DATA_LENGTH + FRAME_OVERHEAD;

/** Extended-protocol command codes used by OFeed. */
export const SiCommand = {
  /** Set master/slave mode; data `0x4D` selects direct (master) mode. */
  SET_MASTER_SLAVE: 0xf0,
  /** Get system value: data `addr, count`. */
  GET_SYSTEM_VALUE: 0x83,
  /** Set system value. Listed for recognition only: OFeed never sends it. */
  SET_SYSTEM_VALUE: 0x82,
  /** Beep: data `count`. */
  BEEP: 0xf9,
  SI5_DETECTED: 0xe5,
  SI6_DETECTED: 0xe6,
  SI8_DETECTED: 0xe8,
  CARD_REMOVED: 0xe7,
  /** Read SI5 memory (no data). */
  READ_SI5: 0xb1,
  /** Read one SI6 block: data `block`. */
  READ_SI6: 0xe1,
  /** Read one SI8/9/10/11/SIAC/pCard block: data `block`. */
  READ_SI8: 0xef,
  /**
   * Starts the battery measurement of a SIAC in the station. Not described in
   * the PC Programmer's Guide; the request is the one MeOS and QuickEvent send.
   */
  MEASURE_BATTERY: 0xea,
  /** Autosend punch record (not supported for readout). */
  TRANSMIT_PUNCH: 0xd3,
} as const;

export type SiCommandCode = (typeof SiCommand)[keyof typeof SiCommand];

/** Value of `SET_MASTER_SLAVE` data selecting direct (master) mode. */
export const DIRECT_MODE = 0x4d;

export interface SiFrame {
  cmd: number;
  data: Uint8Array;
}

export type FrameErrorCode =
  | 'TOO_SHORT'
  | 'MISSING_STX'
  | 'MISSING_ETX'
  | 'LENGTH_MISMATCH'
  | 'CRC_MISMATCH'
  | 'UNSUPPORTED_PROTOCOL';

export interface FrameError {
  code: FrameErrorCode;
  message: string;
}

export type FrameDecodeResult = { ok: true; frame: SiFrame } | { ok: false; error: FrameError };

/** Raised for invalid arguments when building frames (programming errors). */
export class SiFrameEncodeError extends Error {
  override readonly name = 'SiFrameEncodeError';
}

export const UNSUPPORTED_PROTOCOL_MESSAGE =
  'The station uses the SPORTident basic protocol. Switch the station to extended protocol mode (SI-Config) and reconnect.';

/** True when `cmd` is an extended-protocol command code. */
export function isExtendedCommand(cmd: number): boolean {
  return cmd >= 0x80 && cmd <= 0xff;
}

/** Encodes one extended-protocol frame. Throws `SiFrameEncodeError` on invalid input. */
export function encodeFrame(cmd: number, data: Uint8Array = new Uint8Array(0)): Uint8Array {
  if (!Number.isInteger(cmd) || cmd < 0x80 || cmd > 0xfe) {
    throw new SiFrameEncodeError(
      `Command 0x${cmd.toString(16)} is not an extended-protocol command`
    );
  }
  if (data.length > MAX_DATA_LENGTH) {
    throw new SiFrameEncodeError(`Frame data length ${data.length} exceeds ${MAX_DATA_LENGTH}`);
  }
  const frame = new Uint8Array(data.length + FRAME_OVERHEAD);
  frame[0] = STX;
  frame[1] = cmd;
  frame[2] = data.length;
  frame.set(data, 3);
  const crc = siCrc16(frame.subarray(1, 3 + data.length));
  frame[3 + data.length] = (crc >> 8) & 0xff;
  frame[4 + data.length] = crc & 0xff;
  frame[5 + data.length] = ETX;
  return frame;
}

/** Decodes exactly one complete frame (no leading wakeup bytes). */
export function decodeFrame(bytes: Uint8Array): FrameDecodeResult {
  if (bytes.length < 2) {
    return fail('TOO_SHORT', `Frame has ${bytes.length} bytes`);
  }
  if (bytes[0] !== STX) {
    return fail('MISSING_STX', 'Frame does not start with STX');
  }
  const cmd = bytes[1] ?? 0;
  if (!isExtendedCommand(cmd)) {
    return fail('UNSUPPORTED_PROTOCOL', UNSUPPORTED_PROTOCOL_MESSAGE);
  }
  if (bytes.length < FRAME_OVERHEAD) {
    return fail('TOO_SHORT', `Frame has ${bytes.length} bytes`);
  }
  const length = bytes[2] ?? 0;
  if (bytes.length !== length + FRAME_OVERHEAD) {
    return fail(
      'LENGTH_MISMATCH',
      `LEN ${length} requires ${length + FRAME_OVERHEAD} bytes, got ${bytes.length}`
    );
  }
  if (bytes[bytes.length - 1] !== ETX) {
    return fail('MISSING_ETX', 'Frame does not end with ETX');
  }
  const expected = siCrc16(bytes.subarray(1, 3 + length));
  const received = ((bytes[3 + length] ?? 0) << 8) | (bytes[4 + length] ?? 0);
  if (expected !== received) {
    return fail(
      'CRC_MISMATCH',
      `CRC 0x${received.toString(16)} does not match 0x${expected.toString(16)}`
    );
  }
  return { ok: true, frame: { cmd, data: bytes.slice(3, 3 + length) } };
}

function fail(code: FrameErrorCode, message: string): FrameDecodeResult {
  return { ok: false, error: { code, message } };
}
