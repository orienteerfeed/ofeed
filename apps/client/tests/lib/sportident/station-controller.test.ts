import {
  encodeReaderBtMessage,
  READER_BT_UUID,
  ReaderBtMessageId,
} from '@repo/event-core';
import type { TimingReadoutRecordPayload } from '@repo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ReadoutStationController } from '@/lib/sportident/station-controller';
import type {
  BluetoothLike,
  BluetoothServerLike,
} from '@/lib/sportident/web-bluetooth';
import type { SerialLike, SerialPortLike } from '@/lib/sportident/web-serial';

const NOW = Date.UTC(2026, 11, 12, 11, 0, 0);
let ids = 0;

type Record = (payload: TimingReadoutRecordPayload) => Promise<string>;

function controller(
  record = vi.fn<Record>(async () => `cmd-${++ids}`),
  serial: SerialLike | null = null,
  bluetooth: BluetoothLike | null = null
) {
  return {
    record,
    station: new ReadoutStationController({
      timeZone: 'Europe/Prague',
      referenceEpochMs: Date.UTC(2026, 11, 12, 8, 0, 0),
      deviceId: 'web-test',
      record,
      now: () => NOW,
      createId: () => `id-${++ids}`,
      serial,
      bluetooth,
      tickIntervalMs: 10_000,
    }),
  };
}

async function settle(predicate: () => boolean) {
  await vi.waitFor(() => expect(predicate()).toBe(true));
}

afterEach(() => vi.useRealTimers());

describe('ReadoutStationController with the simulator', () => {
  it('configures the station and records each readout in the journal', async () => {
    const { station, record } = controller();
    await station.connectSimulator();
    expect(station.getSnapshot()).toMatchObject({
      phase: 'ready',
      source: 'simulator',
      station: { stationCode: 10, warnings: [] },
    });

    await station.simulateCard({ cardNumber: 8001234 });
    await settle(
      () => station.getSnapshot().readouts[0]?.status === 'RECORDED'
    );
    const [readout] = station.getSnapshot().readouts;
    expect(readout).toMatchObject({
      cardNumber: 8001234,
      cardType: 'SI8',
      punchCount: 5,
      duplicate: false,
    });
    expect(readout?.commandId).toMatch(/^cmd-/);
    // Times resolved around now (simulated card) in the event time zone.
    expect(readout?.finishMs).toBe(NOW - 5_000);
    const payload = record.mock.calls[0]?.[0];
    expect(payload?.transponderId).toBe('si:8001234');

    await station.simulateCard({ cardNumber: 8001234 });
    await settle(() => station.getSnapshot().readouts.length === 2);
    await settle(
      () => station.getSnapshot().readouts[0]?.status === 'RECORDED'
    );
    // Re-reading the same card is still recorded (evidence is append-only) but flagged.
    expect(station.getSnapshot().readouts[0]?.duplicate).toBe(true);
    expect(record).toHaveBeenCalledTimes(2);
    await station.disconnect();
    expect(station.getSnapshot().phase).toBe('disconnected');
  });

  it('keeps a readout that could not be saved and retries it', async () => {
    const record = vi
      .fn<Record>()
      .mockRejectedValueOnce(new Error('QuotaExceededError'))
      .mockResolvedValue('cmd-retry');
    const { station } = controller(record);
    await station.connectSimulator();
    await station.simulateCard({ cardNumber: 512345, cardType: 'SI6' });
    await settle(() => station.getSnapshot().readouts[0]?.status === 'FAILED');
    const id = station.getSnapshot().readouts[0]!.id;
    expect(station.getSnapshot().readouts[0]?.message).toBe(
      'QuotaExceededError'
    );
    expect(station.canRetry(id)).toBe(true);
    await station.retry(id);
    expect(station.getSnapshot().readouts[0]).toMatchObject({
      status: 'RECORDED',
      commandId: 'cmd-retry',
    });
    expect(station.canRetry(id)).toBe(false);
  });

  it('refuses simulated cards without a simulator', async () => {
    const { station } = controller();
    await expect(station.simulateCard({ cardNumber: 1 })).rejects.toThrow(
      /simulator/
    );
  });
});

