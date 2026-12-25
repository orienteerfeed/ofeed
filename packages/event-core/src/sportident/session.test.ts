import { afterAll, describe, expect, it } from 'vitest';
import {
  decodeCard,
  shortIsoDate,
  siacVoltageMv,
  type DecodedCard,
  type SiCardType,
} from './cards.js';
import { DuplicateReadoutDetector } from './duplicates.js';
import { SiCommand, decodeFrame, encodeFrame } from './frame.js';
import * as sessionModule from './session.js';
import {
  ACK_BYTE,
  ALLOWED_OUTBOUND_COMMANDS,
  buildBeep,
  buildGetSystemValue,
  buildMeasureBattery,
  buildSetMasterCommand,
  createReadoutSession,
  onMessage,
  onTick,
  parseProtocolConfig,
  parseStationMode,
  type ReadoutEvent,
  type ReadoutSessionState,
} from './session.js';
import {
  SimulatedStation,
  concatBytes,
  encodeCardMemory,
  type SimulatedCard,
  type SimulatedFault,
  type SimulatedPunch,
} from './simulator.js';
import { SiStreamParser, type SiMessage } from './stream-parser.js';

// ---------------------------------------------------------------------------
// Outbound audit: every command produced in this file is recorded and checked
// in afterAll. No clear/erase or configuration-writing command may appear.

const outbound: Uint8Array[] = [];
const stations: SimulatedStation[] = [];

function record(bytes: Uint8Array): Uint8Array {
  outbound.push(bytes);
  return bytes;
}

interface OutboundCommand {
  cmd: number;
  block: number | null;
}

/** Decodes an outbound command (raw ACK, or optional WAKEUP followed by a frame). */
function describeOutbound(bytes: Uint8Array): OutboundCommand | 'ACK' {
  if (bytes.length === 1 && bytes[0] === 0x06) return 'ACK';
  const frameBytes = bytes[0] === 0xff ? bytes.subarray(1) : bytes;
  const decoded = decodeFrame(frameBytes);
  if (!decoded.ok)
    throw new Error(`Outbound bytes are not a valid frame: ${decoded.error.message}`);
  const block = decoded.frame.data[0];
  return { cmd: decoded.frame.cmd, block: block ?? null };
}

afterAll(() => {
  expect(outbound.length).toBeGreaterThan(0);
  for (const bytes of outbound) {
    const command = describeOutbound(bytes);
    if (command === 'ACK') continue;
    expect(ALLOWED_OUTBOUND_COMMANDS.has(command.cmd)).toBe(true);
    expect(command.cmd).not.toBe(SiCommand.SET_SYSTEM_VALUE);
    if (command.cmd === SiCommand.READ_SI8 || command.cmd === SiCommand.READ_SI6) {
      expect(command.block).not.toBe(8);
    }
  }
  for (const station of stations) {
    for (const cmd of station.receivedCommands) {
      expect(ALLOWED_OUTBOUND_COMMANDS.has(cmd)).toBe(true);
    }
  }
});

// ---------------------------------------------------------------------------
// Harness

interface RunResult {
  events: ReadoutEvent[];
  requests: OutboundCommand[];
  acks: number;
  state: ReadoutSessionState;
}

function newStation(): SimulatedStation {
  const station = new SimulatedStation({ stationCode: 7 });
  stations.push(station);
  return station;
}

function runReadout(
  station: SimulatedStation,
  card: SimulatedCard,
  options: { faults?: SimulatedFault[]; state?: ReadoutSessionState } = {}
): RunResult {
  for (const fault of options.faults ?? []) station.injectFault(fault);
  let state = options.state ?? createReadoutSession({ blockTimeoutMs: 1000, maxRetries: 2 });
  const parser = new SiStreamParser();
  const events: ReadoutEvent[] = [];
  const requests: OutboundCommand[] = [];
  let acks = 0;
  let now = state.clockMs;
  let inbound = station.insertCard(card);

  const apply = (step: sessionModule.SessionStep): void => {
    state = step.state;
    events.push(...step.events);
    const extra: SiMessage[] = step.flushInput ? parser.flush() : [];
    for (const command of step.commandsToSend) {
      const described = describeOutbound(record(command));
      if (described === 'ACK') acks += 1;
      else requests.push(described);
      inbound = concatBytes([inbound, station.receive(command)]);
    }
    for (const message of extra) apply(onMessage(state, message, now));
  };

  for (let guard = 0; guard < 200; guard += 1) {
    if (inbound.length > 0) {
      const chunk = inbound;
      inbound = new Uint8Array(0);
      for (const message of parser.push(chunk)) apply(onMessage(state, message, now));
      continue;
    }
    if (state.phase === 'IDLE') break;
    now += 1000;
    apply(onTick(state, now));
  }
  return { events, requests, acks, state };
}

