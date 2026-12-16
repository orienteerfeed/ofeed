/**
 * Simulated SPORTident BSM station (extended protocol, handshake mode) and
 * card memory encoders, the inverse of the decoders in `cards.ts`.
 *
 * Intended for tests, demos and offline development; it has never been
 * compared byte-for-byte against real hardware beyond the published facts in
 * docs/architecture/sportident-protocol.md.
 */
import {
  BLOCK_SIZE,
  MODERN_LAYOUTS,
  ModernOffsets,
  NO_TIME,
  PUNCHES_PER_BLOCK,
  SIAC_BATTERY_BLOCK,
  SIAC_BATTERY_LOW,
  SIAC_BATTERY_OK,
  SiacBatteryOffsets,
  SI5_MAX_PUNCHES,
  SI5_TIMED_PUNCHES,
  SI6_PUNCH_BLOCKS,
  Si5Offsets,
  Si6Offsets,
  familyOfCardType,
  si5PunchOffset,
  si6MaxPunches,
  type SiCardFamily,
  type SiCardType,
} from './cards.js';
import { DIRECT_MODE, NAK, SiCommand, encodeFrame } from './frame.js';
import { SiStreamParser } from './stream-parser.js';

export interface SimulatedTime {
  /** Control/station code (0..511). Ignored for SI5 start/finish/check. */
  code?: number;
  secondsOfHalfDay: number | null;
  pm?: boolean;
  /** 0 = Sunday ... 6 = Saturday; omitted = unknown (111). */
  dayOfWeek?: number;
  weekCounter?: number;
  /** Raw PTD bit 7; on start and finish `code` is then the 1/256 s value. */
  ptdHighBit?: boolean;
}

export interface SimulatedPunch extends SimulatedTime {
  code: number;
}

export interface SimulatedCard {
  cardType: SiCardType;
  cardNumber: number;
  /** SI5 only: series byte for numbers below 100000 (default 1). */
  si5Series?: 0 | 1;
  start?: SimulatedTime | null;
  finish?: SimulatedTime | null;
  check?: SimulatedTime | null;
  clear?: SimulatedTime | null;
  punches: SimulatedPunch[];
  /** Override for the stored punch count (default `punches.length`). */
  storedPunchCount?: number;
  /** SIAC only: battery after a measurement (default 3.07 V, OK, 2025-01-15). */
  battery?: { voltageMv?: number; low?: boolean; batteryDate?: string };
  /** Personal text written into the card-holder area (for redaction tests). */
  cardHolderText?: string;
}

export class SimulatorError extends Error {
  override readonly name = 'SimulatorError';
}

// ---------------------------------------------------------------------------
// Encoders

function writeU16(block: Uint8Array, offset: number, value: number): void {
  block[offset] = (value >> 8) & 0xff;
  block[offset + 1] = value & 0xff;
}

function writeU24(block: Uint8Array, offset: number, value: number): void {
  block[offset] = (value >> 16) & 0xff;
  block[offset + 1] = (value >> 8) & 0xff;
  block[offset + 2] = value & 0xff;
}

function writeAscii(target: Uint8Array, offset: number, end: number, text: string): void {
  for (let i = 0; offset + i < end && i < text.length; i += 1) {
    target[offset + i] = text.charCodeAt(i) & 0x7f;
  }
}

function validateTime(time: SimulatedTime): void {
  const seconds = time.secondsOfHalfDay;
  if (seconds !== null && (!Number.isInteger(seconds) || seconds < 0 || seconds >= 43200)) {
    throw new SimulatorError(`secondsOfHalfDay ${seconds} is outside 0..43199`);
  }
  const code = time.code ?? 0;
  if (!Number.isInteger(code) || code < 0 || code > 511) {
    throw new SimulatorError(`Code ${code} is outside 0..511`);
  }
}

/** Encodes a `PTD CN PTH PTL` record. */
export function encodeTimeRecord4(target: Uint8Array, offset: number, time: SimulatedTime): void {
  validateTime(time);
  const code = time.code ?? 0;
  const day = time.dayOfWeek ?? 7;
  let ptd = time.pm === true ? 0x01 : 0x00;
  ptd |= (day & 0x07) << 1;
  ptd |= ((time.weekCounter ?? 0) & 0x03) << 4;
  ptd |= code > 0xff ? 0x40 : 0x00;
  ptd |= time.ptdHighBit === true ? 0x80 : 0x00;
  target[offset] = ptd;
  target[offset + 1] = code & 0xff;
  writeU16(target, offset + 2, time.secondsOfHalfDay ?? NO_TIME);
}

