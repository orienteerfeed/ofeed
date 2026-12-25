import {
  DuplicateReadoutDetector,
  ReaderBtReader,
  SimulatedStation,
  SimulatorLink,
  SiReader,
  type ConfigWarning,
  type SimulatedCard,
  type SiReaderEvent,
  type StationInfo,
} from '@repo/event-core';
import type { TimingReadoutRecordPayload } from '@repo/shared';

import { buildReadoutPayload, timezoneOffsetMs } from './readout-payload';
import { ReaderBtConnection, type BluetoothLike } from './web-bluetooth';
import { SerialConnection, type SerialLike } from './web-serial';

export type StationSource = 'serial' | 'bluetooth' | 'simulator';
export type ConnectionPhase =
  'disconnected' | 'connecting' | 'configuring' | 'ready' | 'error';

/** SAVING → RECORDED (in the offline journal) or FAILED; READ_ERROR = card not fully read. */
export type LocalReadoutStatus =
  'SAVING' | 'RECORDED' | 'FAILED' | 'READ_ERROR';

export interface LocalReadout {
  id: string;
  cardNumber: number;
  cardType: string | null;
  punchCount: number;
  readAtMs: number;
  status: LocalReadoutStatus;
  /** Same card content already read on this device in this session. */
  duplicate: boolean;
  commandId: string | null;
  message: string | null;
  startMs: number | null;
  finishMs: number | null;
}

export interface StationSnapshot {
  phase: ConnectionPhase;
  source: StationSource | null;
  station: StationInfo | null;
  warnings: ConfigWarning[];
  error: string | null;
  /** Card currently in the station (detected, not yet read). */
  readingCard: number | null;
  readouts: LocalReadout[];
}

export interface StationControllerOptions {
  timeZone: string;
  referenceEpochMs: number;
  deviceId: string;
  /** Durably records the readout (offline journal); returns its command id. */
  record: (payload: TimingReadoutRecordPayload) => Promise<string>;
  now?: () => number;
  createId?: () => string;
  serial?: SerialLike | null;
  bluetooth?: BluetoothLike | null;
  tickIntervalMs?: number;
  maxReadouts?: number;
}

const INITIAL: StationSnapshot = {
  phase: 'disconnected',
  source: null,
  station: null,
  warnings: [],
  error: null,
  readingCard: null,
  readouts: [],
};

interface DeviceConnection {
  close(): Promise<void>;
}

/** Common part of the BSM and the Reader BT protocol drivers. */
interface CardReader {
  start(nowMs: number): void;
  stop(): void;
  tick(nowMs: number): void;
}