describe('ReadoutStationController with Web Serial', () => {
  function fakePort() {
    let push: (bytes: Uint8Array) => void = () => {};
    let fail: (error: Error) => void = () => {};
    const written: Uint8Array[] = [];
    const readable = new ReadableStream<Uint8Array>({
      start(controller) {
        push = bytes => controller.enqueue(bytes);
        fail = error => controller.error(error);
      },
    });
    const writable = new WritableStream<Uint8Array>({
      write(chunk) {
        written.push(chunk);
      },
    });
    const port: SerialPortLike & { opened: number | null; closed: boolean } = {
      opened: null,
      closed: false,
      readable,
      writable,
      async open({ baudRate }) {
        this.opened = baudRate;
      },
      async close() {
        this.closed = true;
      },
    };
    return {
      port,
      written,
      push: (bytes: Uint8Array) => push(bytes),
      fail: (e: Error) => fail(e),
    };
  }

  it('opens the chosen port at 38400 Bd and starts the handshake', async () => {
    const fake = fakePort();
    const serial: SerialLike = { requestPort: vi.fn(async () => fake.port) };
    const { station } = controller(undefined, serial);
    await station.connectSerial();
    expect(fake.port.opened).toBe(38400);
    expect(station.getSnapshot()).toMatchObject({
      phase: 'configuring',
      source: 'serial',
    });
    await settle(() => fake.written.length === 1);
    expect(fake.written[0]?.[0]).toBe(0xff); // WAKEUP + set master
    await station.disconnect();
    expect(fake.port.closed).toBe(true);
    expect(station.getSnapshot().phase).toBe('disconnected');
  });

  it('reports an unplugged device and a missing Web Serial API', async () => {
    const fake = fakePort();
    const { station } = controller(undefined, {
      requestPort: async () => fake.port,
    });
    await station.connectSerial();
    fake.fail(new Error('The device has been lost.'));
    await settle(() => station.getSnapshot().phase === 'error');
    expect(station.getSnapshot().error).toBe('The device has been lost.');

    const unsupported = controller(undefined, null).station;
    await unsupported.connectSerial();
    expect(unsupported.getSnapshot()).toMatchObject({
      phase: 'error',
      error: expect.stringMatching(/Web Serial/),
    });
  });

  it('treats a cancelled port picker as no connection', async () => {
    const serial: SerialLike = {
      requestPort: async () => {
        throw new DOMException(
          'No port selected by the user.',
          'NotFoundError'
        );
      },
    };
    const { station } = controller(undefined, serial);
    await station.connectSerial();
    expect(station.getSnapshot()).toMatchObject({
      phase: 'disconnected',
      error: null,
    });
  });
});

