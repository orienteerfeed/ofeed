/**
 * SPORTident card memory decoders.
 *
 * Decoders return raw 12-hour times only. Converting them to absolute
 * timestamps (AM/PM disambiguation, day rollover, zero time) belongs to the
 * timing engine, which is supplied through `toTimingReadout`'s `resolve`.
 *
 * GDPR: card-holder data (name, club, e-mail, phone, birthday) stored on SI6
 * and modern cards is never read by these decoders.
 */

export const BLOCK_SIZE = 128;
/** Marker for "no time" in a 16-bit time field. */
export const NO_TIME = 0xeeee;

export type SiCardType =
  | 'SI5'
  | 'SI6'
  | 'SI6_STAR'
  | 'SI8'
  | 'SI9'
  | 'SI10'
  | 'SI11'
  | 'SIAC'
  | 'PCARD'
  | 'TCARD'
  | 'FCARD';

/** Memory family, as announced by the detection frame (E5/E6/E8). */
export type SiCardFamily = 'SI5' | 'SI6' | 'SI8';

/** One raw time record as stored on the card. */
export interface SiTimeRecord {
  /**
   * Control code: CN + 256 * PTD bit 6. Null when the record has no code: SI5
   * start/finish/check, and start/finish whose CN byte holds a sub-second value.
   */
  code: number | null;
  /** Raw CN byte. */
  cnRaw: number | null;
  /**
   * Fraction of the second in 1/256 s, stored in the CN byte of start, finish,
   * check and clear when PTD bit 7 is set (station firmware 5.49+). Null when
   * the card has whole seconds only. Not applied to the time.
   */
  subsecond256: number | null;
  /** Seconds within the 12-hour half day, null for 0xEEEE (no time). */
  secondsOfHalfDay: number | null;
  /** PTD bit 0; null when the card stores no AM/PM flag (SI5). */
  pm: boolean | null;
  /** 0 = Sunday ... 6 = Saturday; null when unknown (111) or not stored. */
  dayOfWeek: number | null;
  /** PTD bits 5..4; null when not stored. */
  weekCounter: number | null;
  /** PTD bit 7, raw; see `subsecond256`. */
  ptdHighBit: boolean | null;
}

/** A punch record always carries a control code. */
export interface SiPunchRecord extends SiTimeRecord {
  code: number;
}

/** Battery state of a SIAC, measured by the readout station. */
export interface SiacBattery {
  /** Measured voltage in mV; null when the stored value is not plausible. */
  voltageMv: number | null;
  /** The card's own low-battery indicator; null when it is not known. */
  low: boolean | null;
  /** Date of the battery (YYYY-MM-DD); null when not stored. */
  batteryDate: string | null;
}

export interface DecodedCard {
  cardNumber: number;
  cardType: SiCardType;
  startRaw: SiTimeRecord | null;
  finishRaw: SiTimeRecord | null;
  checkRaw: SiTimeRecord | null;
  clearRaw: SiTimeRecord | null;
  punches: SiPunchRecord[];
  /** Punch count as stored on the card. */
  punchCount: number;
  /** True when fewer punches were decoded than the card reports. */
  truncated: boolean;
  /** SIAC only, when the station measured it; null otherwise. */
  battery: SiacBattery | null;
}

export type CardDecodeErrorCode = 'UNSUPPORTED_CARD' | 'MISSING_BLOCK' | 'INVALID_BLOCK';

export type CardDecodeResult =
  { ok: true; card: DecodedCard } | { ok: false; code: CardDecodeErrorCode; message: string };

/** Card blocks keyed by block number (SI5 uses block 0 only). */
export type CardBlocks = ReadonlyMap<number, Uint8Array>;

// ---------------------------------------------------------------------------
// Card numbers and types

/**
 * Printed SI5 card number. Series 0 and 1 are not prefixed (choice aligned with
 * sireader, QuickEvent and MeOS card5 decoding; see protocol doc).
 */
export function decodeCardNumberSi5(series: number, hi: number, lo: number): number {
  const raw = ((hi & 0xff) << 8) | (lo & 0xff);
  if (series <= 1) {
    return raw;
  }
  return series * 100000 + raw;
}