function completed(result: RunResult): Extract<ReadoutEvent, { type: 'READOUT_COMPLETE' }> {
  const event = result.events.find(e => e.type === 'READOUT_COMPLETE');
  if (event?.type !== 'READOUT_COMPLETE') {
    throw new Error(`Readout did not complete: ${JSON.stringify(result.events.map(e => e.type))}`);
  }
  return event;
}

function makePunches(count: number): SimulatedPunch[] {
  return Array.from({ length: count }, (_, i) => ({
    code: 31 + (i % 300),
    secondsOfHalfDay: (30000 + i * 41) % 43200,
    pm: i % 3 === 0,
    dayOfWeek: 6,
    weekCounter: 1,
  }));
}

function cardOf(cardType: SiCardType, cardNumber: number, punchCount: number): SimulatedCard {
  const codeSafe = cardType === 'SI5';
  return {
    cardType,
    cardNumber,
    start: { code: 1, secondsOfHalfDay: 1200, pm: false, dayOfWeek: 6 },
    finish: { code: 2, secondsOfHalfDay: 4800, pm: false, dayOfWeek: 6 },
    check: { code: 3, secondsOfHalfDay: 1100, pm: false, dayOfWeek: 6 },
    punches: makePunches(punchCount).map(p => (codeSafe ? { ...p, code: p.code & 0xff } : p)),
    cardHolderText: 'Jana Novakova;OB Example;jana@example.org;+420123456789;1990-01-01',
  };
}

const blocksRequested = (result: RunResult): (number | null)[] =>
  result.requests
    .filter(request => request.cmd !== SiCommand.MEASURE_BATTERY)
    .map(request => (request.cmd === SiCommand.READ_SI5 ? 0 : request.block));

// ---------------------------------------------------------------------------

