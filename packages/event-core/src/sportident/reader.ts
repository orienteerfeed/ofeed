/**
 * Transport-independent SPORTident reader: configures the station (direct
 * mode, mode and protocol bytes), then drives the readout session and the
 * stream parser. The caller supplies a byte sink, feeds received bytes and
 * advances the clock with `tick`. No timers, DOM or Node APIs.
 *
 * Only read commands are ever sent (see `ALLOWED_OUTBOUND_COMMANDS`); the
 * reader never clears or writes a card.
 */
import { SiCommand } from './frame.js';
import {
  buildGetSystemValue,
  buildSetMasterCommand,
  createReadoutSession,
  onMessage,
  onTick,
  parseProtocolConfig,
  parseStationMode,
  SystemAddress,
  type ConfigWarning,
  type ReadoutEvent,
  type ReadoutSessionState,
  type SessionConfig,
} from './session.js';
import { SiStreamParser, type SiMessage } from './stream-parser.js';

export type SiReaderPhase = 'DISCONNECTED' | 'CONFIGURING' | 'READY';

export interface StationInfo {
  stationCode: number;
  mode: number | null;
  extendedProtocol: boolean;
  autoSend: boolean;
  handshake: boolean;
  warnings: ConfigWarning[];
}

export type SiReaderEvent =
  | ReadoutEvent
  | { type: 'STATION_CONFIGURED'; station: StationInfo }
  | { type: 'STATION_NOT_RESPONDING'; message: string };

export interface SiByteSink {
  write(bytes: Uint8Array): void | Promise<void>;
}

export interface SiReaderOptions {
  session?: Partial<SessionConfig>;
  /** How long to wait for each configuration reply (default 2000 ms). */
  configTimeoutMs?: number;
  onEvent: (event: SiReaderEvent) => void;
  /** Called when the sink rejects a write (e.g. the port was unplugged). */
  onWriteError?: (error: unknown) => void;
}

type ConfigStep = 'MASTER' | 'SYSTEM_VALUES';

/** One request covers the mode (0x71) and protocol (0x74) bytes. */
const SYSTEM_VALUE_COUNT = SystemAddress.PROTOCOL - SystemAddress.MODE + 1;

export class SiReader {
  private parser = new SiStreamParser();
  private session: ReadoutSessionState;
  private phaseValue: SiReaderPhase = 'DISCONNECTED';
  private configStep: ConfigStep | null = null;
  private configSentAtMs = 0;
  private readonly configTimeoutMs: number;

  constructor(
    private readonly sink: SiByteSink,
    private readonly options: SiReaderOptions
  ) {
    this.session = createReadoutSession(options.session);
    this.configTimeoutMs = options.configTimeoutMs ?? 2000;
  }

  get phase(): SiReaderPhase {
    return this.phaseValue;
  }

  /** Starts configuration: WAKEUP + direct mode, then reads mode/protocol bytes. */
  start(nowMs: number): void {
    this.parser = new SiStreamParser();
    this.session = createReadoutSession(this.options.session, nowMs);
    this.phaseValue = 'CONFIGURING';
    this.sendConfig('MASTER', nowMs);
  }

  /** Stops processing; a readout in progress is abandoned without ACK. */
  stop(): void {
    this.phaseValue = 'DISCONNECTED';
    this.configStep = null;
  }

  receive(bytes: Uint8Array, nowMs: number): void {
    if (this.phaseValue === 'DISCONNECTED') return;
    for (const message of this.parser.push(bytes)) this.handle(message, nowMs);
  }

  tick(nowMs: number): void {
    if (this.phaseValue === 'DISCONNECTED') return;
    if (this.configStep !== null && nowMs - this.configSentAtMs >= this.configTimeoutMs) {
      // Not fatal: a station in extended handshake mode still announces cards.
      this.configStep = null;
      this.phaseValue = 'READY';
      this.emit({
        type: 'STATION_NOT_RESPONDING',
        message: `No configuration reply within ${this.configTimeoutMs} ms`,
      });
    }
    this.apply(onTick(this.session, nowMs));
  }

  private sendConfig(step: ConfigStep, nowMs: number): void {
    this.configStep = step;
    this.configSentAtMs = nowMs;
    this.write(
      step === 'MASTER'
        ? buildSetMasterCommand()
        : buildGetSystemValue(SystemAddress.MODE, SYSTEM_VALUE_COUNT)
    );
  }

  private handle(message: SiMessage, nowMs: number): void {
    if (message.type === 'frame' && this.configStep !== null) {
      if (this.configStep === 'MASTER' && message.cmd === SiCommand.SET_MASTER_SLAVE) {
        this.sendConfig('SYSTEM_VALUES', nowMs);
        return;
      }
      if (this.configStep === 'SYSTEM_VALUES' && message.cmd === SiCommand.GET_SYSTEM_VALUE) {
        this.finishConfig({ cmd: message.cmd, data: message.data });
        return;
      }
    }
    this.apply(onMessage(this.session, message, nowMs));
  }

  private finishConfig(frame: { cmd: number; data: Uint8Array }): void {
    this.configStep = null;
    this.phaseValue = 'READY';
    const mode = parseStationMode(frame);
    const protocol = parseProtocolConfig(frame);
    if ('message' in protocol) {
      this.emit({ type: 'STATION_NOT_RESPONDING', message: protocol.message });
      return;
    }
    const warnings = [...protocol.value.warnings];
    if ('value' in mode) warnings.push(...mode.value.warnings);
    this.emit({
      type: 'STATION_CONFIGURED',
      station: {
        stationCode: protocol.value.stationCode,
        mode: 'value' in mode ? mode.value.mode : null,
        extendedProtocol: protocol.value.extendedProtocol,
        autoSend: protocol.value.autoSend,
        handshake: protocol.value.handshake,
        warnings,
      },
    });
  }

  private apply(step: ReturnType<typeof onMessage>): void {
    this.session = step.state;
    if (step.flushInput) this.parser.flush();
    for (const command of step.commandsToSend) this.write(command);
    for (const event of step.events) this.emit(event);
  }

  private write(bytes: Uint8Array): void {
    try {
      const pending = this.sink.write(bytes);
      if (pending instanceof Promise) pending.catch(error => this.writeFailed(error));
    } catch (error) {
      this.writeFailed(error);
    }
  }

  private writeFailed(error: unknown): void {
    if (this.options.onWriteError) this.options.onWriteError(error);
    else throw error;
  }

  private emit(event: SiReaderEvent): void {
    this.options.onEvent(event);
  }
}
