/**
 * Pure SPORTident readout state machine (BSM station in extended protocol,
 * handshake mode, direct/master).
 *
 * The session consumes parsed messages and clock ticks and returns the bytes
 * to send plus domain events. It owns no timers and no I/O. It never sends a
 * card clear/erase or any command that changes the station configuration: the
 * only outbound commands are listed in `ALLOWED_OUTBOUND_COMMANDS`.
 *
 * A SIAC is asked to measure its battery once its punches are read. Nothing
 * about the battery can fail or repeat a readout.
 */
import {
  BLOCK_SIZE,
  PUNCHES_PER_BLOCK,
  SIAC_BATTERY_BLOCK,
  SI6_PUNCH_BLOCKS,
  decodeCard,
  decodeCardNumberSi5,
  modernCardTypeFromBlock0,
  modernPunchCount,
  si6CardTypeFromBlock0,
  si6MaxPunches,
  type DecodedCard,
  type SiCardFamily,
  type SiCardType,
} from './cards.js';
import { ACK, DIRECT_MODE, SiCommand, WAKEUP, encodeFrame, type SiFrame } from './frame.js';
import { redactBlocks, type RedactedBlock } from './redaction.js';
import type { SiMessage, StreamErrorCode } from './stream-parser.js';

/** Raw ACK byte sent after a successful readout; the station beeps. */
export const ACK_BYTE: Uint8Array = Uint8Array.of(ACK);

/** Every command code the session or handshake helpers may send. */
export const ALLOWED_OUTBOUND_COMMANDS: ReadonlySet<number> = new Set<number>([
  SiCommand.SET_MASTER_SLAVE,
  SiCommand.GET_SYSTEM_VALUE,
  SiCommand.BEEP,
  SiCommand.READ_SI5,
  SiCommand.READ_SI6,
  SiCommand.READ_SI8,
  SiCommand.MEASURE_BATTERY,
]);

/** System memory addresses read by the handshake. */
export const SystemAddress = {
  MODE: 0x71,
  PROTOCOL: 0x74,
} as const;

export const STATION_MODE_READOUT = 0x05;

// ---------------------------------------------------------------------------
// Handshake helpers

/** WAKEUP + `SET_MASTER_SLAVE(0x4D)`: selects direct mode. */
export function buildSetMasterCommand(): Uint8Array {
  const frame = encodeFrame(SiCommand.SET_MASTER_SLAVE, Uint8Array.of(DIRECT_MODE));
  const out = new Uint8Array(frame.length + 1);
  out[0] = WAKEUP;
  out.set(frame, 1);
  return out;
}

export function buildGetSystemValue(address: number, count: number): Uint8Array {
  if (!isByte(address) || !Number.isInteger(count) || count < 1 || count > 0x80) {
    throw new RangeError(`Invalid system value request: address ${address}, count ${count}`);
  }
  return encodeFrame(SiCommand.GET_SYSTEM_VALUE, Uint8Array.of(address, count));
}

export function buildBeep(count: number): Uint8Array {
  if (!Number.isInteger(count) || count < 1 || count > 0xff) {
    throw new RangeError(`Beep count must be 1..255, got ${count}`);
  }
  return encodeFrame(SiCommand.BEEP, Uint8Array.of(count));
}

/** Request data of `MEASURE_BATTERY`, the only value OFeed ever sends with it. */
const MEASURE_BATTERY_DATA: readonly number[] = [0x7e, 0x05, 0x05, 0x05, 0x05];

export function buildMeasureBattery(): Uint8Array {
  return encodeFrame(SiCommand.MEASURE_BATTERY, Uint8Array.from(MEASURE_BATTERY_DATA));
}

export interface SystemValueReply {
  stationCode: number;
  address: number;
  values: Uint8Array;
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string };

export function parseSystemValueReply(frame: SiFrame): ParseResult<SystemValueReply> {
  if (frame.cmd !== SiCommand.GET_SYSTEM_VALUE) {
    return { ok: false, message: `Expected reply 0x83, got 0x${frame.cmd.toString(16)}` };
  }
  if (frame.data.length < 4) {
    return { ok: false, message: `System value reply has ${frame.data.length} data bytes` };
  }
  return {
    ok: true,
    value: {
      stationCode: readU16(frame.data, 0),
      address: frame.data[2] ?? 0,
      values: frame.data.slice(3),
    },
  };
}