describe('handshake helpers', () => {
  it('builds wakeup + set-master, system value and beep commands', () => {
    expect([...record(buildSetMasterCommand())]).toEqual([
      0xff, 0x02, 0xf0, 0x01, 0x4d, 0x6d, 0x0a, 0x03,
    ]);
    expect([...record(buildGetSystemValue(0x74, 1))].slice(0, 5)).toEqual([
      0x02, 0x83, 0x02, 0x74, 0x01,
    ]);
    expect([...record(buildBeep(2))].slice(0, 4)).toEqual([0x02, 0xf9, 0x01, 0x02]);
    expect(() => buildBeep(0)).toThrow(RangeError);
    expect(() => buildGetSystemValue(0x100, 1)).toThrow(RangeError);
    expect([...ACK_BYTE]).toEqual([0x06]);
  });

  it('reads protocol configuration and mode from a station', () => {
    const station = newStation();
    const parser = new SiStreamParser();
    const reply = (bytes: Uint8Array): SiMessage | undefined =>
      parser.push(station.receive(record(bytes)))[0];

    const master = reply(buildSetMasterCommand());
    expect(master).toMatchObject({ type: 'frame', cmd: 0xf0 });

    const protocol = reply(buildGetSystemValue(0x74, 1));
    if (protocol?.type !== 'frame') throw new Error('expected frame');
    expect(parseProtocolConfig(protocol)).toEqual({
      ok: true,
      value: {
        stationCode: 7,
        extendedProtocol: true,
        autoSend: false,
        handshake: true,
        passwordAccess: false,
        readAfterPunch: false,
        warnings: [],
      },
    });

    const mode = reply(buildGetSystemValue(0x71, 1));
    if (mode?.type !== 'frame') throw new Error('expected frame');
    expect(parseStationMode(mode)).toEqual({
      ok: true,
      value: { stationCode: 7, mode: 0x05, warnings: [] },
    });
  });

  it('warns about autosend and missing handshake', () => {
    const station = new SimulatedStation({ protocolBits: 0x03, mode: 0x02 });
    stations.push(station);
    const parser = new SiStreamParser();
    const [protocol] = parser.push(station.receive(record(buildGetSystemValue(0x74, 1))));
    const [mode] = parser.push(station.receive(record(buildGetSystemValue(0x71, 1))));
    if (protocol?.type !== 'frame' || mode?.type !== 'frame') throw new Error('expected frames');
    const config = parseProtocolConfig(protocol);
    expect(config.ok && config.value.warnings).toEqual([
      'AUTOSEND_ENABLED_UNSUPPORTED',
      'HANDSHAKE_DISABLED',
    ]);
    const parsedMode = parseStationMode(mode);
    expect(parsedMode.ok && parsedMode.value.warnings).toEqual(['NOT_READOUT_MODE']);
  });

  it('rejects replies without the requested address', () => {
    const frame = { cmd: 0x83, data: Uint8Array.of(0, 1, 0x75, 0x05) };
    expect(parseProtocolConfig(frame).ok).toBe(false);
    expect(parseProtocolConfig({ cmd: 0xf0, data: new Uint8Array(4) }).ok).toBe(false);
  });

  it('exposes no clear or erase API', () => {
    const names = Object.keys(sessionModule).map(name => name.toLowerCase());
    expect(names.filter(name => /clear|erase|delete|write|setsystem/.test(name))).toEqual([]);
  });
});

describe('readout session per card family', () => {
  it.each<[string, SimulatedCard, (number | null)[]]>([
    ['SI5 with 36 punches', cardOf('SI5', 212345, 36), [0]],
    ['SI6 with 10 punches', cardOf('SI6', 600123, 10), [0, 6]],
    ['SI6 with 64 punches', cardOf('SI6', 600123, 64), [0, 6, 7]],
    ['SI6* with 100 punches', cardOf('SI6_STAR', 16711690, 100), [0, 6, 7, 2, 3]],
    ['SI8 with 30 punches', cardOf('SI8', 2100200, 30), [0, 1]],
    ['SI9 with 10 punches', cardOf('SI9', 1100200, 10), [0]],
    ['SI9 with 50 punches', cardOf('SI9', 1100200, 50), [0, 1]],
    ['pCard with 20 punches', cardOf('PCARD', 4100200, 20), [0, 1]],
    ['SI10 with 128 punches', cardOf('SI10', 7100200, 128), [0, 4, 5, 6, 7]],
    ['SI11 with 33 punches', cardOf('SI11', 9100200, 33), [0, 4, 5]],
    ['SIAC with 128 punches', cardOf('SIAC', 8100200, 128), [0, 4, 5, 6, 7, 3]],
    ['SIAC with no punches', cardOf('SIAC', 8100200, 0), [0, 3]],
  ])('reads %s', (_label, card, expectedBlocks) => {
    const station = newStation();
    const result = runReadout(station, card);
    expect(result.events[0]).toMatchObject({
      type: 'CARD_DETECTED',
      stationCode: 7,
      cardNumberHint: card.cardNumber,
    });
    const { decoded, rawBlocks } = completed(result);
    expect(decoded.cardNumber).toBe(card.cardNumber);
    expect(decoded.cardType).toBe(card.cardType);
    expect(decoded.punchCount).toBe(card.punches.length);
    expect(decoded.truncated).toBe(false);
    expect(decoded.punches.map(p => p.code)).toEqual(card.punches.map(p => p.code));
    expect(decoded.finishRaw?.secondsOfHalfDay).toBe(4800);
    expect(blocksRequested(result)).toEqual(expectedBlocks);
    expect(result.acks).toBe(1);
    expect(station.acksReceived).toBe(1);
    expect(rawBlocks.every(block => block.redacted)).toBe(true);
    expect(result.state.phase).toBe('IDLE');

    const removal = onMessage(result.state, {
      type: 'frame',
      cmd: 0xe7,
      data: station.removeCard().subarray(3, 9),
    });
    expect(removal.events).toEqual([
      { type: 'CARD_REMOVED', stationCode: 7, cardNumberHint: expect.any(Number) },
    ]);
  });
});