/** Card type by number range; null when the number is outside every known range. */
export function cardTypeFromNumber(cardNumber: number): SiCardType | null {
  const n = cardNumber;
  if (!Number.isInteger(n) || n <= 0) return null;
  if (n < 500000) return 'SI5';
  if (n < 1000000) return 'SI6';
  if (n < 2000000) return 'SI9';
  if (n >= 2003000 && n <= 2003999) return 'SI6';
  if (n < 3000000) return 'SI8';
  if (n < 4000000) return null;
  if (n < 5000000) return 'PCARD';
  if (n < 6000000) return null;
  if (n < 7000000) return 'TCARD';
  if (n < 8000000) return 'SI10';
  if (n < 9000000) return 'SIAC';
  if (n < 10000000) return 'SI11';
  if (n >= 14000000 && n <= 14999999) return 'FCARD';
  if (n >= 16711680 && n <= 16777215) return 'SI6_STAR';
  return null;
}

/** Card types whose memory layout OFeed can decode. */
export function isSupportedCardType(cardType: SiCardType): boolean {
  return cardType !== 'TCARD' && cardType !== 'FCARD';
}

/** Memory family used to read a given card type. */
export function familyOfCardType(cardType: SiCardType): SiCardFamily {
  if (cardType === 'SI5') return 'SI5';
  if (cardType === 'SI6' || cardType === 'SI6_STAR') return 'SI6';
  return 'SI8';
}

// ---------------------------------------------------------------------------
// Low-level helpers

function u8(block: Uint8Array, offset: number): number {
  return block[offset] ?? 0;
}

function u16(block: Uint8Array, offset: number): number {
  return (u8(block, offset) << 8) | u8(block, offset + 1);
}

function u24(block: Uint8Array, offset: number): number {
  return (u8(block, offset) << 16) | (u8(block, offset + 1) << 8) | u8(block, offset + 2);
}

/** True for an empty 4-byte record (EEEEEEEE or 00000000). */
export function isEmptyRecord(block: Uint8Array, offset: number): boolean {
  let allEe = true;
  let allZero = true;
  for (let i = 0; i < 4; i += 1) {
    const value = u8(block, offset + i);
    if (value !== 0xee) allEe = false;
    if (value !== 0x00) allZero = false;
  }
  return allEe || allZero;
}

/** Decodes a 4-byte `PTD CN PTH PTL` record. */
export function decodeTimeRecord4(block: Uint8Array, offset: number): SiPunchRecord {
  const ptd = u8(block, offset);
  const cn = u8(block, offset + 1);
  const time = u16(block, offset + 2);
  const day = (ptd >> 1) & 0x07;
  return {
    code: cn + ((ptd >> 6) & 0x01) * 256,
    cnRaw: cn,
    subsecond256: null,
    secondsOfHalfDay: time === NO_TIME ? null : time,
    pm: (ptd & 0x01) === 1,
    dayOfWeek: day === 0x07 ? null : day,
    weekCounter: (ptd >> 4) & 0x03,
    ptdHighBit: (ptd & 0x80) !== 0,
  };
}

function optionalRecord4(block: Uint8Array, offset: number): SiTimeRecord | null {
  if (isEmptyRecord(block, offset)) return null;
  const record = decodeTimeRecord4(block, offset);
  // Start, finish, check and clear: PTD bit 7 turns the CN byte into 1/256 s.
  return record.ptdHighBit ? { ...record, code: null, subsecond256: record.cnRaw } : record;
}

function si5Time(block: Uint8Array, offset: number): SiTimeRecord {
  const time = u16(block, offset);
  return {
    code: null,
    cnRaw: null,
    subsecond256: null,
    secondsOfHalfDay: time === NO_TIME ? null : time,
    pm: null,
    dayOfWeek: null,
    weekCounter: null,
    ptdHighBit: null,
  };
}

