/**
 * Reader BT readout, independent of the Bluetooth stack: the caller writes the
 * returned messages to a characteristic, feeds notifications and advances the
 * clock. It emits the same events as `SiReader` (BSM stations).
 *
 * Pull model of the specification: a card in → request the readout → decode
 * the reply → OK feedback (the beep that tells the runner to take the card).
 * A SIAC is read completely, because only that reply has its battery; other
 * cards use the minimal readout without card-holder data.
 */
import type { SiReaderEvent, SiReaderPhase } from './reader.js';
import {
  decodeReaderBtCardState,
  decodeReaderBtReadout,
  decodeReaderBtSettings,
  encodeReaderBtMessage,
  isSiacNumber,
  READER_BT_UUID,
  ReaderBtFeedback,
  ReaderBtMessageId,
  ReaderBtMode,
  ReaderBtReassembler,
  type ReaderBtCardState,
  type ReaderBtMessage,
} from './reader-bt-messages.js';
import type { ReadoutFailureCode } from './session.js';

export interface ReaderBtSink {
  /** Write With Response; the transport sends one message at a time. */
  write(characteristic: string, bytes: Uint8Array): Promise<void>;
}

export interface ReaderBtOptions {
  onEvent: (event: SiReaderEvent) => void;
  onWriteError?: (error: unknown) => void;
  /** Wait for a readout before asking once more (default 3000 ms). */
  readoutTimeoutMs?: number;
  /** Wait for the reader settings (default 2000 ms). */
  configTimeoutMs?: number;
}

interface Insertion {
  cardNumber: number;
  stationCode: number;
  requestedAtMs: number;
  attempts: number;
  finished: boolean;
}

const MAX_ATTEMPTS = 2;

