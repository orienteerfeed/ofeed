import { describe, expect, it } from 'vitest';
import { SiCommand } from './frame.js';
import { SiReader, type SiReaderEvent } from './reader.js';
import { ALLOWED_OUTBOUND_COMMANDS } from './session.js';
import { SimulatedStation, type SimulatedCard } from './simulator.js';
import { SimulatorLink } from './simulator-link.js';
import type { SiCardType } from './cards.js';

function card(cardType: SiCardType, cardNumber: number, punchCount = 5): SimulatedCard {
  return {
    cardType,
    cardNumber,
    start: { code: 1, secondsOfHalfDay: 1200, pm: false },
    finish: { code: 2, secondsOfHalfDay: 4800, pm: false },
    check: null,
    punches: Array.from({ length: punchCount }, (_, i) => ({
      code: 31 + i,
      secondsOfHalfDay: 1300 + i * 60,
      pm: false,
    })),
    cardHolderText: 'Jana Novakova;OB Example;jana@example.org',
  };
}

function setup(options: { mode?: number; protocolBits?: number } = {}) {
  const clock = { now: 0 };
  const station = new SimulatedStation({ stationCode: 7, ...options });
  const link = new SimulatorLink(station, () => clock.now);
  const events: SiReaderEvent[] = [];
  const reader = new SiReader(link, { onEvent: event => events.push(event) });
  link.attach(reader);
  return { clock, station, link, reader, events };
}

const types = (events: SiReaderEvent[]) => events.map(event => event.type);

describe('SiReader', () => {
  it('configures the station and reports its mode and protocol', async () => {
    const { reader, link, events, station } = setup();
    reader.start(0);
    await link.idle();
    expect(reader.phase).toBe('READY');
    expect(station.receivedCommands).toEqual([
      SiCommand.SET_MASTER_SLAVE,
      SiCommand.GET_SYSTEM_VALUE,
    ]);
    expect(events).toEqual([
      {
        type: 'STATION_CONFIGURED',
        station: {
          stationCode: 7,
          mode: 0x05,
          extendedProtocol: true,
          autoSend: false,
          handshake: true,
          warnings: [],
        },
      },
    ]);
  });

  it('warns about autosend and a non-readout mode', async () => {
    const { reader, link, events } = setup({ mode: 0x02, protocolBits: 0x07 });
    reader.start(0);
    await link.idle();
    const configured = events[0];
    expect(configured?.type).toBe('STATION_CONFIGURED');
    if (configured?.type === 'STATION_CONFIGURED') {
      expect(configured.station.warnings).toEqual([
        'AUTOSEND_ENABLED_UNSUPPORTED',
        'NOT_READOUT_MODE',
      ]);
    }
  });

  it.each<[SiCardType, number, number]>([
    ['SI5', 12345, 10],
    ['SI6', 512345, 40],
    ['SI8', 2123456, 20],
    ['SIAC', 8123456, 50],
  ])('reads a %s card and acknowledges it', async (cardType, cardNumber, punches) => {
    const { reader, link, events, station } = setup();
    reader.start(0);
    await link.idle();
    await link.insertCard(card(cardType, cardNumber, punches));
    await link.idle();
    const complete = events.find(event => event.type === 'READOUT_COMPLETE');
    expect(complete?.type).toBe('READOUT_COMPLETE');
    if (complete?.type === 'READOUT_COMPLETE') {
      expect(complete.decoded.cardNumber).toBe(cardNumber);
      expect(complete.decoded.punches).toHaveLength(punches);
      expect(complete.rawBlocks.every(block => block.redacted)).toBe(true);
    }
    expect(station.acksReceived).toBe(1);
    // Never anything but read commands, and never a card clear/write.
    for (const command of station.receivedCommands) {
      expect(ALLOWED_OUTBOUND_COMMANDS.has(command)).toBe(true);
    }
  });

  it('retries a corrupted block and reports removal mid-readout', async () => {
    const { reader, link, events, station } = setup();
    reader.start(0);
    await link.idle();
    station.injectFault({ type: 'CORRUPT_CRC' });
    await link.insertCard(card('SI8', 2123456));
    await link.idle();
    expect(types(events)).toContain('READOUT_COMPLETE');
    expect(types(events)).toContain('PROTOCOL_ERROR');

    events.length = 0;
    station.injectFault({ type: 'REMOVE_CARD' });
    await link.insertCard(card('SI8', 2123457));
    await link.idle();
    expect(types(events)).toEqual(['CARD_DETECTED', 'READOUT_FAILED', 'CARD_REMOVED']);
    expect(station.acksReceived).toBe(1);
  });

  it('times out a silent station but still accepts cards afterwards', () => {
    const written: Uint8Array[] = [];
    const events: SiReaderEvent[] = [];
    const reader = new SiReader(
      { write: bytes => void written.push(bytes) },
      { onEvent: event => events.push(event), configTimeoutMs: 1000 }
    );
    reader.start(0);
    reader.tick(999);
    expect(reader.phase).toBe('CONFIGURING');
    reader.tick(1000);
    expect(reader.phase).toBe('READY');
    expect(types(events)).toEqual(['STATION_NOT_RESPONDING']);
    expect(written).toHaveLength(1);
    expect(written[0]?.[0]).toBe(0xff);
  });

  it('reports write failures through onWriteError and ignores input after stop', async () => {
    const errors: unknown[] = [];
    const events: SiReaderEvent[] = [];
    const reader = new SiReader(
      { write: () => Promise.reject(new Error('port closed')) },
      { onEvent: event => events.push(event), onWriteError: error => errors.push(error) }
    );
    reader.start(0);
    await Promise.resolve();
    await Promise.resolve();
    expect(errors).toHaveLength(1);
    reader.stop();
    reader.receive(Uint8Array.of(0x02, 0xe8), 5);
    reader.tick(10_000);
    expect(events).toEqual([]);
  });
});