export type ConfigWarning =
  | 'EXTENDED_PROTOCOL_DISABLED'
  | 'AUTOSEND_ENABLED_UNSUPPORTED'
  | 'HANDSHAKE_DISABLED'
  | 'NOT_READOUT_MODE';

export interface ProtocolConfig {
  stationCode: number;
  extendedProtocol: boolean;
  autoSend: boolean;
  handshake: boolean;
  passwordAccess: boolean;
  readAfterPunch: boolean;
  warnings: ConfigWarning[];
}

/** Parses the reply to `buildGetSystemValue(0x74, 1)` (protocol bits). */
export function parseProtocolConfig(frame: SiFrame): ParseResult<ProtocolConfig> {
  const reply = parseSystemValueReply(frame);
  // `in` narrowing also works for consumers compiled without strictNullChecks.
  if ('message' in reply) return { ok: false, message: reply.message };
  const { address, values, stationCode } = reply.value;
  const bits = values[SystemAddress.PROTOCOL - address];
  if (address > SystemAddress.PROTOCOL || bits === undefined) {
    return { ok: false, message: 'Reply does not contain the protocol byte (0x74)' };
  }
  const config: ProtocolConfig = {
    stationCode,
    extendedProtocol: (bits & 0x01) !== 0,
    autoSend: (bits & 0x02) !== 0,
    handshake: (bits & 0x04) !== 0,
    passwordAccess: (bits & 0x10) !== 0,
    readAfterPunch: (bits & 0x80) !== 0,
    warnings: [],
  };
  if (!config.extendedProtocol) config.warnings.push('EXTENDED_PROTOCOL_DISABLED');
  if (config.autoSend) config.warnings.push('AUTOSEND_ENABLED_UNSUPPORTED');
  if (!config.handshake) config.warnings.push('HANDSHAKE_DISABLED');
  return { ok: true, value: config };
}

/** Parses the reply to `buildGetSystemValue(0x71, 1)` (station mode). */
export function parseStationMode(
  frame: SiFrame
): ParseResult<{ stationCode: number; mode: number; warnings: ConfigWarning[] }> {
  const reply = parseSystemValueReply(frame);
  // `in` narrowing also works for consumers compiled without strictNullChecks.
  if ('message' in reply) return { ok: false, message: reply.message };
  const { address, values, stationCode } = reply.value;
  const mode = values[SystemAddress.MODE - address];
  if (address > SystemAddress.MODE || mode === undefined) {
    return { ok: false, message: 'Reply does not contain the mode byte (0x71)' };
  }
  const warnings: ConfigWarning[] = mode === STATION_MODE_READOUT ? [] : ['NOT_READOUT_MODE'];
  return { ok: true, value: { stationCode, mode, warnings } };
}

// ---------------------------------------------------------------------------
// Session state

export interface SessionConfig {
  /** Time to wait for one block reply before retrying. */
  blockTimeoutMs: number;
  /** Retries per block request after a timeout, NAK or corrupted reply. */
  maxRetries: number;
  /** Measure the battery of a SIAC after its punches are read. */
  readBattery: boolean;
  /** Time to wait for each of the two battery replies; not repeated. */
  batteryTimeoutMs: number;
}

export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  blockTimeoutMs: 2000,
  maxRetries: 2,
  readBattery: true,
  batteryTimeoutMs: 1000,
};

interface BlockRequest {
  cmd: number;
  blockNumber: number;
  sentAtMs: number;
  attempts: number;
  /** The punches are complete; only the battery of the SIAC is missing. */
  battery?: true;
}

export interface IdleState {
  phase: 'IDLE';
  config: SessionConfig;
  clockMs: number;
}

export interface ReadingState {
  phase: 'READING';
  config: SessionConfig;
  clockMs: number;
  family: SiCardFamily;
  stationCode: number;
  cardNumberHint: number;
  /** Known once block 0 has been read. */
  cardType: SiCardType | null;
  blocks: ReadonlyMap<number, Uint8Array>;
  pendingBlocks: readonly number[];
  current: BlockRequest;
}

export type ReadoutSessionState = IdleState | ReadingState;