function encodeOptional4(
  target: Uint8Array,
  offset: number,
  time: SimulatedTime | null | undefined
): void {
  if (time === null || time === undefined) {
    target.fill(0xee, offset, offset + 4);
  } else {
    encodeTimeRecord4(target, offset, time);
  }
}

function si5Number(card: SimulatedCard): { series: number; raw: number } {
  const n = card.cardNumber;
  if (n < 100000) {
    if (n > 0xffff) throw new SimulatorError(`SI5 number ${n} is not representable`);
    return { series: card.si5Series ?? 1, raw: n };
  }
  const series = Math.floor(n / 100000);
  const raw = n % 100000;
  if (raw > 0xffff) throw new SimulatorError(`SI5 number ${n} is not representable`);
  return { series, raw };
}

/** Encodes the 128-byte SI5 memory image. */
export function encodeSi5Memory(card: SimulatedCard): Uint8Array {
  const block = new Uint8Array(BLOCK_SIZE);
  const { series, raw } = si5Number(card);
  block[Si5Offsets.CN1] = (raw >> 8) & 0xff;
  block[Si5Offsets.CN0] = raw & 0xff;
  block[Si5Offsets.SERIES] = series;
  const time = (offset: number, value: SimulatedTime | null | undefined): void => {
    if (value) validateTime(value);
    writeU16(block, offset, value?.secondsOfHalfDay ?? NO_TIME);
  };
  time(Si5Offsets.START, card.start);
  time(Si5Offsets.FINISH, card.finish);
  time(Si5Offsets.CHECK, card.check);
  const stored = card.storedPunchCount ?? card.punches.length;
  block[Si5Offsets.COUNT_PLUS_ONE] = Math.min(stored + 1, 0xff);
  block.fill(0xee, Si5Offsets.PUNCHES, BLOCK_SIZE);
  for (let row = 0; row < 6; row += 1) {
    block[Si5Offsets.PUNCHES + 16 * row] = 0x00;
  }
  card.punches.slice(0, SI5_MAX_PUNCHES).forEach((punch, index) => {
    validateTime(punch);
    if (punch.code > 0xff) throw new SimulatorError('SI5 codes are limited to 255');
    const offset = si5PunchOffset(index);
    block[offset] = punch.code;
    if (index < SI5_TIMED_PUNCHES) {
      writeU16(block, offset + 1, punch.secondsOfHalfDay ?? NO_TIME);
    }
  });
  return block;
}

function emptyBlocks(count: number): Map<number, Uint8Array> {
  const blocks = new Map<number, Uint8Array>();
  for (let i = 0; i < count; i += 1) blocks.set(i, new Uint8Array(BLOCK_SIZE).fill(0xee));
  return blocks;
}

function mustGet(blocks: Map<number, Uint8Array>, blockNumber: number): Uint8Array {
  const block = blocks.get(blockNumber);
  if (block === undefined) throw new SimulatorError(`Block ${blockNumber} is not encoded`);
  return block;
}

/** Encodes the 8 blocks of an SI6 / SI6* card. */
export function encodeSi6Memory(card: SimulatedCard): Map<number, Uint8Array> {
  const blocks = emptyBlocks(8);
  const block0 = mustGet(blocks, 0);
  block0.fill(0x00, 0, 0x14);
  writeU24(block0, Si6Offsets.CARD_NUMBER, card.cardNumber);
  block0[Si6Offsets.PUNCH_COUNT] = Math.min(card.storedPunchCount ?? card.punches.length, 0xff);
  encodeOptional4(block0, Si6Offsets.FINISH, card.finish);
  encodeOptional4(block0, Si6Offsets.START, card.start);
  encodeOptional4(block0, Si6Offsets.CHECK, card.check);
  encodeOptional4(block0, Si6Offsets.CLEAR, card.clear);
  if (card.cardHolderText !== undefined) {
    writeAscii(block0, 0x30, BLOCK_SIZE, card.cardHolderText);
    writeAscii(mustGet(blocks, 1), 0, BLOCK_SIZE, card.cardHolderText);
    if (card.cardType !== 'SI6_STAR') {
      for (const n of [2, 3, 4, 5])
        writeAscii(mustGet(blocks, n), 0, BLOCK_SIZE, card.cardHolderText);
    }
  }
  card.punches.slice(0, si6MaxPunches(card.cardType)).forEach((punch, index) => {
    const blockNumber = SI6_PUNCH_BLOCKS[Math.floor(index / PUNCHES_PER_BLOCK)];
    if (blockNumber === undefined) throw new SimulatorError(`SI6 punch ${index} has no block`);
    encodeTimeRecord4(mustGet(blocks, blockNumber), (index % PUNCHES_PER_BLOCK) * 4, punch);
  });
  return blocks;
}