function errorMessage(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export class ReaderBtReader {
  private phaseValue: SiReaderPhase = 'DISCONNECTED';
  private configSentAtMs: number | null = null;
  private insertion: Insertion | null = null;
  private readonly reassemblers = new Map<string, ReaderBtReassembler>();

  constructor(
    private readonly sink: ReaderBtSink,
    private readonly options: ReaderBtOptions
  ) {}

  get phase(): SiReaderPhase {
    return this.phaseValue;
  }

  /** Call once all notifications are subscribed. */
  start(nowMs: number): void {
    this.reassemblers.clear();
    this.insertion = null;
    this.phaseValue = 'CONFIGURING';
    this.configSentAtMs = nowMs;
    this.write(READER_BT_UUID.READ_SETTINGS, ReaderBtMessageId.READ_SETTINGS);
  }

  stop(): void {
    this.phaseValue = 'DISCONNECTED';
    this.configSentAtMs = null;
    this.insertion = null;
  }

  /** Feeds one notification of a characteristic. */
  receive(characteristic: string, bytes: Uint8Array, nowMs: number): void {
    if (this.phaseValue === 'DISCONNECTED') return;
    let reassembler = this.reassemblers.get(characteristic);
    if (!reassembler) {
      reassembler = new ReaderBtReassembler();
      this.reassemblers.set(characteristic, reassembler);
    }
    try {
      const message = reassembler.push(bytes);
      if (message) this.handle(message, nowMs);
    } catch (error) {
      this.options.onEvent({
        type: 'PROTOCOL_ERROR',
        code: 'UNEXPECTED_FRAME',
        message: `Reader BT: ${errorMessage(error)}`,
      });
      // A damaged reply: ask again instead of waiting for the timeout.
      if (characteristic === READER_BT_UUID.CARD_DATA) this.retryOrFail('CORRUPTED_REPLY', nowMs);
    }
  }

  tick(nowMs: number): void {
    if (this.phaseValue === 'DISCONNECTED') return;
    const configTimeoutMs = this.options.configTimeoutMs ?? 2000;
    if (this.configSentAtMs !== null && nowMs - this.configSentAtMs >= configTimeoutMs) {
      // Not fatal: the reader still announces cards.
      this.configSentAtMs = null;
      this.phaseValue = 'READY';
      this.options.onEvent({
        type: 'STATION_NOT_RESPONDING',
        message: `No settings reply within ${configTimeoutMs} ms`,
      });
    }
    const { insertion } = this;
    const readoutTimeoutMs = this.options.readoutTimeoutMs ?? 3000;
    if (insertion && !insertion.finished && nowMs - insertion.requestedAtMs >= readoutTimeoutMs) {
      this.retryOrFail('TIMEOUT', nowMs);
    }
  }

  private handle(message: ReaderBtMessage, nowMs: number): void {
    switch (message.id) {
      case ReaderBtMessageId.READ_SETTINGS:
        this.onSettings(message.payload);
        return;
      case ReaderBtMessageId.CARD_STATE:
        this.onCardState(decodeReaderBtCardState(message.payload), nowMs);
        return;
      case ReaderBtMessageId.READOUT_MINIMAL:
      case ReaderBtMessageId.READOUT_COMPLETE:
        this.onReadout(message);
        return;
      default:
        // Other notifications (device info, sessions) are not used.
        return;
    }
  }

  private onSettings(payload: Uint8Array): void {
    const { stationCode, mode } = decodeReaderBtSettings(payload);
    this.configSentAtMs = null;
    this.phaseValue = 'READY';
    // Firmware before 2.0.0 has a 0/1 flag here instead of the mode.
    const wrongMode = mode === ReaderBtMode.PRINTOUT || mode === ReaderBtMode.STANDALONE;
    this.options.onEvent({
      type: 'STATION_CONFIGURED',
      station: {
        stationCode,
        mode,
        extendedProtocol: true,
        autoSend: false,
        handshake: true,
        warnings: wrongMode ? ['NOT_READOUT_MODE'] : [],
      },
    });
  }

  private onCardState(state: ReaderBtCardState, nowMs: number): void {
    const { cardNumber, stationCode } = state;
    const current = this.insertion;
    if (!state.inserted) {
      if (current?.cardNumber === cardNumber) {
        if (!current.finished) {
          this.fail(current, 'CARD_REMOVED', 'Card was removed before the readout finished');
        }
        this.insertion = null;
      }
      this.options.onEvent({ type: 'CARD_REMOVED', stationCode, cardNumberHint: cardNumber });
      return;
    }
    // Repeated notification of the card being read.
    if (current?.cardNumber === cardNumber && !current.finished) return;
    if (current && !current.finished) {
      this.fail(current, 'INTERRUPTED', 'Another card was detected during readout');
    }
    this.insertion = {
      cardNumber,
      stationCode,
      requestedAtMs: nowMs,
      attempts: 1,
      finished: false,
    };
    this.options.onEvent({
      type: 'CARD_DETECTED',
      family: 'SI8',
      stationCode,
      cardNumberHint: cardNumber,
    });
    this.requestReadout(cardNumber);
  }

  private onReadout(message: ReaderBtMessage): void {
    const decoded = decodeReaderBtReadout(message);
    const { insertion } = this;
    // A reply names its card: one of an earlier card must not end this readout.
    if (insertion && (insertion.cardNumber !== decoded.cardNumber || insertion.finished)) return;
    if (insertion) insertion.finished = true;
    this.options.onEvent({ type: 'READOUT_COMPLETE', decoded, rawBlocks: [] });
    this.write(
      READER_BT_UUID.CARD_DATA,
      ReaderBtMessageId.FEEDBACK,
      Uint8Array.of(ReaderBtFeedback.OK)
    );
  }

  private retryOrFail(code: ReadoutFailureCode, nowMs: number): void {
    const { insertion } = this;
    if (!insertion || insertion.finished) return;
    if (insertion.attempts >= MAX_ATTEMPTS) {
      this.fail(insertion, code, 'The reader did not deliver the card data');
      return;
    }
    insertion.attempts += 1;
    insertion.requestedAtMs = nowMs;
    this.requestReadout(insertion.cardNumber);
  }

  private fail(insertion: Insertion, code: ReadoutFailureCode, message: string): void {
    insertion.finished = true;
    this.options.onEvent({
      type: 'READOUT_FAILED',
      code,
      message,
      cardNumberHint: insertion.cardNumber,
      partialBlocks: [],
    });
  }

  private requestReadout(cardNumber: number): void {
    this.write(
      READER_BT_UUID.CARD_DATA,
      isSiacNumber(cardNumber)
        ? ReaderBtMessageId.READOUT_COMPLETE
        : ReaderBtMessageId.READOUT_MINIMAL
    );
  }

  private write(characteristic: string, id: number, payload?: Uint8Array): void {
    const failed = (error: unknown): void => {
      if (this.options.onWriteError) this.options.onWriteError(error);
      else throw error;
    };
    this.sink.write(characteristic, encodeReaderBtMessage(id, payload)).catch(failed);
  }
}