describe('SIAC battery', () => {
  const siac = (battery?: SimulatedCard['battery']): SimulatedCard => ({
    ...cardOf('SIAC', 8100200, 10),
    ...(battery ? { battery } : {}),
  });
  const detection = { type: 'frame' as const, cmd: 0xe8, data: Uint8Array.of(0, 7, 15, 1, 2, 3) };

  it('is measured after the punches and read from block 3', () => {
    const result = runReadout(
      newStation(),
      siac({ voltageMv: 2980, low: false, batteryDate: '2024-02-12' })
    );
    expect(completed(result).decoded.battery).toEqual({
      voltageMv: 2980,
      low: false,
      batteryDate: '2024-02-12',
    });
    expect(result.requests.map(request => request.cmd)).toEqual([0xef, 0xef, 0xea, 0xef]);
    expect(result.acks).toBe(1);
  });

  it('reports the low indicator of the card', () => {
    const result = runReadout(newStation(), siac({ voltageMv: 2350, low: true }));
    expect(completed(result).decoded.battery).toMatchObject({ voltageMv: 2350, low: true });
  });

  it('sends exactly the request MeOS and QuickEvent send', () => {
    expect(buildMeasureBattery()).toEqual(
      Uint8Array.of(0x02, 0xea, 0x05, 0x7e, 0x05, 0x05, 0x05, 0x05, 0xb2, 0x31, 0x03)
    );
  });

  it('keeps only battery fields of block 3 as evidence', () => {
    const { rawBlocks } = completed(runReadout(newStation(), siac()));
    const block = rawBlocks.find(item => item.blockNumber === 3);
    const kept = [...(block?.bytes ?? [])].flatMap((value, index) => (value ? [index] : []));
    expect(kept).toEqual([0x3c, 0x3d, 0x3e, 0x47, 0x55]);
  });

  it('completes the readout without a battery when the station refuses (NAK)', () => {
    const station = new SimulatedStation({ stationCode: 7, batterySupported: false });
    const result = runReadout(station, siac());
    expect(completed(result).decoded).toMatchObject({ battery: null, truncated: false });
    expect(result.acks).toBe(1);
  });

  /** State in which the punches are read and the measurement was requested. */
  function measuring(): ReadoutSessionState {
    const block0 = encodeCardMemory(cardOf('SIAC', 8100200, 0)).get(0) ?? new Uint8Array();
    const detected = onMessage(createReadoutSession(), detection, 0);
    const step = onMessage(
      detected.state,
      { type: 'frame', cmd: 0xef, data: Uint8Array.of(0, 7, 0, ...block0) },
      0
    );
    expect(step.events).toEqual([]);
    return step.state;
  }

  it.each<[string, (state: ReadoutSessionState) => sessionModule.SessionStep, string[]]>([
    ['no reply', state => onTick(state, 1000), ['READOUT_COMPLETE']],
    [
      'a damaged reply',
      state => onMessage(state, { type: 'error', code: 'CRC_MISMATCH', bytesDiscarded: 9 }, 1),
      ['PROTOCOL_ERROR', 'READOUT_COMPLETE'],
    ],
    [
      'the card pulled out',
      state => onMessage(state, { ...detection, cmd: 0xe7 }, 1),
      ['READOUT_COMPLETE', 'CARD_REMOVED'],
    ],
    [
      'the next card',
      state => onMessage(state, detection, 1),
      ['READOUT_COMPLETE', 'CARD_DETECTED'],
    ],
  ])('completes the readout once with %s', (_label, act, expected) => {
    const step = act(measuring());
    expect(step.events.map(event => event.type)).toEqual(expected);
    const complete = step.events.find(event => event.type === 'READOUT_COMPLETE');
    expect(complete).toMatchObject({ decoded: { cardNumber: 8100200, battery: null } });
  });

  it('waits for the battery block and ignores a late punch block', () => {
    const waiting = onTick(measuring(), 999);
    expect(waiting.events).toEqual([]);
    const requested = onMessage(
      waiting.state,
      { type: 'frame', cmd: 0xea, data: Uint8Array.of(0, 7, 0x7e) },
      999
    );
    const reply = (block: number, length = 128) => ({
      type: 'frame' as const,
      cmd: 0xef,
      data: Uint8Array.of(0, 7, block, ...new Uint8Array(length)),
    });
    const late = onMessage(requested.state, reply(4), 1000);
    expect(late.events).toEqual([]);
    expect(onMessage(late.state, reply(3), 1001).events).toMatchObject([
      { decoded: { battery: { voltageMv: 1900, low: null, batteryDate: null } } },
    ]);
    expect(onMessage(late.state, reply(3, 5), 1001).events).toMatchObject([
      { type: 'READOUT_COMPLETE', decoded: { battery: null } },
    ]);
  });

  it('does not touch other cards and can be switched off', () => {
    const state = createReadoutSession({ readBattery: false });
    const off = runReadout(newStation(), siac(), { state });
    expect(completed(off).decoded.battery).toBeNull();
    const si10 = runReadout(newStation(), cardOf('SI10', 7100200, 10));
    expect([...off.requests, ...si10.requests].some(request => request.cmd === 0xea)).toBe(false);
  });

  it('treats an implausible stored voltage as unknown', () => {
    expect(siacVoltageMv(0x22)).toBe(4960);
    expect(siacVoltageMv(0xee)).toBeNull();
    expect(shortIsoDate(0xee, 0xee, 0xee)).toBeNull();
    expect(shortIsoDate(25, 2, 30)).toBeNull();
  });
});

