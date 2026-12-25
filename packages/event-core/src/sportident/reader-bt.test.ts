/**
 * Reader BT message codec and readout.
 *
 * `HARDWARE_PUNCHES` / `HARDWARE_PRODUCTION` are payload bytes a real Reader BT
 * (firmware 2.2.0) sent for a SIAC, as published by the Oxygen project
 * (open-orienteering/oxygen). Only the raw byte values are used as test input;
 * no code was copied. The card number is replaced and the owner is invented.
 */
import { describe, expect, it } from 'vitest';
import { isSiacBatteryLow } from './cards.js';
import {
  decodeReaderBtMessage,
  decodeReaderBtReadout,
  encodeReaderBtMessage,
  READER_BT_ALLOWED_OUTBOUND,
  READER_BT_MAX_MESSAGE,
  READER_BT_UUID,
  ReaderBtMessageId,
  ReaderBtReassembler,
} from './reader-bt-messages.js';
import { ReaderBtReader } from './reader-bt.js';
import type { SiReaderEvent } from './reader.js';

const hex = (text: string): Uint8Array =>
  Uint8Array.from(text.replace(/\s/g, '').match(/../g) ?? [], part => Number.parseInt(part, 16));
const u16 = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff];
const u32 = (value: number): number[] => [...u16(value & 0xffff), ...u16(value >>> 16)];
const ascii = (text: string): number[] => Array.from(text, char => char.charCodeAt(0));

const HARDWARE_PUNCHES = hex(`
  07 02 01 00 a8 cf 35 02  1a 01 01 00 68 c2 32 02  03 03 04 00 08 01 40 02  03 04 04 00 08 01 40 02
  74 05 00 00 f7 fa 82 02  74 06 00 00 f7 fa 82 02  32 07 90 00 df 51 44 02  32 07 82 00 10 32 47 02
  32 07 5d 00 71 db 4a 02  32 07 84 00 92 88 53 02  32 07 8f 00 5b 0d 58 02  32 07 8d 00 87 cc 5e 02
  32 07 8e 00 ca 2a 62 02  32 07 8c 00 34 d6 63 02  32 07 97 00 f3 e9 67 02  32 07 99 00 0a 3b 6b 02
  32 07 95 00 a6 2b 72 02  32 07 78 00 20 08 78 02  32 07 3f 00 4f 21 7a 02  32 07 38 00 57 a6 7d 02
  72 07 3d 00 31 67 80 02  32 07 64 00 0a c7 82 02`);
const HARDWARE_PRODUCTION = hex('10 2b f8 03 36 00 a4 0b 18 02 0c 18 02');
const OWNER = 'Jana;Vzorova;F;1990;Klub;jana@example.test;;;;;;';
const SIAC = 8123456;

type Punch = [type: number, code: number, timeMs: number];
const DAY = 86_400_000;

function readout(
  id: number,
  cardNumber: number,
  family: number,
  punches: Punch[] | Uint8Array,
  rest: number[] = []
): Uint8Array {
  const records =
    punches instanceof Uint8Array
      ? [...punches]
      : punches.flatMap(([type, code, timeMs]) => [0, type, ...u16(code), ...u32(timeMs)]);
  return encodeReaderBtMessage(
    id,
    Uint8Array.of(...u32(cardNumber), family, ...u16(records.length / 8), ...records, ...rest)
  );
}

const hardwareSiac = (): Uint8Array =>
  readout(ReaderBtMessageId.READOUT_COMPLETE, SIAC, 15, HARDWARE_PUNCHES, [
    ...HARDWARE_PRODUCTION,
    1,
    ...ascii(OWNER),
    0,
  ]);

/** Splits a message into wrapper notifications as the reader does. */
function segments(message: Uint8Array, size = 244, id: number = ReaderBtMessageId.SEGMENT) {
  const out: Uint8Array[] = [];
  for (let offset = 0; offset < message.length;) {
    const first = offset === 0;
    const part = message.subarray(offset, offset + size - (first ? 5 : 1));
    offset += part.length;
    const head = first ? [1, ...u32(message.length)] : [offset >= message.length ? 2 : 0];
    out.push(encodeReaderBtMessage(id, Uint8Array.of(...head, ...part)));
  }
  return out;
}