export type ReadoutFailureCode =
  | 'CARD_REMOVED'
  | 'TIMEOUT'
  | 'NAK'
  | 'CORRUPTED_REPLY'
  | 'INTERRUPTED'
  | 'UNSUPPORTED_CARD'
  | 'MISSING_BLOCK'
  | 'INVALID_BLOCK';

export type ProtocolErrorCode =
  StreamErrorCode | 'UNEXPECTED_FRAME' | 'INVALID_LENGTH' | 'AUTOSEND_NOT_SUPPORTED';

export type ReadoutEvent =
  | { type: 'CARD_DETECTED'; family: SiCardFamily; stationCode: number; cardNumberHint: number }
  | { type: 'READOUT_COMPLETE'; decoded: DecodedCard; rawBlocks: RedactedBlock[] }
  | {
      type: 'READOUT_FAILED';
      code: ReadoutFailureCode;
      message: string;
      cardNumberHint: number;
      partialBlocks: RedactedBlock[];
    }
  | { type: 'CARD_REMOVED'; stationCode: number; cardNumberHint: number }
  | { type: 'PROTOCOL_ERROR'; code: ProtocolErrorCode; message: string };

export interface SessionStep {
  state: ReadoutSessionState;
  commandsToSend: Uint8Array[];
  events: ReadoutEvent[];
  /** The transport should call `SiStreamParser.flush()` before sending commands. */
  flushInput: boolean;
}

export function createReadoutSession(
  config: Partial<SessionConfig> = {},
  nowMs = 0
): ReadoutSessionState {
  return { phase: 'IDLE', config: { ...DEFAULT_SESSION_CONFIG, ...config }, clockMs: nowMs };
}

// ---------------------------------------------------------------------------
// Transitions

const DETECTION_LENGTH = 6;
const SI5_REPLY_LENGTH = 2 + BLOCK_SIZE;
const BLOCK_REPLY_LENGTH = 3 + BLOCK_SIZE;
const PUNCH_RECORD_LENGTH = 0x0d;

const DETECTION_FAMILY: Readonly<Record<number, SiCardFamily>> = {
  [SiCommand.SI5_DETECTED]: 'SI5',
  [SiCommand.SI6_DETECTED]: 'SI6',
  [SiCommand.SI8_DETECTED]: 'SI8',
};

const READ_COMMAND: Readonly<Record<SiCardFamily, number>> = {
  SI5: SiCommand.READ_SI5,
  SI6: SiCommand.READ_SI6,
  SI8: SiCommand.READ_SI8,
};

/** Advances the session with a message from `SiStreamParser`. */
export function onMessage(
  state: ReadoutSessionState,
  message: SiMessage,
  nowMs: number = state.clockMs
): SessionStep {
  const clocked: ReadoutSessionState = { ...state, clockMs: Math.max(state.clockMs, nowMs) };
  switch (message.type) {
    case 'ack':
      return step(clocked);
    case 'nak':
      if (clocked.phase === 'READING' && clocked.current.battery) return finishReadout(clocked);
      return clocked.phase === 'READING'
        ? retryOrFail(clocked, 'NAK', 'Station rejected the block request (NAK)', false)
        : step(clocked);
    case 'error':
      return onStreamError(clocked, message.code, message.bytesDiscarded);
    case 'frame':
      return onFrame(clocked, { cmd: message.cmd, data: message.data });
  }
}

/** Advances the clock; retries or fails a block request whose reply is overdue. */
export function onTick(state: ReadoutSessionState, nowMs: number): SessionStep {
  const clocked: ReadoutSessionState = { ...state, clockMs: Math.max(state.clockMs, nowMs) };
  if (clocked.phase !== 'READING') return step(clocked);
  if (clocked.current.battery) {
    return clocked.clockMs - clocked.current.sentAtMs < clocked.config.batteryTimeoutMs
      ? step(clocked)
      : { ...finishReadout(clocked), flushInput: true };
  }
  if (clocked.clockMs - clocked.current.sentAtMs < clocked.config.blockTimeoutMs) {
    return step(clocked);
  }
  return retryOrFail(
    clocked,
    'TIMEOUT',
    `No reply to block ${clocked.current.blockNumber} within ${clocked.config.blockTimeoutMs} ms`,
    true
  );
}