describe('GDPR redaction of raw evidence', () => {
  const holderBytes = Uint8Array.from(Array.from('Novakova', ch => ch.charCodeAt(0)));

  function containsSequence(haystack: Uint8Array, needle: Uint8Array): boolean {
    outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
      for (let j = 0; j < needle.length; j += 1) {
        if (haystack[i + j] !== needle[j]) continue outer;
      }
      return true;
    }
    return false;
  }

  it.each<[SiCardType, number, number]>([
    ['SI6', 600123, 40],
    ['SI6_STAR', 16711690, 100],
    ['SI8', 2100200, 30],
    ['SI9', 1100200, 50],
    ['PCARD', 4100200, 20],
    ['SIAC', 8100200, 64],
  ])('removes card-holder text from %s blocks but keeps timing data', (type, number, count) => {
    const station = newStation();
    const card = cardOf(type, number, count);
    const { decoded, rawBlocks } = completed(runReadout(station, card));
    const original = station.cardMemory();
    const leakedBeforeRedaction = rawBlocks.some(block => {
      const raw = original.get(block.blockNumber);
      return raw !== undefined && containsSequence(raw, holderBytes);
    });
    expect(leakedBeforeRedaction).toBe(true);
    for (const block of rawBlocks) {
      expect(block.redacted).toBe(true);
      expect(containsSequence(block.bytes, holderBytes)).toBe(false);
    }
    const redactedMap = new Map(rawBlocks.map(block => [block.blockNumber, block.bytes]));
    const family = type === 'SI6' || type === 'SI6_STAR' ? 'SI6' : 'SI8';
    const fromEvidence = decodeCard(family, redactedMap);
    expect(fromEvidence).toEqual({ ok: true, card: decoded });
  });
});