const cardState = (cardNumber: number, inserted: boolean, code = 5): Uint8Array =>
  encodeReaderBtMessage(
    ReaderBtMessageId.CARD_STATE,
    Uint8Array.of(...u32(cardNumber), inserted ? 1 : 0, ...u16(code))
  );

describe('Reader BT messages', () => {
  it('rejects a message whose length does not match', () => {
    expect(() => decodeReaderBtMessage(hex('0211'))).toThrow('2 bytes');
    expect(() => decodeReaderBtMessage(hex('02110700010203'))).toThrow('announces 7');
  });

  it('joins the segments of the example in the specification', () => {
    const parts = ['a1010600010b00000002', 'a1010600001107000102', 'a1010600020304000000'];
    const reassembler = new ReaderBtReassembler();
    const results = parts.map(part => reassembler.push(hex(part)));
    expect(results.slice(0, 2)).toEqual([null, null]);
    expect(results[2]).toEqual({ id: 0x1102, payload: hex('01020304000000') });
  });

  it.each([20, 60, 200, 244])('joins a hardware readout split at %i bytes', size => {
    const reassembler = new ReaderBtReassembler();
    const message = hardwareSiac();
    const results = segments(message, size).map(part => reassembler.push(part));
    expect(results.slice(0, -1).every(result => result === null)).toBe(true);
    expect(results.at(-1)).toEqual(decodeReaderBtMessage(message));
  });

  it.each<[string, string[]]>([
    ['a continuation without a first segment', ['01a1020000ff']],
    ['an unknown flag', ['01a1020007ff']],
    ['an empty segment', ['01a10000']],
    ['a first segment without a length', ['01a102000100']],
    ['a missing middle segment', ['01a10600010b00000002', '01a1060002030400 0000']],
    ['more bytes than announced', ['01a106000104000000ff', '01a106000000 01020304']],
    ['an announced length over the limit', ['01a1060001ffffffff02']],
  ])('refuses %s and recovers', (_label, parts) => {
    const reassembler = new ReaderBtReassembler();
    expect(() => parts.forEach(part => reassembler.push(hex(part)))).toThrow();
    const whole = segments(hardwareSiac(), 100).map(part => reassembler.push(part));
    expect(whole.at(-1)?.id).toBe(ReaderBtMessageId.READOUT_COMPLETE);
    expect(READER_BT_MAX_MESSAGE).toBeGreaterThan(7 + 140 * 8 + 13 + 129);
  });
});