function onStreamError(
  state: ReadoutSessionState,
  code: StreamErrorCode,
  bytesDiscarded: number
): SessionStep {
  const protocolError: ReadoutEvent = {
    type: 'PROTOCOL_ERROR',
    code,
    message:
      code === 'UNSUPPORTED_PROTOCOL'
        ? 'The station uses the basic protocol. Switch it to extended protocol mode.'
        : `Serial stream error ${code} (${bytesDiscarded} bytes discarded)`,
  };
  if (state.phase === 'READING' && (code === 'CRC_MISMATCH' || code === 'MISSING_ETX')) {
    const retried = state.current.battery
      ? finishReadout(state)
      : retryOrFail(state, 'CORRUPTED_REPLY', `Corrupted reply (${code})`, false);
    return { ...retried, events: [protocolError, ...retried.events] };
  }
  return step(state, [], [protocolError]);
}

function onFrame(state: ReadoutSessionState, frame: SiFrame): SessionStep {
  const family = DETECTION_FAMILY[frame.cmd];
  if (family !== undefined) {
    return onDetection(state, family, frame);
  }
  if (frame.cmd === SiCommand.CARD_REMOVED) {
    return onRemoval(state, frame);
  }
  if (frame.cmd === SiCommand.TRANSMIT_PUNCH) {
    return step(
      state,
      [],
      [
        protocolErrorEvent(
          'AUTOSEND_NOT_SUPPORTED',
          frame.data.length === PUNCH_RECORD_LENGTH
            ? 'Station is in autosend mode; disable autosend and use handshake readout'
            : `Autosend punch record has invalid length ${frame.data.length}`
        ),
      ]
    );
  }
  if (state.phase === 'READING' && frame.cmd === state.current.cmd) {
    return state.current.battery ? onBatteryReply(state, frame) : onBlockReply(state, frame);
  }
  return step(
    state,
    [],
    [protocolErrorEvent('UNEXPECTED_FRAME', `Unexpected frame 0x${frame.cmd.toString(16)}`)]
  );
}

function onDetection(
  state: ReadoutSessionState,
  family: SiCardFamily,
  frame: SiFrame
): SessionStep {
  if (frame.data.length !== DETECTION_LENGTH) {
    return step(
      state,
      [],
      [protocolErrorEvent('INVALID_LENGTH', `Detection frame has ${frame.data.length} data bytes`)]
    );
  }
  const prefix: ReadoutEvent[] = [];
  if (state.phase === 'READING' && state.current.battery) {
    prefix.push(...finishReadout(state).events);
  } else if (state.phase === 'READING') {
    prefix.push(failureEvent(state, 'INTERRUPTED', 'Another card was detected during readout'));
  }
  const stationCode = readU16(frame.data, 0);
  const cardNumberHint = detectionCardNumber(family, frame.data);
  const request: BlockRequest = {
    cmd: READ_COMMAND[family],
    blockNumber: 0,
    sentAtMs: state.clockMs,
    attempts: 1,
  };
  const next: ReadingState = {
    phase: 'READING',
    config: state.config,
    clockMs: state.clockMs,
    family,
    stationCode,
    cardNumberHint,
    cardType: family === 'SI5' ? 'SI5' : null,
    blocks: new Map(),
    pendingBlocks: [],
    current: request,
  };
  return step(
    next,
    [encodeBlockRequest(request)],
    [...prefix, { type: 'CARD_DETECTED', family, stationCode, cardNumberHint }]
  );
}

function onRemoval(state: ReadoutSessionState, frame: SiFrame): SessionStep {
  if (frame.data.length !== DETECTION_LENGTH) {
    return step(
      state,
      [],
      [protocolErrorEvent('INVALID_LENGTH', `Removal frame has ${frame.data.length} data bytes`)]
    );
  }
  const stationCode = readU16(frame.data, 0);
  const cardNumberHint = state.phase === 'READING' ? state.cardNumberHint : readU24(frame.data, 3);
  const removed: ReadoutEvent = { type: 'CARD_REMOVED', stationCode, cardNumberHint };
  if (state.phase === 'READING' && state.current.battery) {
    // Pulled out during the battery measurement: the readout itself is complete.
    const finished = finishReadout(state);
    return { ...finished, events: [...finished.events, removed] };
  }
  if (state.phase === 'READING') {
    return step(
      toIdle(state),
      [],
      [failureEvent(state, 'CARD_REMOVED', 'Card was removed before the readout finished'), removed]
    );
  }
  return step(state, [], [removed]);
}