describe('readout failures and recovery', () => {
  const card = cardOf('SIAC', 8100200, 70);

  it('aborts with CARD_REMOVED and keeps partial redacted evidence', () => {
    const station = newStation();
    const result = runReadout(station, card, {
      faults: [{ type: 'CORRUPT_CRC' }, { type: 'REMOVE_CARD' }],
    });
    const failed = result.events.find(e => e.type === 'READOUT_FAILED');
    expect(failed).toMatchObject({ type: 'READOUT_FAILED', code: 'CARD_REMOVED' });
    if (failed?.type !== 'READOUT_FAILED') return;
    expect(failed.partialBlocks.map(b => b.blockNumber)).toEqual([]);
    expect(result.events.at(-1)).toMatchObject({ type: 'CARD_REMOVED' });
    expect(result.acks).toBe(0);
  });

  it('keeps blocks received before the removal', () => {
    const station = newStation();
    station.injectFault({ type: 'GARBAGE', bytes: new Uint8Array(0) });
    station.injectFault({ type: 'GARBAGE', bytes: new Uint8Array(0) });
    station.injectFault({ type: 'REMOVE_CARD' });
    const result = runReadout(station, card);
    const failed = result.events.find(e => e.type === 'READOUT_FAILED');
    if (failed?.type !== 'READOUT_FAILED') throw new Error('expected failure');
    expect(failed.code).toBe('CARD_REMOVED');
    expect(failed.partialBlocks.map(b => b.blockNumber)).toEqual([0, 4]);
    expect(failed.partialBlocks.every(b => b.redacted)).toBe(true);
    expect(failed.partialBlocks[0]?.bytes.subarray(0x20).every(byte => byte === 0)).toBe(true);
  });

  it('retries after a corrupted CRC', () => {
    const result = runReadout(newStation(), card, { faults: [{ type: 'CORRUPT_CRC' }] });
    expect(result.events.some(e => e.type === 'PROTOCOL_ERROR' && e.code === 'CRC_MISMATCH')).toBe(
      true
    );
    expect(completed(result).decoded.punches).toHaveLength(70);
    expect(blocksRequested(result)).toEqual([0, 0, 4, 5, 6, 3]);
  });

  it('retries after a truncated frame once the block times out', () => {
    const result = runReadout(newStation(), card, {
      faults: [{ type: 'TRUNCATE', keepBytes: 40 }],
    });
    expect(completed(result).decoded.cardNumber).toBe(8100200);
    expect(
      result.events.some(e => e.type === 'PROTOCOL_ERROR' && e.code === 'INCOMPLETE_FRAME')
    ).toBe(true);
    expect(blocksRequested(result)).toEqual([0, 0, 4, 5, 6, 3]);
  });

  it('recovers from garbage before a reply', () => {
    const result = runReadout(newStation(), card, {
      faults: [{ type: 'GARBAGE', bytes: Uint8Array.of(0x41, 0x00, 0x7e) }],
    });
    expect(result.events.some(e => e.type === 'PROTOCOL_ERROR' && e.code === 'GARBAGE')).toBe(true);
    expect(completed(result).decoded.punches).toHaveLength(70);
  });

  it('fails with TIMEOUT after retries are exhausted', () => {
    const result = runReadout(newStation(), card, {
      faults: [{ type: 'DROP' }, { type: 'DROP' }, { type: 'DROP' }],
    });
    const failed = result.events.find(e => e.type === 'READOUT_FAILED');
    expect(failed).toMatchObject({ code: 'TIMEOUT', cardNumberHint: 8100200 });
    expect(blocksRequested(result)).toEqual([0, 0, 0]);
    expect(result.acks).toBe(0);
  });

  it('reports tCards as UNSUPPORTED_CARD without acknowledging', () => {
    const result = runReadout(newStation(), {
      cardType: 'TCARD',
      cardNumber: 6000123,
      punches: [],
      cardHolderText: 'Jana Novakova',
    });
    const failed = result.events.find(e => e.type === 'READOUT_FAILED');
    expect(failed).toMatchObject({ code: 'UNSUPPORTED_CARD' });
    if (failed?.type === 'READOUT_FAILED') {
      expect(failed.partialBlocks[0]?.bytes.subarray(0x20).every(byte => byte === 0)).toBe(true);
    }
    expect(result.acks).toBe(0);
  });

  it('reports a NAK reply and retries', () => {
    let state = createReadoutSession();
    const station = newStation();
    const detection = new SiStreamParser().push(station.insertCard(card))[0];
    if (detection === undefined) throw new Error('expected detection');
    const detected = onMessage(state, detection);
    detected.commandsToSend.forEach(record);
    state = detected.state;
    const nak = onMessage(state, { type: 'nak' });
    nak.commandsToSend.forEach(record);
    expect(nak.commandsToSend).toHaveLength(1);
    expect(nak.state.phase).toBe('READING');
  });
});