describe('ReadoutStationController with Reader BT', () => {
  const { CARD_DATA, CARD_STATE, READ_SETTINGS } = READER_BT_UUID;
  const u16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
  const u32 = (value: number) => [...u16(value & 0xffff), ...u16(value >>> 16)];

  /** GATT server of a reader; fails when two operations overlap. */
  function fakeReader(card: number) {
    const log: string[] = [];
    const listeners = new Map<string, () => void>();
    const values = new Map<string, DataView>();
    let onDisconnected = () => {};
    let busy = false;
    const operation = async (entry: string) => {
      if (busy) throw new Error('GATT operation already in progress.');
      busy = true;
      await new Promise(resolve => setTimeout(resolve, 1));
      busy = false;
      log.push(entry);
    };
    const notify = (uuid: string, message: Uint8Array) => {
      // Embedded in a larger buffer, as browsers may deliver it.
      const buffer = new Uint8Array(message.length + 4);
      buffer.set(message, 2);
      values.set(uuid, new DataView(buffer.buffer, 2, message.length));
      listeners.get(uuid)?.();
    };
    const replies: { [id: number]: () => void } = {
      [ReaderBtMessageId.READ_SETTINGS]: () =>
        notify(
          READ_SETTINGS,
          encodeReaderBtMessage(
            ReaderBtMessageId.READ_SETTINGS,
            Uint8Array.of(...u16(7), 5, 0, 0, 0, 0, 0, 0, 0)
          )
        ),
      [ReaderBtMessageId.READOUT_MINIMAL]: () =>
        notify(
          CARD_DATA,
          encodeReaderBtMessage(
            ReaderBtMessageId.READOUT_MINIMAL,
            // 10:00:00 start, 10:05:00 control 31, 10:10:00 finish
            Uint8Array.of(
              ...u32(card),
              2,
              ...u16(3),
              ...[0, 3, ...u16(1), ...u32(36_000_000)],
              ...[0, 7, ...u16(31), ...u32(36_300_000)],
              ...[0, 5, ...u16(2), ...u32(36_600_000)]
            )
          )
        ),
    };
    const server = {
      connected: true,
      connect: async (): Promise<BluetoothServerLike> => server,
      disconnect() {
        this.connected = false;
        onDisconnected();
      },
      getPrimaryService: async (service: string) => ({
        getCharacteristic: async (uuid: string) => ({
          get value() {
            return values.get(uuid) ?? null;
          },
          startNotifications: () => operation(`subscribe ${uuid}`),
          addEventListener: (_type: string, listener: () => void) =>
            listeners.set(uuid, listener),
          async writeValueWithResponse(bytes: Uint8Array) {
            const id = (bytes[0] ?? 0) | ((bytes[1] ?? 0) << 8);
            await operation(`write ${id.toString(16)} ${service.slice(0, 8)}`);
            replies[id]?.();
          },
        }),
      }),
    };
    const requestDevice = vi.fn<BluetoothLike['requestDevice']>(async () => ({
      name: 'Reader BT 12345',
      gatt: server,
      addEventListener: (_type, listener) => {
        onDisconnected = listener;
      },
    }));
    const insert = (inserted: boolean) =>
      notify(
        CARD_STATE,
        encodeReaderBtMessage(
          ReaderBtMessageId.CARD_STATE,
          Uint8Array.of(...u32(card), inserted ? 1 : 0, ...u16(7))
        )
      );
    return { bluetooth: { requestDevice }, server, log, insert };
  }

  it('subscribes, reads a card, records it and beeps', async () => {
    const fake = fakeReader(2123456);
    const { station, record } = controller(undefined, null, fake.bluetooth);
    await station.connectBluetooth();
    await settle(() => station.getSnapshot().phase === 'ready');
    expect(station.getSnapshot()).toMatchObject({
      source: 'bluetooth',
      station: { stationCode: 7, warnings: [] },
    });
    expect(fake.bluetooth.requestDevice).toHaveBeenCalledWith({
      filters: [{ services: [READER_BT_UUID.SETTINGS_SERVICE] }],
      optionalServices: [READER_BT_UUID.CARD_SERVICE],
    });

    fake.insert(true);
    await settle(
      () => station.getSnapshot().readouts[0]?.status === 'RECORDED'
    );
    expect(record.mock.calls[0]?.[0]).toMatchObject({
      transponderId: 'si:2123456',
      evidence: {
        cardType: 'SI8',
        start: { timeMs: Date.UTC(2026, 11, 12, 9, 0, 0) },
        punches: [{ controlCode: 31 }],
      },
    });
    await settle(() => fake.log.length === 6);
    expect(fake.log).toEqual([
      `subscribe ${READ_SETTINGS}`,
      `subscribe ${CARD_DATA}`,
      `subscribe ${CARD_STATE}`,
      'write 10c bd510001',
      'write 1102 bd510011',
      'write 1110 bd510011',
    ]);
    // Read completely although the card is still in the reader.
    expect(station.getSnapshot().readingCard).toBeNull();
    fake.insert(false);

    await station.disconnect();
    expect(fake.server.connected).toBe(false);
    expect(station.getSnapshot()).toMatchObject({
      phase: 'disconnected',
      error: null,
    });
    // The readouts of the session stay listed.
    expect(station.getSnapshot().readouts).toHaveLength(1);
  });

  it('reports a lost connection and can connect again', async () => {
    const fake = fakeReader(2123456);
    const { station } = controller(undefined, null, fake.bluetooth);
    await station.connectBluetooth();
    await settle(() => station.getSnapshot().phase === 'ready');
    fake.server.disconnect();
    expect(station.getSnapshot()).toMatchObject({
      phase: 'error',
      error: 'Reader BT 12345 disconnected',
    });
    fake.server.connected = true;
    await station.connectBluetooth();
    await settle(() => station.getSnapshot().phase === 'ready');
    await station.disconnect();
  });

  it('explains a missing API, a cancelled choice and a failed connection', async () => {
    const unsupported = controller().station;
    await unsupported.connectBluetooth();
    expect(unsupported.getSnapshot()).toMatchObject({
      phase: 'error',
      error: expect.stringMatching(/Web Bluetooth/),
    });

    const cancelled = controller(undefined, null, {
      requestDevice: async () => {
        throw new DOMException('User cancelled', 'NotFoundError');
      },
    }).station;
    await cancelled.connectBluetooth();
    expect(cancelled.getSnapshot()).toMatchObject({
      phase: 'disconnected',
      source: null,
    });

    const fake = fakeReader(1);
    fake.server.getPrimaryService = async () => {
      throw new Error('GATT service not found');
    };
    const broken = controller(undefined, null, fake.bluetooth).station;
    await broken.connectBluetooth();
    expect(broken.getSnapshot()).toMatchObject({
      phase: 'error',
      error: 'GATT service not found',
    });
    expect(fake.server.connected).toBe(false);
  });
});