function onBlockReply(state: ReadingState, frame: SiFrame): SessionStep {
  const isSi5 = state.family === 'SI5';
  const expectedLength = isSi5 ? SI5_REPLY_LENGTH : BLOCK_REPLY_LENGTH;
  if (frame.data.length !== expectedLength) {
    const retried = retryOrFail(
      state,
      'CORRUPTED_REPLY',
      `Block reply has ${frame.data.length} data bytes, expected ${expectedLength}`,
      false
    );
    return {
      ...retried,
      events: [
        protocolErrorEvent('INVALID_LENGTH', `Block reply length ${frame.data.length}`),
        ...retried.events,
      ],
    };
  }
  const blockNumber = isSi5 ? 0 : (frame.data[2] ?? 0);
  if (blockNumber !== state.current.blockNumber) {
    // Late duplicate of an earlier block (e.g. after a retry): ignore it.
    return step(state);
  }
  const block = frame.data.slice(isSi5 ? 2 : 3);
  const blocks = new Map(state.blocks);
  blocks.set(blockNumber, block);
  let { cardType, pendingBlocks } = state;
  if (blockNumber === 0 && state.family !== 'SI5') {
    const plan = planAfterBlock0(state.family, block);
    if ('message' in plan) {
      const failed: ReadingState = { ...state, blocks, cardType: plan.cardType };
      return step(toIdle(failed), [], [failureEvent(failed, 'UNSUPPORTED_CARD', plan.message)]);
    }
    cardType = plan.cardType;
    pendingBlocks = plan.blocks;
  }
  const [nextBlock, ...rest] = pendingBlocks;
  if (nextBlock !== undefined) {
    const request: BlockRequest = {
      cmd: state.current.cmd,
      blockNumber: nextBlock,
      sentAtMs: state.clockMs,
      attempts: 1,
    };
    const next: ReadingState = {
      ...state,
      blocks,
      cardType,
      pendingBlocks: rest,
      current: request,
    };
    return step(next, [encodeBlockRequest(request)]);
  }
  const read: ReadingState = { ...state, blocks, cardType, pendingBlocks: [] };
  if (cardType === 'SIAC' && state.config.readBattery) {
    const request: BlockRequest = {
      cmd: SiCommand.MEASURE_BATTERY,
      blockNumber: SIAC_BATTERY_BLOCK,
      sentAtMs: state.clockMs,
      attempts: 1,
      battery: true,
    };
    return step({ ...read, current: request }, [encodeBlockRequest(request)]);
  }
  return finishReadout(read);
}

/** The measurement was started (`EA`), or its result was read (block 3). */
function onBatteryReply(state: ReadingState, frame: SiFrame): SessionStep {
  if (frame.cmd === SiCommand.MEASURE_BATTERY) {
    const request: BlockRequest = {
      ...state.current,
      cmd: SiCommand.READ_SI8,
      sentAtMs: state.clockMs,
    };
    return step({ ...state, current: request }, [encodeBlockRequest(request)]);
  }
  if (frame.data.length !== BLOCK_REPLY_LENGTH) return finishReadout(state);
  // Late duplicate of a punch block: keep waiting for the battery block.
  if (frame.data[2] !== SIAC_BATTERY_BLOCK) return step(state);
  const blocks = new Map(state.blocks).set(SIAC_BATTERY_BLOCK, frame.data.slice(3));
  return finishReadout({ ...state, blocks });
}

function finishReadout(state: ReadingState): SessionStep {
  const { blocks } = state;
  const decoded = decodeCard(state.family, blocks);
  if ('code' in decoded) {
    return step(toIdle(state), [], [failureEvent(state, decoded.code, decoded.message)]);
  }
  return step(
    toIdle(state),
    [ACK_BYTE.slice()],
    [
      {
        type: 'READOUT_COMPLETE',
        decoded: decoded.card,
        rawBlocks: redactBlocks(blocks, decoded.card.cardType),
      },
    ]
  );
}