function encodeSiacBattery(block: Uint8Array, battery: SimulatedCard['battery']): void {
  const [year = 0, month = 0, day = 0] = (battery?.batteryDate ?? '2025-01-15')
    .split('-')
    .map(Number);
  block.set([year - 2000, month, day], SiacBatteryOffsets.BATTERY_DATE);
  // The voltage is stored by the measurement only (see `SimulatedStation`).
  block[SiacBatteryOffsets.VOLTAGE] = 0x00;
  block[SiacBatteryOffsets.LOW_INDICATOR] = battery?.low ? SIAC_BATTERY_LOW : SIAC_BATTERY_OK;
}

const MODERN_SERIES: Readonly<Partial<Record<SiCardType, number>>> = {
  SI8: 0x02,
  SI9: 0x01,
  PCARD: 0x04,
  TCARD: 0x06,
  FCARD: 0x0e,
  SI10: 0x0f,
  SI11: 0x0f,
  SIAC: 0x0f,
};

/** Encodes the memory blocks of an SI8/9/10/11/SIAC/pCard (tCard/fCard: header only). */
export function encodeModernMemory(card: SimulatedCard): Map<number, Uint8Array> {
  const series = MODERN_SERIES[card.cardType];
  if (series === undefined) {
    throw new SimulatorError(`${card.cardType} is not a modern card type`);
  }
  const layout = MODERN_LAYOUTS[card.cardType];
  const blockCount = layout !== undefined && layout.punchStart >= 4 * BLOCK_SIZE ? 8 : 2;
  const blocks = emptyBlocks(blockCount);
  const block0 = mustGet(blocks, 0);
  block0.fill(0x00, 0, 0x08);
  encodeOptional4(block0, ModernOffsets.CHECK, card.check);
  encodeOptional4(block0, ModernOffsets.START, card.start);
  encodeOptional4(block0, ModernOffsets.FINISH, card.finish);
  block0[0x14] = 0x00;
  block0[0x15] = 0x00;
  block0[ModernOffsets.PUNCH_COUNT] = Math.min(card.storedPunchCount ?? card.punches.length, 0xff);
  block0[0x17] = 0x00;
  block0[ModernOffsets.SERIES] = series;
  writeU24(block0, ModernOffsets.CARD_NUMBER, card.cardNumber);
  block0.fill(0x00, 0x1c, 0x20);
  if (card.cardHolderText !== undefined) {
    const holderEnd = layout?.punchStart ?? blockCount * BLOCK_SIZE;
    for (let blockNumber = 0; blockNumber * BLOCK_SIZE < holderEnd; blockNumber += 1) {
      const from = blockNumber === 0 ? ModernOffsets.CARD_HOLDER : 0;
      const to = Math.min(BLOCK_SIZE, holderEnd - blockNumber * BLOCK_SIZE);
      if (to > from) writeAscii(mustGet(blocks, blockNumber), from, to, card.cardHolderText);
    }
  }
  if (card.cardType === 'SIAC') {
    encodeSiacBattery(mustGet(blocks, SIAC_BATTERY_BLOCK), card.battery);
  }
  if (layout !== undefined) {
    card.punches.slice(0, layout.maxPunches).forEach((punch, index) => {
      const absolute = layout.punchStart + 4 * index;
      encodeTimeRecord4(
        mustGet(blocks, Math.floor(absolute / BLOCK_SIZE)),
        absolute % BLOCK_SIZE,
        punch
      );
    });
  }
  return blocks;
}