function message(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

/**
 * Drives one readout station (BSM over Web Serial, Reader BT over Web
 * Bluetooth or the simulator): configures it, reads cards, records every completed readout in the offline journal. It only
 * sends read commands; cards are never cleared.
 */
export class ReadoutStationController {
  private snapshot: StationSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();
  private reader: CardReader | null = null;
  private device: DeviceConnection | null = null;
  private simulator: SimulatorLink | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly duplicates = new DuplicateReadoutDetector();
  private readonly payloads = new Map<string, TimingReadoutRecordPayload>();
  private readonly now: () => number;
  private readonly createId: () => string;

  constructor(private options: StationControllerOptions) {
    this.now = options.now ?? Date.now;
    this.createId = options.createId ?? (() => crypto.randomUUID());
  }

  /** Updates event context (time zone, zero time, record function). */
  configure(options: Partial<StationControllerOptions>): void {
    this.options = { ...this.options, ...options };
  }

  getSnapshot = (): StationSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<StationSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private addReadout(readout: LocalReadout): void {
    const max = this.options.maxReadouts ?? 200;
    this.set({ readouts: [readout, ...this.snapshot.readouts].slice(0, max) });
  }

  private updateReadout(id: string, patch: Partial<LocalReadout>): void {
    this.set({
      readouts: this.snapshot.readouts.map(readout =>
        readout.id === id ? { ...readout, ...patch } : readout
      ),
    });
  }

  private readerCallbacks() {
    return {
      onEvent: (event: SiReaderEvent) => this.onEvent(event),
      onWriteError: (cause: unknown) =>
        this.set({ phase: 'error', error: message(cause) }),
    };
  }

  private createReader(write: (bytes: Uint8Array) => Promise<void>): SiReader {
    return new SiReader({ write }, this.readerCallbacks());
  }

  private startTicking(): void {
    this.stopTicking();
    this.timer = setInterval(
      () => this.reader?.tick(this.now()),
      this.options.tickIntervalMs ?? 200
    );
  }

  private stopTicking(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  async connectSerial(baudRate?: number): Promise<void> {
    await this.connectDevice('serial', async onClosed => {
      let reader: SiReader | null = null;
      const connection = await SerialConnection.request(
        { onBytes: bytes => reader?.receive(bytes, this.now()), onClosed },
        { baudRate, serial: this.options.serial }
      );
      reader = this.createReader(bytes => connection.write(bytes));
      return { connection, reader };
    });
  }

  /** SPORTident Reader BT over Bluetooth Low Energy. */
  async connectBluetooth(): Promise<void> {
    await this.connectDevice('bluetooth', async onClosed => {
      let reader: ReaderBtReader | null = null;
      const connection = await ReaderBtConnection.request(
        {
          onMessage: (characteristic, bytes) =>
            reader?.receive(characteristic, bytes, this.now()),
          onClosed,
        },
        { bluetooth: this.options.bluetooth }
      );
      reader = new ReaderBtReader(
        {
          write: (characteristic, bytes) =>
            connection.write(characteristic, bytes),
        },
        this.readerCallbacks()
      );
      return { connection, reader };
    });
  }

  private async connectDevice(
    source: StationSource,
    open: (
      onClosed: (cause: unknown) => void
    ) => Promise<{ connection: DeviceConnection; reader: CardReader }>
  ): Promise<void> {
    await this.disconnect();
    this.set({
      ...INITIAL,
      readouts: this.snapshot.readouts,
      phase: 'connecting',
      source,
    });
    let opened: DeviceConnection | null = null;
    // The device may be lost before `open` returns.
    let lost: { cause: unknown } | null = null;
    try {
      const { connection, reader } = await open(cause => {
        lost = { cause };
        if (opened === null || this.device !== opened) return;
        this.teardown();
        this.set(
          cause
            ? { phase: 'error', error: message(cause), readingCard: null }
            : { phase: 'disconnected', readingCard: null }
        );
      });
      const early = lost as { cause: unknown } | null;
      if (early) throw early.cause ?? new Error('The device disconnected');
      opened = connection;
      this.device = connection;
      this.reader = reader;
      this.set({ phase: 'configuring' });
      reader.start(this.now());
      this.startTicking();
    } catch (cause) {
      this.teardown();
      // Cancelling the device picker is not an error worth showing.
      const cancelled =
        cause instanceof DOMException && cause.name === 'NotFoundError';
      this.set(
        cancelled
          ? { phase: 'disconnected', source: null }
          : { phase: 'error', error: message(cause) }
      );
    }
  }

  async connectSimulator(): Promise<void> {
    await this.disconnect();
    const link = new SimulatorLink(
      new SimulatedStation({ stationCode: 10 }),
      this.now
    );
    const reader = this.createReader(bytes => link.write(bytes));
    link.attach(reader);
    this.simulator = link;
    this.reader = reader;
    this.set({
      ...INITIAL,
      readouts: this.snapshot.readouts,
      phase: 'configuring',
      source: 'simulator',
    });
    reader.start(this.now());
    this.startTicking();
    await link.idle();
  }

  /** Simulator only: inserts a card with plausible times around now. */
  async simulateCard(
    card: Partial<SimulatedCard> & { cardNumber: number }
  ): Promise<void> {
    const link = this.simulator;
    if (!link) throw new Error('The simulator is not connected');
    await link.insertCard(this.simulatedCard(card));
    await link.idle();
    await link.removeCard();
    await link.idle();
  }

  private simulatedCard(
    card: Partial<SimulatedCard> & { cardNumber: number }
  ): SimulatedCard {
    const nowMs = this.now();
    const local = nowMs + timezoneOffsetMs(this.options.timeZone, nowMs);
    const secondsOfDay = Math.floor(local / 1000) % 86400;
    const at = (secondsAgo: number) => {
      const seconds = (secondsOfDay - secondsAgo + 86400) % 86400;
      return { secondsOfHalfDay: seconds % 43200, pm: seconds >= 43200 };
    };
    return {
      cardType: 'SI8',
      start: { code: 1, ...at(45 * 60) },
      finish: { code: 2, ...at(5) },
      check: { code: 3, ...at(50 * 60) },
      punches: [31, 32, 33, 34, 35].map((code, index) => ({
        code,
        ...at(40 * 60 - index * 7 * 60),
      })),
      ...card,
    };
  }

  async disconnect(): Promise<void> {
    const device = this.device;
    this.teardown();
    if (device) {
      try {
        await device.close();
      } catch (cause) {
        this.set({ phase: 'error', error: message(cause) });
        return;
      }
    }
    if (this.snapshot.phase !== 'disconnected') {
      this.set({
        phase: 'disconnected',
        source: null,
        station: null,
        readingCard: null,
      });
    }
  }

  private teardown(): void {
    this.stopTicking();
    this.reader?.stop();
    this.reader = null;
    this.device = null;
    this.simulator = null;
  }

  private onEvent(event: SiReaderEvent): void {
    switch (event.type) {
      case 'STATION_CONFIGURED':
        this.set({
          phase: 'ready',
          station: event.station,
          warnings: event.station.warnings,
          error: null,
        });
        return;
      case 'STATION_NOT_RESPONDING':
        this.set({ phase: 'ready', error: event.message });
        return;
      case 'CARD_DETECTED':
        this.set({ readingCard: event.cardNumberHint });
        return;
      case 'CARD_REMOVED':
        this.set({ readingCard: null });
        return;
      case 'PROTOCOL_ERROR':
        this.set({ error: event.message });
        return;
      case 'READOUT_FAILED':
        this.set({ readingCard: null });
        this.addReadout({
          id: this.createId(),
          cardNumber: event.cardNumberHint,
          cardType: null,
          punchCount: 0,
          readAtMs: this.now(),
          status: 'READ_ERROR',
          duplicate: false,
          commandId: null,
          message: event.message,
          startMs: null,
          finishMs: null,
        });
        return;
      case 'READOUT_COMPLETE':
        // Read; the card may stay in the station.
        this.set({ readingCard: null });
        void this.recordReadout(event.decoded);
        return;
    }
  }

  private async recordReadout(
    decoded: Extract<SiReaderEvent, { type: 'READOUT_COMPLETE' }>['decoded']
  ): Promise<void> {
    const id = this.createId();
    const readAtMs = this.now();
    const duplicate = this.duplicates.check(decoded).status === 'DUPLICATE';
    this.addReadout({
      id,
      cardNumber: decoded.cardNumber,
      cardType: decoded.cardType,
      punchCount: decoded.punches.length,
      readAtMs,
      status: 'SAVING',
      duplicate,
      commandId: null,
      message: null,
      startMs: null,
      finishMs: null,
    });
    try {
      const payload = await buildReadoutPayload(decoded, {
        readAtMs,
        referenceEpochMs: this.options.referenceEpochMs,
        timeZone: this.options.timeZone,
        deviceId: this.options.deviceId,
      });
      this.updateReadout(id, {
        startMs: payload.evidence.start?.timeMs ?? null,
        finishMs: payload.evidence.finish?.timeMs ?? null,
      });
      this.payloads.set(id, payload);
      await this.persist(id, payload);
    } catch (cause) {
      this.updateReadout(id, { status: 'FAILED', message: message(cause) });
    }
  }

  private async persist(
    id: string,
    payload: TimingReadoutRecordPayload
  ): Promise<void> {
    try {
      const commandId = await this.options.record(payload);
      this.payloads.delete(id);
      this.updateReadout(id, { status: 'RECORDED', commandId, message: null });
    } catch (cause) {
      this.updateReadout(id, { status: 'FAILED', message: message(cause) });
    }
  }

  /** Retries saving a readout whose journal write failed. */
  async retry(id: string): Promise<void> {
    const payload = this.payloads.get(id);
    if (!payload) return;
    await this.persist(id, payload);
  }

  canRetry(id: string): boolean {
    return this.payloads.has(id);
  }
}