function validateBlock(
  block: Uint8Array | undefined,
  blockNumber: number
): CardDecodeResult | null {
  if (block === undefined) {
    return { ok: false, code: 'MISSING_BLOCK', message: `Block ${blockNumber} is missing` };
  }
  if (block.length !== BLOCK_SIZE) {
    return {
      ok: false,
      code: 'INVALID_BLOCK',
      message: `Block ${blockNumber} has ${block.length} bytes, expected ${BLOCK_SIZE}`,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// SI5

export const SI5_MAX_PUNCHES = 36;
export const SI5_TIMED_PUNCHES = 30;

export const Si5Offsets = {
  CN1: 0x04,
  CN0: 0x05,
  SERIES: 0x06,
  START: 0x13,
  FINISH: 0x15,
  COUNT_PLUS_ONE: 0x17,
  CHECK: 0x19,
  PUNCHES: 0x20,
} as const;

/** Offset of SI5 punch `index` (0..35). Punches 30..35 store the code only. */
export function si5PunchOffset(index: number): number {
  if (index < SI5_TIMED_PUNCHES) {
    return Si5Offsets.PUNCHES + 16 * Math.floor(index / 5) + 1 + 3 * (index % 5);
  }
  return Si5Offsets.PUNCHES + 16 * (index - SI5_TIMED_PUNCHES);
}

export function decodeSi5(block: Uint8Array): CardDecodeResult {
  const invalid = validateBlock(block, 0);
  if (invalid) return invalid;
  const cardNumber = decodeCardNumberSi5(
    u8(block, Si5Offsets.SERIES),
    u8(block, Si5Offsets.CN1),
    u8(block, Si5Offsets.CN0)
  );
  const optionalTime = (offset: number): SiTimeRecord | null =>
    u16(block, offset) === NO_TIME ? null : si5Time(block, offset);
  const punchCount = Math.max(0, u8(block, Si5Offsets.COUNT_PLUS_ONE) - 1);
  const decodedCount = Math.min(punchCount, SI5_MAX_PUNCHES);
  const punches: SiPunchRecord[] = [];
  for (let i = 0; i < decodedCount; i += 1) {
    const offset = si5PunchOffset(i);
    const code = u8(block, offset);
    const timed = i < SI5_TIMED_PUNCHES ? si5Time(block, offset + 1) : null;
    punches.push({
      code,
      cnRaw: code,
      subsecond256: null,
      secondsOfHalfDay: timed?.secondsOfHalfDay ?? null,
      pm: null,
      dayOfWeek: null,
      weekCounter: null,
      ptdHighBit: null,
    });
  }
  return {
    ok: true,
    card: {
      cardNumber,
      cardType: 'SI5',
      startRaw: optionalTime(Si5Offsets.START),
      finishRaw: optionalTime(Si5Offsets.FINISH),
      checkRaw: optionalTime(Si5Offsets.CHECK),
      clearRaw: null,
      punches,
      punchCount,
      truncated: decodedCount < punchCount,
      battery: null,
    },
  };
}

// ---------------------------------------------------------------------------
// SI6 / SI6*

export const Si6Offsets = {
  CARD_NUMBER: 0x0b,
  PUNCH_COUNT: 0x12,
  FINISH: 0x14,
  START: 0x18,
  CHECK: 0x1c,
  CLEAR: 0x20,
} as const;

/** Blocks holding SI6 punches, in punch order (32 punches per block). */
export const SI6_PUNCH_BLOCKS: readonly number[] = [6, 7, 2, 3, 4, 5];
export const SI6_MAX_PUNCHES = 64;
export const SI6_STAR_MAX_PUNCHES = 192;
export const PUNCHES_PER_BLOCK = BLOCK_SIZE / 4;

export function si6MaxPunches(cardType: SiCardType): number {
  return cardType === 'SI6_STAR' ? SI6_STAR_MAX_PUNCHES : SI6_MAX_PUNCHES;
}

/** SI6 card type from block 0 (number range; SI6* uses the 16711680+ range). */
export function si6CardTypeFromBlock0(block0: Uint8Array): SiCardType {
  return cardTypeFromNumber(u24(block0, Si6Offsets.CARD_NUMBER)) === 'SI6_STAR'
    ? 'SI6_STAR'
    : 'SI6';
}

export function decodeSi6(blocks: CardBlocks): CardDecodeResult {
  const block0 = blocks.get(0);
  const invalid = validateBlock(block0, 0);
  if (invalid || block0 === undefined) {
    return invalid ?? { ok: false, code: 'MISSING_BLOCK', message: 'Block 0 is missing' };
  }
  const cardNumber = u24(block0, Si6Offsets.CARD_NUMBER);
  const cardType = si6CardTypeFromBlock0(block0);
  const punchCount = u8(block0, Si6Offsets.PUNCH_COUNT);
  const wanted = Math.min(punchCount, si6MaxPunches(cardType));
  const punches: SiPunchRecord[] = [];
  for (let i = 0; i < wanted; i += 1) {
    const blockNumber = SI6_PUNCH_BLOCKS[Math.floor(i / PUNCHES_PER_BLOCK)];
    const block = blockNumber === undefined ? undefined : blocks.get(blockNumber);
    if (blockNumber === undefined || block === undefined) break;
    const blockError = validateBlock(block, blockNumber);
    if (blockError) return blockError;
    punches.push(decodeTimeRecord4(block, (i % PUNCHES_PER_BLOCK) * 4));
  }
  return {
    ok: true,
    card: {
      cardNumber,
      cardType,
      startRaw: optionalRecord4(block0, Si6Offsets.START),
      finishRaw: optionalRecord4(block0, Si6Offsets.FINISH),
      checkRaw: optionalRecord4(block0, Si6Offsets.CHECK),
      clearRaw: optionalRecord4(block0, Si6Offsets.CLEAR),
      punches,
      punchCount,
      truncated: punches.length < punchCount,
      battery: null,
    },
  };
}

// ---------------------------------------------------------------------------
// SI8 / SI9 / SI10 / SI11 / SIAC / pCard

export const ModernOffsets = {
  CHECK: 0x08,
  START: 0x0c,
  FINISH: 0x10,
  PUNCH_COUNT: 0x16,
  SERIES: 0x18,
  CARD_NUMBER: 0x19,
  CARD_HOLDER: 0x20,
} as const;

export interface ModernLayout {
  /** Absolute card offset (block * 128 + offset) of punch 0. */
  punchStart: number;
  maxPunches: number;
}

export const MODERN_LAYOUTS: Readonly<Partial<Record<SiCardType, ModernLayout>>> = {
  SI8: { punchStart: 0x88, maxPunches: 30 },
  SI9: { punchStart: 0x38, maxPunches: 50 },
  PCARD: { punchStart: 0xb0, maxPunches: 20 },
  SI10: { punchStart: 0x200, maxPunches: 128 },
  SI11: { punchStart: 0x200, maxPunches: 128 },
  SIAC: { punchStart: 0x200, maxPunches: 128 },
};

const SERIES_TO_TYPE: Readonly<Record<number, SiCardType>> = {
  0x01: 'SI9',
  0x02: 'SI8',
  0x04: 'PCARD',
  0x06: 'TCARD',
  0x0e: 'FCARD',
};

/**
 * Card type of a modern card from block 0: the series nibble at 0x18 first;
 * series 0x0F (SI10/SI11/SIAC share one layout) and unknown series fall back
 * to the number range. Never uses the E8 detection CN3 byte.
 */
export function modernCardTypeFromBlock0(block0: Uint8Array): SiCardType | null {
  const series = u8(block0, ModernOffsets.SERIES) & 0x0f;
  const byNumber = cardTypeFromNumber(u24(block0, ModernOffsets.CARD_NUMBER));
  const bySeries = SERIES_TO_TYPE[series];
  if (bySeries !== undefined) return bySeries;
  if (series === 0x0f) {
    return byNumber === 'SI10' || byNumber === 'SI11' || byNumber === 'SIAC' ? byNumber : 'SI10';
  }
  return byNumber !== null && familyOfCardType(byNumber) === 'SI8' ? byNumber : null;
}

/** Card number of a modern card (24-bit at 0x19..0x1B). */
export function modernCardNumber(block0: Uint8Array): number {
  return u24(block0, ModernOffsets.CARD_NUMBER);
}

/** Stored punch count of a modern card (0x16). */
export function modernPunchCount(block0: Uint8Array): number {
  return u8(block0, ModernOffsets.PUNCH_COUNT);
}

/** Block of a SIAC with its battery data (card pages 0x60..0x7F). */
export const SIAC_BATTERY_BLOCK = 3;

/** Offsets within `SIAC_BATTERY_BLOCK`. */
export const SiacBatteryOffsets = {
  /** Page 0x6F: battery date, year - 2000, month, day. */
  BATTERY_DATE: 0x3c,
  /** Page 0x71: MVBAT, the voltage of the last measurement. */
  VOLTAGE: 0x47,
  /** Page 0x75: LBAT, low-battery indicator. */
  LOW_INDICATOR: 0x55,
} as const;

export const SIAC_BATTERY_OK = 0xaa;
export const SIAC_BATTERY_LOW = 0x6c;
const SIAC_MAX_PLAUSIBLE_MV = 5000;

/** MVBAT to millivolts: 1.9 V + 0.09 V per step, as MeOS and QuickEvent read it. */
export function siacVoltageMv(raw: number): number | null {
  const voltageMv = 1900 + raw * 90;
  return voltageMv > SIAC_MAX_PLAUSIBLE_MV ? null : voltageMv;
}

/** Battery data of a SIAC; meaningful only after `MEASURE_BATTERY`. */
export function decodeSiacBattery(block: Uint8Array): SiacBattery {
  const indicator = u8(block, SiacBatteryOffsets.LOW_INDICATOR);
  return {
    voltageMv: siacVoltageMv(u8(block, SiacBatteryOffsets.VOLTAGE)),
    low: indicator === SIAC_BATTERY_OK ? false : indicator === SIAC_BATTERY_LOW ? true : null,
    batteryDate: shortIsoDate(
      u8(block, SiacBatteryOffsets.BATTERY_DATE),
      u8(block, SiacBatteryOffsets.BATTERY_DATE + 1),
      u8(block, SiacBatteryOffsets.BATTERY_DATE + 2)
    ),
  };
}

/** Voltage below which MeOS reports a SIAC battery as bad. */
export const SIAC_MIN_VOLTAGE_MV = 2445;

/**
 * Whether the battery needs replacing: the card's own indicator first, then
 * the voltage (Reader BT has no indicator). Null when neither is known.
 */
export function isSiacBatteryLow(battery: Pick<SiacBattery, 'low' | 'voltageMv'>): boolean | null {
  if (battery.low !== null) return battery.low;
  return battery.voltageMv === null ? null : battery.voltageMv < SIAC_MIN_VOLTAGE_MV;
}

/** `YYYY-MM-DD` from a year since 2000, month and day; null for an invalid date. */
export function shortIsoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(2000 + year, month - 1, day));
  const valid = year <= 99 && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? date.toISOString().slice(0, 10) : null;
}

export function decodeModernCard(blocks: CardBlocks): CardDecodeResult {
  const block0 = blocks.get(0);
  const invalid = validateBlock(block0, 0);
  if (invalid || block0 === undefined) {
    return invalid ?? { ok: false, code: 'MISSING_BLOCK', message: 'Block 0 is missing' };
  }
  const cardNumber = modernCardNumber(block0);
  const cardType = modernCardTypeFromBlock0(block0);
  const layout = cardType === null ? undefined : MODERN_LAYOUTS[cardType];
  if (cardType === null || layout === undefined) {
    return {
      ok: false,
      code: 'UNSUPPORTED_CARD',
      message: `Card ${cardNumber} (${cardType ?? 'unknown type'}) cannot be decoded`,
    };
  }
  const batteryBlock = cardType === 'SIAC' ? blocks.get(SIAC_BATTERY_BLOCK) : undefined;
  if (batteryBlock !== undefined) {
    const blockError = validateBlock(batteryBlock, SIAC_BATTERY_BLOCK);
    if (blockError) return blockError;
  }
  const punchCount = modernPunchCount(block0);
  const wanted = Math.min(punchCount, layout.maxPunches);
  const punches: SiPunchRecord[] = [];
  for (let i = 0; i < wanted; i += 1) {
    const absolute = layout.punchStart + 4 * i;
    const blockNumber = Math.floor(absolute / BLOCK_SIZE);
    const block = blocks.get(blockNumber);
    if (block === undefined) break;
    const blockError = validateBlock(block, blockNumber);
    if (blockError) return blockError;
    punches.push(decodeTimeRecord4(block, absolute % BLOCK_SIZE));
  }
  return {
    ok: true,
    card: {
      cardNumber,
      cardType,
      startRaw: optionalRecord4(block0, ModernOffsets.START),
      finishRaw: optionalRecord4(block0, ModernOffsets.FINISH),
      checkRaw: optionalRecord4(block0, ModernOffsets.CHECK),
      clearRaw: null,
      punches,
      punchCount,
      truncated: punches.length < punchCount,
      battery: batteryBlock === undefined ? null : decodeSiacBattery(batteryBlock),
    },
  };
}

/** Decodes card memory of the given detection family. */
export function decodeCard(family: SiCardFamily, blocks: CardBlocks): CardDecodeResult {
  if (family === 'SI5') {
    const block0 = blocks.get(0);
    const invalid = validateBlock(block0, 0);
    if (invalid || block0 === undefined) {
      return invalid ?? { ok: false, code: 'MISSING_BLOCK', message: 'Block 0 is missing' };
    }
    return decodeSi5(block0);
  }
  if (family === 'SI6') return decodeSi6(blocks);
  return decodeModernCard(blocks);
}

// ---------------------------------------------------------------------------
// Timing adapter (types are local; reconciled with the timing module at merge)

export interface ResolvedTime {
  timeMs: number | null;
  ambiguous: boolean;
}

export interface SiTimingTime extends ResolvedTime {
  /** Raw card record the time was resolved from. */
  raw: SiTimeRecord;
}

export interface SiTimingPunch {
  controlCode: number;
  timeMs: number | null;
  ambiguous: boolean;
}

export interface SiTimingReadout {
  transponderId: string;
  cardType: SiCardType;
  deviceId: string;
  readAtMs: number;
  start: SiTimingTime | null;
  finish: SiTimingTime | null;
  check: SiTimingTime | null;
  punches: SiTimingPunch[];
  truncated: boolean;
}

export interface TimingReadoutOptions {
  deviceId: string;
  readAtMs: number;
  /** Converts a raw 12-hour time to an absolute time; supplied by the timing engine. */
  resolve: (secondsOfHalfDay: number, pm: boolean | null) => ResolvedTime;
}

/** Transponder identifier used across OFeed for a SPORTident card. */
export function siTransponderId(cardNumber: number): string {
  return `si:${cardNumber}`;
}

export function toTimingReadout(
  decoded: DecodedCard,
  options: TimingReadoutOptions
): SiTimingReadout {
  const resolveRecord = (record: SiTimeRecord): ResolvedTime =>
    record.secondsOfHalfDay === null
      ? { timeMs: null, ambiguous: false }
      : options.resolve(record.secondsOfHalfDay, record.pm);
  const resolveOptional = (record: SiTimeRecord | null): SiTimingTime | null =>
    record === null ? null : { ...resolveRecord(record), raw: record };
  return {
    transponderId: siTransponderId(decoded.cardNumber),
    cardType: decoded.cardType,
    deviceId: options.deviceId,
    readAtMs: options.readAtMs,
    start: resolveOptional(decoded.startRaw),
    finish: resolveOptional(decoded.finishRaw),
    check: resolveOptional(decoded.checkRaw),
    punches: decoded.punches.map(punch => ({
      controlCode: punch.code,
      ...resolveRecord(punch),
    })),
    truncated: decoded.truncated,
  };
}
