/**
 * Cards read by real BSM stations, replayed byte by byte.
 *
 * Provenance: `tests/fixtures/bench/` of lool-ing/sportident (MIT, Copyright
 * (c) 2026 Jonas Hagberg and the LooL contributors), recorded on stations with
 * the model ids 0x9198 (BSM7-USB / BSM8-USB, firmware 6.57) and 0x9197
 * (BSM7-RS232, firmware 6.56). The unchanged recordings (29 frames with the
 * CRC computed by the stations) were replayed through `SiReader` once during
 * development: every CRC and every decoded time matched.
 *
 * Personal data removed: card numbers replaced, unique ids and card-holder
 * regions zeroed. The frames below therefore carry a recomputed CRC. The times
 * of day, control codes and flags are as recorded.
 */
import { describe, expect, it } from 'vitest';
import type { SiCardType, SiTimeRecord } from './cards.js';
import { siCrc16 } from './crc.js';
import { SiCommand, decodeFrame, encodeFrame } from './frame.js';
import { SiReader, type SiReaderEvent } from './reader.js';
import { SiStreamParser } from './stream-parser.js';

type Time = [seconds: number, pm: boolean | null];

interface BenchCard {
  cardType: SiCardType;
  cardNumber: number;
  station: number;
  detection: number;
  blocks: Map<number, string>;
  start: Time | null;
  finish: Time | null;
  check: Time | null;
  clear: Time | null;
  punches: Array<[code: number, ...Time]>;
}

// prettier-ignore
const BENCH: BenchCard[] = [
  {
    cardType: 'SI5',
    cardNumber: 312345,
    station: 0x9198,
    detection: 0xe5,
    blocks: new Map([
      [0, 
        '0000000030390300000000000000000065503d51b55142035651ab2802150007008851f46e51a400' +
        'eeee00eeee00eeee0000eeee00eeee00eeee00eeee00eeee0000eeee00eeee00eeee00eeee00eeee' +
        '0000eeee00eeee00eeee00eeee00eeee0000eeee00eeee00eeee00eeee00eeee0000eeee00eeee00' +
        'eeee00eeee00eeee'],
    ]),
    start: [20917, null], finish: [20802, null], check: [20907, null], clear: null,
    punches: [[136, 20980, null], [110, 20900, null]],
  },
  {
    cardType: 'SI6',
    cardNumber: 512345,
    station: 0x9197,
    detection: 0xe6,
    blocks: new Map([
      [0, 
        '01010101edededed55aa0007d15968e8003404050c149779eeeeeeeeeeeeeeee0c0175feeeeeeeee' +
        '0000000120202020' +
        '00'.repeat(80)],
      [6, '0c6e76450c347c440c34985c0c3498ad' + 'ee'.repeat(112)],
    ]),
    start: null, finish: [38777, false], check: null, clear: [30206, false],
    punches: [[110, 30277, false], [52, 31812, false], [52, 39004, false], [52, 39085, false]],
  },
  {
    cardType: 'SI8',
    cardNumber: 2123456,
    station: 0x9197,
    detection: 0xe8,
    blocks: new Map([
      [0, '00000000eaeaeaea0c168ce30c038d2b0c0a9cde00640998022066c00cff135f' + '00'.repeat(96)],
      [1, 
        '00000000000000000c488e6a0c4e8f330c5090610c4698c30c2c99a50c3b9a870c439b050c269be8' +
        '0c649ca1' +
        'ee'.repeat(84)],
    ]),
    start: [36139, false], finish: [40158, false], check: [36067, false], clear: null,
    punches: [[72, 36458, false], [78, 36659, false], [80, 36961, false], [70, 39107, false], [44, 39333, false], [59, 39559, false], [67, 39685, false], [38, 39912, false], [100, 40097, false]],
  },
  {
    cardType: 'SI9',
    cardNumber: 1123456,
    station: 0x9198,
    detection: 0xe8,
    blocks: new Map([
      [0, 
        '00000000eaeaeaea35027ec135037ecc350a7e56008802b2011124800cffb76b0000000000000000' +
        '00000000000000000000000000000000356e7eb935887f0a' +
        'ee'.repeat(64)],
    ]),
    start: [32460, true], finish: [32342, true], check: [32449, true], clear: null,
    punches: [[110, 32441, true], [136, 32522, true]],
  },
  {
    cardType: 'SI10',
    cardNumber: 7123456,
    station: 0x9198,
    detection: 0xe8,
    blocks: new Map([
      [0, '00000000eaeaeaea36025e3a36035e45360a5dd001d902fe0f6cb200041859df' + '00'.repeat(96)],
      [4, '36885e83366e5e33' + 'ee'.repeat(120)],
    ]),
    start: [24133, false], finish: [24016, false], check: [24122, false], clear: null,
    punches: [[136, 24195, false], [110, 24115, false]],
  },
  {
    cardType: 'SIAC',
    cardNumber: 8123456,
    station: 0x9198,
    detection: 0xe8,
    blocks: new Map([
      [0, '00000000eaeaeaea0c02a09feeeeeeee8d75024f100911140f7bf4400419ee34' + '00'.repeat(96)],
      [4, 
        '0c5aa1a10c29a2e00c67a33f0c3ca3c70c2da4640c34a5a10c26a5fd0c24a65f0c6aa7590c23a7d3' +
        '0c65a86a0d6600cd0d3500f20d4501870d4e01d80d5502280d64023f' +
        'ee'.repeat(60)],
    ]),
    start: null, finish: [591, true], check: [41119, false], clear: null,
    punches: [[90, 41377, false], [41, 41696, false], [103, 41791, false], [60, 41927, false], [45, 42084, false], [52, 42401, false], [38, 42493, false], [36, 42591, false], [106, 42841, false], [35, 42963, false], [101, 43114, false], [102, 205, true], [53, 242, true], [69, 391, true], [78, 472, true], [85, 552, true], [100, 575, true]],
  },
];