describe('protocol errors', () => {
  it('reports basic protocol, autosend punches and unexpected frames', () => {
    const state = createReadoutSession();
    expect(
      onMessage(state, { type: 'error', code: 'UNSUPPORTED_PROTOCOL', bytesDiscarded: 5 }).events
    ).toEqual([
      {
        type: 'PROTOCOL_ERROR',
        code: 'UNSUPPORTED_PROTOCOL',
        message: expect.stringMatching(/extended/),
      },
    ]);
    expect(
      onMessage(state, { type: 'frame', cmd: 0xd3, data: new Uint8Array(13) }).events[0]
    ).toMatchObject({ type: 'PROTOCOL_ERROR', code: 'AUTOSEND_NOT_SUPPORTED' });
    expect(
      onMessage(state, { type: 'frame', cmd: 0xef, data: new Uint8Array(131) }).events[0]
    ).toMatchObject({ type: 'PROTOCOL_ERROR', code: 'UNEXPECTED_FRAME' });
    expect(
      onMessage(state, { type: 'frame', cmd: 0xe8, data: new Uint8Array(3) }).events[0]
    ).toMatchObject({ type: 'PROTOCOL_ERROR', code: 'INVALID_LENGTH' });
  });

  it('validates block reply length before indexing', () => {
    const station = newStation();
    const [detection] = new SiStreamParser().push(station.insertCard(cardOf('SI8', 2100200, 3)));
    if (detection === undefined) throw new Error('expected detection');
    const reading = onMessage(createReadoutSession(), detection);
    reading.commandsToSend.forEach(record);
    const short = onMessage(reading.state, { type: 'frame', cmd: 0xef, data: new Uint8Array(10) });
    short.commandsToSend.forEach(record);
    expect(short.events[0]).toMatchObject({ code: 'INVALID_LENGTH' });
    expect(short.commandsToSend).toHaveLength(1);
  });

  it('fails the current readout when another card is detected', () => {
    const station = newStation();
    const parser = new SiStreamParser();
    const [first] = parser.push(station.insertCard(cardOf('SI8', 2100200, 3)));
    const [second] = parser.push(encodeFrame(0xe8, Uint8Array.of(0, 7, 0x0f, 0x7b, 0x3a, 0xe3)));
    if (first === undefined || second === undefined) throw new Error('expected detections');
    const reading = onMessage(createReadoutSession(), first);
    reading.commandsToSend.forEach(record);
    const next = onMessage(reading.state, second);
    next.commandsToSend.forEach(record);
    expect(next.events.map(e => e.type)).toEqual(['READOUT_FAILED', 'CARD_DETECTED']);
    expect(next.events[1]).toMatchObject({ cardNumberHint: 8076003 });
  });
});

describe('duplicate detection through the session', () => {
  it('flags the same card read twice as DUPLICATE', () => {
    const detector = new DuplicateReadoutDetector();
    const station = newStation();
    const card = cardOf('SI10', 7100200, 12);
    const decode = (c: SimulatedCard): DecodedCard => {
      const result = runReadout(station, c);
      station.removeCard();
      return completed(result).decoded;
    };
    const first = detector.check(decode(card));
    const second = detector.check(decode(card));
    expect(first.status).toBe('NEW');
    expect(second).toEqual({ status: 'DUPLICATE', key: first.key });
    const changed = detector.check(
      decode({ ...card, finish: { code: 2, secondsOfHalfDay: 4801, pm: false, dayOfWeek: 6 } })
    );
    expect(changed.status).toBe('NEW');
    const restored = new DuplicateReadoutDetector([first.key]);
    expect(restored.check(decode(card)).status).toBe('DUPLICATE');
  });
});