/** Encodes the full memory of any card as block-number → bytes. */
export function encodeCardMemory(card: SimulatedCard): Map<number, Uint8Array> {
  const family = familyOfCardType(card.cardType);
  if (family === 'SI5') return new Map([[0, encodeSi5Memory(card)]]);
  if (family === 'SI6') return encodeSi6Memory(card);
  return encodeModernMemory(card);
}

// ---------------------------------------------------------------------------
// Station

export type SimulatedFault =
  /** Flip one CRC bit of the next block reply. */
  | { type: 'CORRUPT_CRC' }
  /** Send only the first `keepBytes` bytes of the next block reply. */
  | { type: 'TRUNCATE'; keepBytes: number }
  /** Card is pulled out instead of answering the next block request. */
  | { type: 'REMOVE_CARD' }
  /** Prepend garbage bytes to the next block reply. */
  | { type: 'GARBAGE'; bytes: Uint8Array }
  /** Do not answer the next block request at all. */
  | { type: 'DROP' };

export interface SimulatedStationOptions {
  stationCode?: number;
  /** System value at 0x71 (default 0x05 = readout). */
  mode?: number;
  /** System value at 0x74 (default 0x05 = extended + handshake). */
  protocolBits?: number;
  /** False: the station answers the battery measurement with NAK (default true). */
  batterySupported?: boolean;
}

const DETECTION_COMMAND: Readonly<Record<SiCardFamily, number>> = {
  SI5: SiCommand.SI5_DETECTED,
  SI6: SiCommand.SI6_DETECTED,
  SI8: SiCommand.SI8_DETECTED,
};

/** Byte-accurate model of a BSM readout station driven by host commands. */
export class SimulatedStation {
  readonly stationCode: number;
  private readonly systemMemory = new Uint8Array(0x80);
  private readonly batterySupported: boolean;
  private readonly parser = new SiStreamParser();
  private card: SimulatedCard | null = null;
  private memory: Map<number, Uint8Array> = new Map();
  private readonly faults: SimulatedFault[] = [];
  /** Every command code received from the host, in order (for audits in tests). */
  readonly receivedCommands: number[] = [];
  /** Number of raw ACK bytes received (successful readouts confirmed by the host). */
  acksReceived = 0;

  constructor(options: SimulatedStationOptions = {}) {
    this.stationCode = options.stationCode ?? 1;
    this.batterySupported = options.batterySupported ?? true;
    this.systemMemory[0x71] = options.mode ?? 0x05;
    this.systemMemory[0x74] = options.protocolBits ?? 0x05;
  }

  get insertedCard(): SimulatedCard | null {
    return this.card;
  }

  /** Inserts a card; returns the detection frame the station sends. */
  insertCard(card: SimulatedCard): Uint8Array {
    this.card = card;
    this.memory = encodeCardMemory(card);
    const family = familyOfCardType(card.cardType);
    return encodeFrame(DETECTION_COMMAND[family], this.cardIdBytes(card, family));
  }

  /** Removes the card; returns the E7 frame (empty when no card was inserted). */
  removeCard(): Uint8Array {
    const card = this.card;
    if (card === null) return new Uint8Array(0);
    this.card = null;
    this.memory = new Map();
    return encodeFrame(
      SiCommand.CARD_REMOVED,
      this.cardIdBytes(card, familyOfCardType(card.cardType))
    );
  }

  /** Schedules a fault applied to the next block reply. */
  injectFault(fault: SimulatedFault): void {
    this.faults.push(fault);
  }

  /** Raw memory of the inserted card (copy). */
  cardMemory(): Map<number, Uint8Array> {
    return new Map([...this.memory.entries()].map(([k, v]) => [k, v.slice()]));
  }

  /** Feeds bytes sent by the host; returns the station's response bytes. */
  receive(bytes: Uint8Array): Uint8Array {
    const responses: Uint8Array[] = [];
    for (const message of this.parser.push(bytes)) {
      if (message.type === 'ack') {
        this.acksReceived += 1;
        continue;
      }
      if (message.type !== 'frame') {
        responses.push(Uint8Array.of(NAK));
        continue;
      }
      this.receivedCommands.push(message.cmd);
      responses.push(this.respond(message.cmd, message.data));
    }
    return concatBytes(responses);
  }