describe('Reader BT readouts', () => {
  it('decodes the hardware SIAC: times, sub-seconds, controls and battery', () => {
    const card = decodeReaderBtReadout(decodeReaderBtMessage(hardwareSiac()));
    expect(card).toMatchObject({
      cardNumber: SIAC,
      cardType: 'SIAC',
      punchCount: 16,
      truncated: false,
      battery: { voltageMv: 2980, low: null, batteryDate: '2024-02-12' },
    });
    expect(card.punches.map(punch => punch.code)).toEqual([
      144, 130, 93, 132, 143, 141, 142, 140, 151, 153, 149, 120, 63, 56, 61, 100,
    ]);
    // 0x02400108 ms = Sunday-based 37749000 ms: 10:29:09.
    expect(card.startRaw).toMatchObject({
      code: 4,
      secondsOfHalfDay: 37749,
      pm: false,
      dayOfWeek: 0,
      subsecond256: null,
    });
    // 0x0282FAF7 ms = 42138359 ms: 11:42:18 and 92/256 s.
    expect(card.finishRaw).toMatchObject({ secondsOfHalfDay: 42138, subsecond256: 92 });
    expect(card.checkRaw?.code).toBe(1);
    expect(card.clearRaw?.code).toBe(1);
    const times = card.punches.map(punch => punch.secondsOfHalfDay ?? 0);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('never returns card-holder data', () => {
    const text = JSON.stringify(decodeReaderBtReadout(decodeReaderBtMessage(hardwareSiac())));
    for (const value of OWNER.split(';').filter(part => part.length > 1)) {
      expect(text).not.toContain(value);
    }
  });

  // Every card type the manufacturer lists for Reader BT.
  it.each([
    ['SI-Card8', 2123456, 2, 'SI8'],
    ['ComCard Up', 2812345, 2, 'SI8'],
    ['SI-Card9', 1123456, 1, 'SI9'],
    ['SI-pCard', 4123456, 4, 'PCARD'],
    ['SI-Card10', 7123456, 15, 'SI10'],
    ['ComCard Pro', 7654321, 15, 'SI10'],
    ['SI-Card11', 9123456, 15, 'SI11'],
    ['SIAC', 8123456, 15, 'SIAC'],
  ])('reads %s', (_name, cardNumber, family, cardType) => {
    const at = 2 * DAY + 13 * 3_600_000;
    const card = decodeReaderBtReadout(
      decodeReaderBtMessage(
        readout(ReaderBtMessageId.READOUT_MINIMAL, cardNumber, family, [
          [1, 1, at],
          [2, 2, at + 1000],
          [3, 3, at + 60_000],
          [7, 31, at + 120_000],
          [7, 300, at + 180_500],
          [5, 4, at + 240_000],
        ])
      )
    );
    expect(card).toMatchObject({
      cardNumber,
      cardType,
      battery: null,
      clearRaw: { code: 1, secondsOfHalfDay: 3600, pm: true, dayOfWeek: 2 },
      checkRaw: { code: 2, secondsOfHalfDay: 3601 },
      startRaw: { code: 3, secondsOfHalfDay: 3660 },
      finishRaw: { code: 4, secondsOfHalfDay: 3840 },
      punches: [
        { code: 31, secondsOfHalfDay: 3720, subsecond256: null },
        { code: 300, secondsOfHalfDay: 3780, subsecond256: 128 },
      ],
    });
  });

  it('uses the reserve start and finish only without the main record', () => {
    const decode = (punches: Punch[]) =>
      decodeReaderBtReadout(
        decodeReaderBtMessage(readout(ReaderBtMessageId.READOUT_MINIMAL, 2123456, 2, punches))
      );
    expect(
      decode([
        [4, 9, 5000],
        [6, 9, 9000],
      ])
    ).toMatchObject({
      startRaw: { secondsOfHalfDay: 5 },
      finishRaw: { secondsOfHalfDay: 9 },
    });
    expect(
      decode([
        [3, 1, 4000],
        [4, 9, 5000],
      ]).startRaw?.secondsOfHalfDay
    ).toBe(4);
  });

  it('keeps a control of undefined type and has no time beyond one week', () => {
    const card = decodeReaderBtReadout(
      decodeReaderBtMessage(
        readout(ReaderBtMessageId.READOUT_MINIMAL, 2123456, 2, [
          [0, 45, 1000],
          [0, 0, 1000],
          [7, 46, 7 * DAY],
        ])
      )
    );
    expect(card.punches).toMatchObject([
      { code: 45, secondsOfHalfDay: 1 },
      { code: 46, secondsOfHalfDay: null, pm: null },
    ]);
  });

  it('reports no battery from a minimal readout, another card or a short reply', () => {
    const decode = (message: Uint8Array) => decodeReaderBtReadout(decodeReaderBtMessage(message));
    const production = [...HARDWARE_PRODUCTION];
    const { READOUT_COMPLETE, READOUT_MINIMAL } = ReaderBtMessageId;
    expect(decode(readout(READOUT_MINIMAL, SIAC, 15, [], production)).battery).toBeNull();
    expect(decode(readout(READOUT_COMPLETE, 7123456, 15, [], production)).battery).toBeNull();
    expect(decode(readout(READOUT_COMPLETE, SIAC, 15, [], production.slice(1))).battery).toBeNull();
    const empty = decode(readout(READOUT_COMPLETE, SIAC, 15, [], Array<number>(13).fill(0)));
    expect(empty.battery).toEqual({ voltageMv: null, low: null, batteryDate: null });
  });

  it('refuses truncated readouts, unknown families and other messages', () => {
    const whole = decodeReaderBtMessage(hardwareSiac());
    expect(() =>
      decodeReaderBtReadout({ id: whole.id, payload: whole.payload.subarray(0, 60) })
    ).toThrow('only 60 bytes');
    expect(() =>
      decodeReaderBtReadout({ id: whole.id, payload: whole.payload.subarray(0, 3) })
    ).toThrow('3 bytes');
    expect(() => decodeReaderBtReadout({ id: 0x1110, payload: whole.payload })).toThrow('0x1110');
    expect(() =>
      decodeReaderBtReadout(decodeReaderBtMessage(readout(0x1102, 123456, 9, [])))
    ).toThrow('unknown family 9');
  });

  it('judges the battery by the card indicator, then by the voltage', () => {
    expect(isSiacBatteryLow({ low: true, voltageMv: 3000 })).toBe(true);
    expect(isSiacBatteryLow({ low: false, voltageMv: 2400 })).toBe(false);
    expect(isSiacBatteryLow({ low: null, voltageMv: 2444 })).toBe(true);
    expect(isSiacBatteryLow({ low: null, voltageMv: 2980 })).toBe(false);
    expect(isSiacBatteryLow({ low: null, voltageMv: null })).toBeNull();
  });
});

describe('Reader BT reader', () => {
  const { CARD_DATA, CARD_STATE, READ_SETTINGS } = READER_BT_UUID;

  function setup(write: () => Promise<void> = () => Promise.resolve()) {
    const events: SiReaderEvent[] = [];
    const sent: Array<[characteristic: string, id: number, ...payload: number[]]> = [];
    const errors: unknown[] = [];
    const reader = new ReaderBtReader(
      {
        write: (characteristic, bytes) => {
          const { id, payload } = decodeReaderBtMessage(bytes);
          expect(READER_BT_ALLOWED_OUTBOUND.has(id)).toBe(true);
          sent.push([characteristic, id, ...payload]);
          return write();
        },
      },
      { onEvent: event => events.push(event), onWriteError: error => errors.push(error) }
    );
    const types = () => events.map(event => event.type);
    return { reader, events, sent, errors, types };
  }

  const settings = (mode: number) =>
    hex(`0c01 0a00 0500 ${mode.toString(16).padStart(2, '0')}` + '00'.repeat(7));

  function ready() {
    const context = setup();
    context.reader.start(0);
    context.reader.receive(READ_SETTINGS, settings(5), 1);
    context.events.length = 0;
    context.sent.length = 0;
    return context;
  }

  it('reads the settings of the reader', () => {
    const { reader, events, sent } = setup();
    expect(reader.phase).toBe('DISCONNECTED');
    reader.start(0);
    expect(reader.phase).toBe('CONFIGURING');
    expect(sent).toEqual([[READ_SETTINGS, 0x010c]]);
    reader.receive(READ_SETTINGS, settings(5), 1);
    expect(reader.phase).toBe('READY');
    expect(events).toMatchObject([
      { type: 'STATION_CONFIGURED', station: { stationCode: 5, mode: 5, warnings: [] } },
    ]);
  });

  it.each([
    [0x0b, ['NOT_READOUT_MODE']],
    [0x0c, ['NOT_READOUT_MODE']],
    [0x01, []],
  ])('warns about mode %i', (mode, warnings) => {
    const { reader, events } = setup();
    reader.start(0);
    reader.receive(READ_SETTINGS, settings(mode), 1);
    expect(events).toMatchObject([{ station: { warnings } }]);
  });

  it('stays usable when the settings do not arrive', () => {
    const { reader, types } = setup();
    reader.start(0);
    reader.tick(1999);
    expect(types()).toEqual([]);
    reader.tick(2000);
    reader.receive(CARD_STATE, cardState(2123456, true), 2100);
    expect(types()).toEqual(['STATION_NOT_RESPONDING', 'CARD_DETECTED']);
  });

  it('reads a SIAC completely and confirms it with the OK beep', () => {
    const { reader, events, sent, types } = ready();
    reader.receive(CARD_STATE, cardState(SIAC, true), 10);
    expect(sent).toEqual([[CARD_DATA, 0x1103]]);
    for (const part of segments(hardwareSiac())) reader.receive(CARD_DATA, part, 20);
    expect(types()).toEqual(['CARD_DETECTED', 'READOUT_COMPLETE']);
    expect(events[1]).toMatchObject({ decoded: { battery: { voltageMv: 2980 } }, rawBlocks: [] });
    expect(sent[1]).toEqual([CARD_DATA, 0x1110, 1]);
    reader.receive(CARD_STATE, cardState(SIAC, false), 30);
    expect(types().at(-1)).toBe('CARD_REMOVED');
    expect(sent).toHaveLength(2);
  });

  it('reads other cards without card-holder data and accepts them again', () => {
    const { reader, sent, types } = ready();
    for (const at of [10, 1000]) {
      reader.receive(CARD_STATE, cardState(2123456, true), at);
      reader.receive(CARD_DATA, readout(0x1102, 2123456, 2, [[7, 31, 1000]]), at + 1);
      reader.receive(CARD_STATE, cardState(2123456, false), at + 2);
    }
    expect(sent.map(([, id]) => id)).toEqual([0x1102, 0x1110, 0x1102, 0x1110]);
    expect(types().filter(type => type === 'READOUT_COMPLETE')).toHaveLength(2);
  });

  it('asks once more after 3 s, then reports the timeout', () => {
    const { reader, events, sent } = ready();
    reader.receive(CARD_STATE, cardState(2123456, true), 0);
    reader.tick(2999);
    expect(sent).toHaveLength(1);
    reader.tick(3000);
    expect(sent).toHaveLength(2);
    reader.tick(6000);
    reader.tick(9000);
    expect(events.slice(1)).toMatchObject([
      { type: 'READOUT_FAILED', code: 'TIMEOUT', cardNumberHint: 2123456 },
    ]);
    expect(sent.some(([, id]) => id === 0x1110)).toBe(false);
  });

  it('asks again at once when segments are lost, then gives up', () => {
    const { reader, events, sent } = ready();
    reader.receive(CARD_STATE, cardState(SIAC, true), 0);
    const parts = segments(hardwareSiac(), 60);
    for (const part of [parts[0], parts.at(-1), parts[0], parts.at(-1)]) {
      if (part) reader.receive(CARD_DATA, part, 1);
    }
    expect(sent.map(([, id]) => id)).toEqual([0x1103, 0x1103]);
    expect(events.map(event => event.type)).toEqual([
      'CARD_DETECTED',
      'PROTOCOL_ERROR',
      'PROTOCOL_ERROR',
      'READOUT_FAILED',
    ]);
  });

  it('reports a card pulled out too early and no beep', () => {
    const { reader, events, sent } = ready();
    reader.receive(CARD_STATE, cardState(SIAC, true), 0);
    reader.receive(CARD_STATE, cardState(SIAC, false), 100);
    expect(events.slice(1)).toMatchObject([
      { type: 'READOUT_FAILED', code: 'CARD_REMOVED' },
      { type: 'CARD_REMOVED' },
    ]);
    expect(sent).toHaveLength(1);
  });

  it('does not mix up two cards', () => {
    const { reader, events } = ready();
    reader.receive(CARD_STATE, cardState(2123456, true), 0);
    reader.receive(CARD_STATE, cardState(2123456, true), 1);
    reader.receive(CARD_STATE, cardState(2111111, true), 2);
    reader.receive(CARD_DATA, readout(0x1102, 2123456, 2, []), 3);
    reader.receive(CARD_DATA, readout(0x1102, 2111111, 2, []), 4);
    reader.receive(CARD_DATA, readout(0x1102, 2111111, 2, []), 5);
    expect(events).toMatchObject([
      { type: 'CARD_DETECTED', cardNumberHint: 2123456 },
      { type: 'READOUT_FAILED', code: 'INTERRUPTED', cardNumberHint: 2123456 },
      { type: 'CARD_DETECTED', cardNumberHint: 2111111 },
      { type: 'READOUT_COMPLETE', decoded: { cardNumber: 2111111 } },
    ]);
  });

  it('accepts a readout the reader sends by itself (autosend)', () => {
    const { reader, types, sent } = ready();
    for (const part of segments(hardwareSiac())) reader.receive(CARD_DATA, part, 1);
    expect(types()).toEqual(['READOUT_COMPLETE']);
    expect(sent).toEqual([[CARD_DATA, 0x1110, 1]]);
  });

  it('ignores messages it does not know and everything after stop', () => {
    const { reader, types } = ready();
    reader.receive(READ_SETTINGS, encodeReaderBtMessage(0x010e, hex('00')), 1);
    reader.receive(CARD_STATE, encodeReaderBtMessage(0x1101, hex('00')), 1);
    reader.receive(READ_SETTINGS, encodeReaderBtMessage(0x010c, hex('00')), 1);
    expect(types()).toEqual(['PROTOCOL_ERROR', 'PROTOCOL_ERROR']);
    reader.stop();
    reader.receive(CARD_STATE, cardState(SIAC, true), 2);
    reader.tick(99_999);
    expect(types()).toHaveLength(2);
  });

  it('reports a failed write', async () => {
    const { reader, errors } = setup(() => Promise.reject(new Error('GATT link lost')));
    reader.start(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toEqual([new Error('GATT link lost')]);
  });
});
