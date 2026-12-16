/**
 * Minimal Web Serial wrapper for a SPORTident BSM station.
 *
 * Web Serial is available in Chromium-based desktop browsers (Chrome, Edge)
 * on a secure origin only; Firefox and Safari do not implement it. On Windows
 * the station may need the vendor's USB-serial driver; macOS lists it as a
 * USB serial device without extra setup. Receipt printers on a (virtual) COM
 * port or paired over classic Bluetooth use the same API.
 *
 * The DOM typings do not include Web Serial, so the used subset is declared
 * here (https://wicg.github.io/serial/).
 */

export interface SerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
}

export interface SerialLike {
  requestPort(options?: {
    filters?: Array<Record<string, number>>;
  }): Promise<SerialPortLike>;
}

/** High-speed setting of BSM7/BSM8 stations; 4800 is the low-speed setting. */
export const SI_DEFAULT_BAUD_RATE = 38400;
export const SI_BAUD_RATES = [38400, 4800] as const;

export function getSerial(
  nav: Navigator | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator
): SerialLike | null {
  if (!nav || !('serial' in nav)) return null;
  const serial = (nav as Navigator & { serial?: SerialLike }).serial;
  return serial ?? null;
}

export class SerialUnsupportedError extends Error {
  constructor() {
    super('Web Serial is not available in this browser');
    this.name = 'SerialUnsupportedError';
  }
}

export interface SerialCallbacks {
  onBytes: (bytes: Uint8Array) => void;
  /** Called once when reading stops; `error` is null after `close()`. */
  onClosed: (error: unknown) => void;
}

export class SerialConnection {
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private closing = false;
  private readLoop: Promise<void> | null = null;

  private constructor(private readonly port: SerialPortLike) {}

  /** Asks the user to pick a port (must run in a user gesture) and opens it. */
  static async request(
    callbacks: SerialCallbacks,
    options: {
      baudRate?: number | undefined;
      serial?: SerialLike | null | undefined;
    } = {}
  ): Promise<SerialConnection> {
    const serial = options.serial === undefined ? getSerial() : options.serial;
    if (!serial) throw new SerialUnsupportedError();
    const port = await serial.requestPort();
    await port.open({ baudRate: options.baudRate ?? SI_DEFAULT_BAUD_RATE });
    const connection = new SerialConnection(port);
    connection.start(callbacks);
    return connection;
  }

  private start(callbacks: SerialCallbacks): void {
    if (!this.port.readable || !this.port.writable) {
      throw new Error('Serial port opened without readable/writable streams');
    }
    this.writer = this.port.writable.getWriter();
    const reader = this.port.readable.getReader();
    this.reader = reader;
    this.readLoop = (async () => {
      let failure: unknown = null;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length > 0) callbacks.onBytes(value);
        }
      } catch (error) {
        if (!this.closing) failure = error;
      } finally {
        reader.releaseLock();
      }
      callbacks.onClosed(
        failure ?? (this.closing ? null : new Error('Serial port closed'))
      );
    })();
  }

  async write(bytes: Uint8Array): Promise<void> {
    if (!this.writer) throw new Error('Serial port is not open');
    await this.writer.write(bytes);
  }

  async close(): Promise<void> {
    this.closing = true;
    try {
      await this.reader?.cancel();
    } catch {
      // The stream may already be errored (device unplugged); closing continues.
    }
    await this.readLoop;
    this.writer?.releaseLock();
    this.writer = null;
    this.reader = null;
    await this.port.close();
  }
}
