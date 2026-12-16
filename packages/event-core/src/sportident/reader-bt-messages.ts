/**
 * Message codec of SPORTident Reader BT (Bluetooth Low Energy).
 *
 * Written from the public specification
 * https://docs.sportident.com/developers/reader-bt. Messages are
 * little-endian: `u16 id | u16 payload length | payload`. They carry no CRC;
 * the Bluetooth link layer protects every packet with its own.
 *
 * GDPR: a complete readout (SIAC only) also carries the card holder's data.
 * It is never decoded, returned or logged here.
 */
import {
  cardTypeFromNumber,
  isSupportedCardType,
  shortIsoDate,
  type DecodedCard,
  type SiCardType,
  type SiPunchRecord,
  type SiTimeRecord,
  type SiacBattery,
} from './cards.js';

const uuid = (short: string): string => `${short}-6aec-4628-a146-f3e95bc49e62`;

export const READER_BT_UUID = {
  /** Advertised; used to find the reader. */
  SETTINGS_SERVICE: uuid('bd510001'),
  READ_SETTINGS: uuid('bd510002'),
  CARD_SERVICE: uuid('bd510011'),
  CARD_STATE: uuid('bd510012'),
  CARD_DATA: uuid('bd510013'),
} as const;

export const ReaderBtMessageId = {
  READ_SETTINGS: 0x010c,
  CARD_STATE: 0x1101,
  READOUT_MINIMAL: 0x1102,
  READOUT_COMPLETE: 0x1103,
  FEEDBACK: 0x1110,
  SEGMENT: 0xa101,
} as const;

/**
 * Segment ids: readers send `01 A1`; the example in the specification shows
 * the bytes the other way round. No other message uses either value.
 */
const SEGMENT_IDS: ReadonlySet<number> = new Set([ReaderBtMessageId.SEGMENT, 0x01a1]);

/** Messages the host may write: reads and the beep, nothing that changes the reader. */
export const READER_BT_ALLOWED_OUTBOUND: ReadonlySet<number> = new Set<number>([
  ReaderBtMessageId.READ_SETTINGS,
  ReaderBtMessageId.READOUT_MINIMAL,
  ReaderBtMessageId.READOUT_COMPLETE,
  ReaderBtMessageId.FEEDBACK,
]);

export const ReaderBtMode = { READOUT: 0x05, PRINTOUT: 0x0b, STANDALONE: 0x0c } as const;
export const ReaderBtFeedback = { OK: 1, ERROR: 2 } as const;

const HEADER_LENGTH = 4;
const PUNCH_LENGTH = 8;
const READOUT_HEADER_LENGTH = 7;
const SIAC_PRODUCTION_LENGTH = 13;
/** Upper bound of one reassembled message; a full card needs about 1.2 kB. */
export const READER_BT_MAX_MESSAGE = 8192;
const WEEK_MS = 7 * 24 * 3600 * 1000;

export class ReaderBtProtocolError extends Error {
  override readonly name = 'ReaderBtProtocolError';
}

export interface ReaderBtMessage {
  id: number;
  payload: Uint8Array;
}