const hex = (text: string): Uint8Array =>
  Uint8Array.from(text.match(/../g) ?? [], part => Number.parseInt(part, 16));

/** Replies start with the code of the recording station (10). */
const STATION = [0, 10];

function replyOf(card: BenchCard, command: Uint8Array): Uint8Array | null {
  const decoded = decodeFrame(command);
  if (!decoded.ok) return null;
  const { cmd, data } = decoded.frame;
  const blockNumber = cmd === SiCommand.READ_SI5 ? 0 : (data[0] ?? -1);
  const block = card.blocks.get(blockNumber);
  if (block === undefined) return null;
  const header = cmd === SiCommand.READ_SI5 ? STATION : [...STATION, blockNumber];
  return encodeFrame(cmd, Uint8Array.of(...header, ...hex(block)));
}

function detectionOf(card: BenchCard): Uint8Array {
  const n = card.cardNumber;
  const number =
    card.cardType === 'SI5'
      ? [0, Math.floor(n / 100000), (n % 100000) >> 8, (n % 100000) & 0xff]
      : [card.cardType === 'SI8' ? 2 : 0, n >> 16, (n >> 8) & 0xff, n & 0xff];
  return encodeFrame(card.detection, Uint8Array.of(...STATION, ...number));
}

/** Reads the card; the station answers in pieces of `chunk` bytes. */
function read(card: BenchCard, chunk: number) {
  const events: SiReaderEvent[] = [];
  const sent: string[] = [];
  const inbound: Uint8Array[] = [];
  const reader = new SiReader(
    {
      write: bytes => {
        sent.push(Array.from(bytes, b => b.toString(16).padStart(2, '0')).join(''));
        const reply = replyOf(card, bytes);
        if (reply) inbound.push(reply);
      },
    },
    { session: { readBattery: false }, onEvent: event => events.push(event) }
  );
  reader.start(0);
  // Configuration replies as recorded: direct mode, then mode 05, protocol 05.
  inbound.push(hex('02f003000a4d8d2803'));
  inbound.push(encodeFrame(0x83, Uint8Array.of(...STATION, 0x71, 0x05, 0, 0, 0x05)));
  inbound.push(detectionOf(card));
  for (let next = inbound.shift(); next; next = inbound.shift()) {
    for (let i = 0; i < next.length; i += chunk) reader.receive(next.subarray(i, i + chunk), 1);
  }
  return { events, sent: sent.slice(2) };
}

const time = (record: SiTimeRecord | null): Time | null =>
  record === null ? null : [record.secondsOfHalfDay ?? -1, record.pm];