  private respond(cmd: number, data: Uint8Array): Uint8Array {
    switch (cmd) {
      case SiCommand.SET_MASTER_SLAVE:
        return encodeFrame(cmd, Uint8Array.of(...this.stationBytes(), data[0] ?? DIRECT_MODE));
      case SiCommand.GET_SYSTEM_VALUE: {
        const address = data[0] ?? 0;
        const count = data[1] ?? 0;
        if (address + count > this.systemMemory.length) return Uint8Array.of(NAK);
        return encodeFrame(
          cmd,
          Uint8Array.of(
            ...this.stationBytes(),
            address,
            ...this.systemMemory.subarray(address, address + count)
          )
        );
      }
      case SiCommand.BEEP:
        return encodeFrame(cmd, Uint8Array.of(...this.stationBytes(), data[0] ?? 1));
      case SiCommand.READ_SI5:
      case SiCommand.READ_SI6:
      case SiCommand.READ_SI8:
        return this.respondBlock(cmd, data);
      case SiCommand.MEASURE_BATTERY: {
        const block = this.memory.get(SIAC_BATTERY_BLOCK);
        if (!this.batterySupported || this.card?.cardType !== 'SIAC' || block === undefined) {
          return Uint8Array.of(NAK);
        }
        block[SiacBatteryOffsets.VOLTAGE] = Math.round(
          ((this.card.battery?.voltageMv ?? 3070) - 1900) / 90
        );
        return this.applyFault(
          encodeFrame(cmd, Uint8Array.of(...this.stationBytes(), data[0] ?? 0))
        );
      }
      default:
        return Uint8Array.of(NAK);
    }
  }

  private respondBlock(cmd: number, data: Uint8Array): Uint8Array {
    const card = this.card;
    if (card === null) return Uint8Array.of(NAK);
    const family = familyOfCardType(card.cardType);
    const expected =
      family === 'SI5'
        ? SiCommand.READ_SI5
        : family === 'SI6'
          ? SiCommand.READ_SI6
          : SiCommand.READ_SI8;
    if (cmd !== expected) return Uint8Array.of(NAK);
    const blockNumber = family === 'SI5' ? 0 : (data[0] ?? 0);
    const block = this.memory.get(blockNumber);
    if (block === undefined) return Uint8Array.of(NAK);
    const payload =
      family === 'SI5'
        ? Uint8Array.of(...this.stationBytes(), ...block)
        : Uint8Array.of(...this.stationBytes(), blockNumber, ...block);
    const frame = encodeFrame(cmd, payload);
    return this.applyFault(frame);
  }

  private applyFault(frame: Uint8Array): Uint8Array {
    const fault = this.faults.shift();
    if (fault === undefined) return frame;
    switch (fault.type) {
      case 'CORRUPT_CRC': {
        const corrupted = frame.slice();
        const index = corrupted.length - 2;
        corrupted[index] = (corrupted[index] ?? 0) ^ 0x01;
        return corrupted;
      }
      case 'TRUNCATE':
        return frame.slice(0, Math.max(0, Math.min(fault.keepBytes, frame.length - 1)));
      case 'REMOVE_CARD':
        return this.removeCard();
      case 'GARBAGE':
        return concatBytes([fault.bytes, frame]);
      case 'DROP':
        return new Uint8Array(0);
    }
  }

  private stationBytes(): [number, number] {
    return [(this.stationCode >> 8) & 0xff, this.stationCode & 0xff];
  }

  private cardIdBytes(card: SimulatedCard, family: SiCardFamily): Uint8Array {
    const [sh, sl] = this.stationBytes();
    if (family === 'SI5') {
      const { series, raw } = si5Number(card);
      return Uint8Array.of(sh, sl, 0x00, series, (raw >> 8) & 0xff, raw & 0xff);
    }
    const n = card.cardNumber;
    const cn3 = family === 'SI8' ? (MODERN_SERIES[card.cardType] ?? 0) : 0x00;
    return Uint8Array.of(sh, sl, cn3, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  }
}

export function concatBytes(parts: readonly Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