function view(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function encodeReaderBtMessage(
  id: number,
  payload: Uint8Array = new Uint8Array(0)
): Uint8Array {
  const out = new Uint8Array(HEADER_LENGTH + payload.length);
  view(out).setUint16(0, id, true);
  view(out).setUint16(2, payload.length, true);
  out.set(payload, HEADER_LENGTH);
  return out;
}

export function decodeReaderBtMessage(bytes: Uint8Array): ReaderBtMessage {
  if (bytes.length < HEADER_LENGTH) {
    throw new ReaderBtProtocolError(`Message has ${bytes.length} bytes`);
  }
  const length = view(bytes).getUint16(2, true);
  if (bytes.length !== HEADER_LENGTH + length) {
    throw new ReaderBtProtocolError(
      `Message announces ${length} payload bytes, got ${bytes.length - HEADER_LENGTH}`
    );
  }
  return { id: view(bytes).getUint16(0, true), payload: bytes.slice(HEADER_LENGTH) };
}

/** Joins the segments of one notifying characteristic. */
export class ReaderBtReassembler {
  private buffer: Uint8Array | null = null;
  private filled = 0;

  reset(): void {
    this.buffer = null;
    this.filled = 0;
  }

  /** Returns the message once complete, null while segments are missing. */
  push(notification: Uint8Array): ReaderBtMessage | null {
    const message = decodeReaderBtMessage(notification);
    if (!SEGMENT_IDS.has(message.id)) return message;
    try {
      return this.append(message.payload);
    } catch (error) {
      this.reset();
      throw error;
    }
  }

  private append(payload: Uint8Array): ReaderBtMessage | null {
    const flag = payload[0];
    if (flag === 0x01) {
      if (payload.length < 5) throw new ReaderBtProtocolError('First segment is too short');
      const total = view(payload).getUint32(1, true);
      if (total < HEADER_LENGTH || total > READER_BT_MAX_MESSAGE) {
        throw new ReaderBtProtocolError(`Segmented message of ${total} bytes is not accepted`);
      }
      this.buffer = new Uint8Array(total);
      this.filled = 0;
      this.copy(this.buffer, payload.subarray(5));
      return null;
    }
    if (flag !== 0x00 && flag !== 0x02) {
      throw new ReaderBtProtocolError(`Unknown segment flag ${flag ?? 'none'}`);
    }
    const { buffer } = this;
    if (buffer === null) throw new ReaderBtProtocolError('Segment without a first segment');
    this.copy(buffer, payload.subarray(1));
    if (flag === 0x00) return null;
    if (this.filled !== buffer.length) {
      throw new ReaderBtProtocolError(`Got ${this.filled} of ${buffer.length} bytes`);
    }
    this.reset();
    return decodeReaderBtMessage(buffer);
  }

  private copy(buffer: Uint8Array, segment: Uint8Array): void {
    if (this.filled + segment.length > buffer.length) {
      throw new ReaderBtProtocolError('Segments exceed the announced message length');
    }
    buffer.set(segment, this.filled);
    this.filled += segment.length;
  }
}

export interface ReaderBtCardState {
  cardNumber: number;
  inserted: boolean;
  stationCode: number;
}

export function decodeReaderBtCardState(payload: Uint8Array): ReaderBtCardState {
  if (payload.length < 7) {
    throw new ReaderBtProtocolError(`Card state has ${payload.length} bytes`);
  }
  return {
    cardNumber: view(payload).getUint32(0, true),
    inserted: payload[4] === 1,
    stationCode: view(payload).getUint16(5, true),
  };
}

export function decodeReaderBtSettings(payload: Uint8Array): { stationCode: number; mode: number } {
  if (payload.length < 3) throw new ReaderBtProtocolError(`Settings have ${payload.length} bytes`);
  return { stationCode: view(payload).getUint16(0, true), mode: payload[2] ?? 0 };
}

const PunchType = {
  UNDEFINED: 0,
  CLEAR: 1,
  CHECK: 2,
  START: 3,
  START_RESERVE: 4,
  FINISH: 5,
  FINISH_RESERVE: 6,
  CONTROL: 7,
} as const;

const CARD_TYPE_OF_FAMILY: Readonly<Record<number, SiCardType>> = {
  1: 'SI9',
  2: 'SI8',
  4: 'PCARD',
};

/** Family 15 is shared by SI-Card10/11 and SIAC; the number tells them apart. */
function readerBtCardType(family: number, cardNumber: number): SiCardType {
  const byFamily = CARD_TYPE_OF_FAMILY[family];
  if (byFamily !== undefined) return byFamily;
  const byNumber = cardTypeFromNumber(cardNumber);
  if (byNumber !== null && byNumber !== 'SI5' && isSupportedCardType(byNumber)) return byNumber;
  if (family === 15) return 'SI10';
  throw new ReaderBtProtocolError(`Card ${cardNumber} has the unknown family ${family}`);
}

function punchRecord(bytes: DataView, offset: number): { type: number; record: SiPunchRecord } {
  const code = bytes.getUint16(offset + 2, true);
  const timeMs = bytes.getUint32(offset + 4, true);
  const seconds = Math.floor(timeMs / 1000);
  const known = timeMs < WEEK_MS;
  const fraction = timeMs % 1000;
  return {
    type: bytes.getUint8(offset + 1),
    record: {
      code,
      cnRaw: null,
      subsecond256: known && fraction > 0 ? Math.round((fraction * 256) / 1000) : null,
      secondsOfHalfDay: known ? seconds % 43200 : null,
      pm: known ? seconds % 86400 >= 43200 : null,
      dayOfWeek: known ? Math.floor(seconds / 86400) : null,
      weekCounter: null,
      ptdHighBit: null,
    },
  };
}

function productionBattery(bytes: Uint8Array): SiacBattery {
  const voltageMv = view(bytes).getUint16(6, true);
  return {
    voltageMv: voltageMv === 0 ? null : voltageMv,
    // Reader BT reports the voltage only, not the card's low indicator.
    low: null,
    batteryDate: shortIsoDate(bytes[8] ?? 0, bytes[9] ?? 0, bytes[10] ?? 0),
  };
}

export function isSiacNumber(cardNumber: number): boolean {
  return cardNumber >= 8_000_000 && cardNumber < 9_000_000;
}

/** Decodes `0x1102` / `0x1103` into the same model a BSM station gives. */
export function decodeReaderBtReadout(message: ReaderBtMessage): DecodedCard {
  const { id, payload } = message;
  if (id !== ReaderBtMessageId.READOUT_MINIMAL && id !== ReaderBtMessageId.READOUT_COMPLETE) {
    throw new ReaderBtProtocolError(`Message 0x${id.toString(16)} is not a card readout`);
  }
  if (payload.length < READOUT_HEADER_LENGTH) {
    throw new ReaderBtProtocolError(`Readout has ${payload.length} bytes`);
  }
  const bytes = view(payload);
  const cardNumber = bytes.getUint32(0, true);
  const count = bytes.getUint16(5, true);
  const punchesEnd = READOUT_HEADER_LENGTH + count * PUNCH_LENGTH;
  if (payload.length < punchesEnd) {
    throw new ReaderBtProtocolError(`Readout of ${count} records has only ${payload.length} bytes`);
  }
  const cardType = readerBtCardType(payload[4] ?? 0, cardNumber);
  const special = new Map<number, SiTimeRecord>();
  const punches: SiPunchRecord[] = [];
  for (let index = 0; index < count; index += 1) {
    const { type, record } = punchRecord(bytes, READOUT_HEADER_LENGTH + index * PUNCH_LENGTH);
    if (type === PunchType.CONTROL || (type === PunchType.UNDEFINED && record.code > 0)) {
      punches.push(record);
    } else if (type !== PunchType.UNDEFINED) {
      special.set(type, record);
    }
  }
  const productionEnd = punchesEnd + SIAC_PRODUCTION_LENGTH;
  const hasProduction =
    id === ReaderBtMessageId.READOUT_COMPLETE &&
    isSiacNumber(cardNumber) &&
    payload.length >= productionEnd;
  return {
    cardNumber,
    cardType,
    startRaw: special.get(PunchType.START) ?? special.get(PunchType.START_RESERVE) ?? null,
    finishRaw: special.get(PunchType.FINISH) ?? special.get(PunchType.FINISH_RESERVE) ?? null,
    checkRaw: special.get(PunchType.CHECK) ?? null,
    clearRaw: special.get(PunchType.CLEAR) ?? null,
    punches,
    punchCount: punches.length,
    truncated: false,
    battery: hasProduction ? productionBattery(payload.subarray(punchesEnd, productionEnd)) : null,
  };
}