describe.each(BENCH)('recorded $cardType from station 0x9198/0x9197', card => {
  it.each([1, 7, 64, 300])('decodes the same times in chunks of %i bytes', chunk => {
    const { events } = read(card, chunk);
    expect(events.map(event => event.type)).toEqual([
      'STATION_CONFIGURED',
      'CARD_DETECTED',
      'READOUT_COMPLETE',
    ]);
    const complete = events[2];
    if (complete?.type !== 'READOUT_COMPLETE') throw new Error('expected a readout');
    const { decoded } = complete;
    expect(decoded).toMatchObject({
      cardNumber: card.cardNumber,
      cardType: card.cardType,
      punchCount: card.punches.length,
      truncated: false,
    });
    expect(time(decoded.startRaw)).toEqual(card.start);
    expect(time(decoded.finishRaw)).toEqual(card.finish);
    expect(time(decoded.checkRaw)).toEqual(card.check);
    expect(time(decoded.clearRaw)).toEqual(card.clear);
    expect(decoded.punches.map(punch => [punch.code, ...(time(punch) ?? [])])).toEqual(
      card.punches
    );
  });

  it('asks for exactly the blocks the recording has, then acknowledges', () => {
    const { sent } = read(card, 64);
    expect(sent).toHaveLength(card.blocks.size + 1);
    expect(sent.at(-1)).toBe('06');
  });

  it('detects every damaged bit of a block reply', () => {
    const frame = replyOf(
      card,
      card.cardType === 'SI5'
        ? encodeFrame(SiCommand.READ_SI5)
        : encodeFrame(
            card.cardType === 'SI6' ? SiCommand.READ_SI6 : SiCommand.READ_SI8,
            Uint8Array.of(0)
          )
    );
    if (!frame) throw new Error('expected a block reply');
    for (let bit = 8; bit < frame.length * 8; bit += 1) {
      const damaged = frame.slice();
      const index = bit >> 3;
      damaged[index] = (damaged[index] ?? 0) ^ (1 << (bit & 7));
      expect(decodeFrame(damaged).ok).toBe(false);
    }
  });
});

describe('sub-second finish of a real SIAC', () => {
  it('reads PTD bit 7 and CN as 117/256 s and keeps whole seconds', () => {
    const siac = BENCH.find(card => card.cardType === 'SIAC');
    if (!siac) throw new Error('missing fixture');
    const complete = read(siac, 64).events.find(event => event.type === 'READOUT_COMPLETE');
    if (complete?.type !== 'READOUT_COMPLETE') throw new Error('expected a readout');
    expect(complete.decoded.finishRaw).toMatchObject({
      code: null,
      cnRaw: 117,
      subsecond256: 117,
      secondsOfHalfDay: 591,
    });
    // Without bit 7 the CN byte is the code of the station.
    expect(complete.decoded.checkRaw).toMatchObject({ code: 2, subsecond256: null });
  });
});

describe('station CRC against frames computed by SPORTident hardware', () => {
  // Host commands and replies as recorded, with the CRC of the wire.
  it.each([
    'f003000a4d8d28',
    'f0014d6d0a',
    '83020080bf17',
    'b100b100',
    'e10100460a',
    'e10106400a',
    'ef0100e209',
    'ef0101e309',
    'ef0104e609',
    'ea057e05050505b231',
  ])('reproduces %s', text => {
    const bytes = hex(text);
    const crc = ((bytes.at(-2) ?? 0) << 8) | (bytes.at(-1) ?? 0);
    expect(siCrc16(bytes.subarray(0, -2))).toBe(crc);
  });

  it('never passes a frame with a wrong CRC to the readout', () => {
    const frame = encodeFrame(0xe8, Uint8Array.of(0, 10, 0x0f, 0x7b, 0xf4, 0x40));
    for (let wrong = 1; wrong <= 0xffff; wrong += 257) {
      const damaged = frame.slice();
      damaged[9] = (damaged[9] ?? 0) ^ (wrong >> 8);
      damaged[10] = (damaged[10] ?? 0) ^ (wrong & 0xff);
      const messages = new SiStreamParser().push(damaged);
      expect(messages.some(message => message.type === 'frame')).toBe(false);
    }
  });
});