type BlockPlan =
  | { ok: true; cardType: SiCardType; blocks: number[] }
  | { ok: false; cardType: SiCardType | null; message: string };

/** Which further blocks to request once block 0 is known. Never requests block 8. */
export function planAfterBlock0(family: SiCardFamily, block0: Uint8Array): BlockPlan {
  if (family === 'SI5') return { ok: true, cardType: 'SI5', blocks: [] };
  if (family === 'SI6') {
    const cardType = si6CardTypeFromBlock0(block0);
    const count = Math.min(block0[0x12] ?? 0, si6MaxPunches(cardType));
    const needed = Math.max(1, Math.ceil(count / PUNCHES_PER_BLOCK));
    return { ok: true, cardType, blocks: SI6_PUNCH_BLOCKS.slice(0, needed) };
  }
  const cardType = modernCardTypeFromBlock0(block0);
  const count = modernPunchCount(block0);
  switch (cardType) {
    case 'SI8':
    case 'PCARD':
      return { ok: true, cardType, blocks: [1] };
    case 'SI9':
      return { ok: true, cardType, blocks: count > 18 ? [1] : [] };
    case 'SI10':
    case 'SI11':
    case 'SIAC': {
      const needed = Math.min(4, Math.ceil(Math.min(count, 128) / PUNCHES_PER_BLOCK));
      return { ok: true, cardType, blocks: Array.from({ length: needed }, (_, i) => 4 + i) };
    }
    default:
      return {
        ok: false,
        cardType,
        message: `Card type ${cardType ?? 'unknown'} is not supported for readout`,
      };
  }
}

function retryOrFail(
  state: ReadingState,
  code: ReadoutFailureCode,
  message: string,
  flushInput: boolean
): SessionStep {
  if (state.current.attempts > state.config.maxRetries) {
    return { ...step(toIdle(state), [], [failureEvent(state, code, message)]), flushInput };
  }
  const request: BlockRequest = {
    ...state.current,
    sentAtMs: state.clockMs,
    attempts: state.current.attempts + 1,
  };
  return {
    ...step({ ...state, current: request }, [encodeBlockRequest(request)]),
    flushInput,
  };
}

// ---------------------------------------------------------------------------
// Helpers

function encodeBlockRequest(request: BlockRequest): Uint8Array {
  if (request.cmd === SiCommand.MEASURE_BATTERY) return buildMeasureBattery();
  return request.cmd === SiCommand.READ_SI5
    ? encodeFrame(request.cmd)
    : encodeFrame(request.cmd, Uint8Array.of(request.blockNumber));
}

function detectionCardNumber(family: SiCardFamily, data: Uint8Array): number {
  if (family === 'SI5') {
    return decodeCardNumberSi5(data[3] ?? 0, data[4] ?? 0, data[5] ?? 0);
  }
  // CN3 is deliberately ignored: it is not a reliable card-type indicator.
  return readU24(data, 3);
}

function failureEvent(
  state: ReadingState,
  code: ReadoutFailureCode,
  message: string
): ReadoutEvent {
  return {
    type: 'READOUT_FAILED',
    code,
    message,
    cardNumberHint: state.cardNumberHint,
    partialBlocks: redactBlocks(state.blocks, state.cardType),
  };
}

function protocolErrorEvent(code: ProtocolErrorCode, message: string): ReadoutEvent {
  return { type: 'PROTOCOL_ERROR', code, message };
}

function toIdle(state: ReadoutSessionState): IdleState {
  return { phase: 'IDLE', config: state.config, clockMs: state.clockMs };
}

function step(
  state: ReadoutSessionState,
  commandsToSend: Uint8Array[] = [],
  events: ReadoutEvent[] = []
): SessionStep {
  return { state, commandsToSend, events, flushInput: false };
}

function readU16(data: Uint8Array, offset: number): number {
  return ((data[offset] ?? 0) << 8) | (data[offset + 1] ?? 0);
}

function readU24(data: Uint8Array, offset: number): number {
  return ((data[offset] ?? 0) << 16) | ((data[offset + 1] ?? 0) << 8) | (data[offset + 2] ?? 0);
}

function isByte(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 0xff;
}
