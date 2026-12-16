import {
  getSerial,
  SerialUnsupportedError,
  type SerialLike,
  type SerialPortLike,
} from '@/lib/sportident/web-serial';

/** Baud rates of serial receipt printers; USB and Bluetooth ports ignore it. */
export const PRINTER_BAUD_RATES = [9600, 19200, 38400, 115200] as const;
export const PRINTER_DEFAULT_BAUD_RATE = 9600;

/**
 * Receipt printer on a serial port: a (virtual) COM port or, in Chrome and
 * Edge 117 and newer on a computer, a printer paired over classic Bluetooth
 * (https://developer.chrome.com/blog/serial-over-bluetooth). A USB printer
 * that Windows or macOS lists only as a printer has no such port; it prints
 * through the browser.
 */
export class SerialPrinter {
  private queue: Promise<void> = Promise.resolve();

  private constructor(private readonly port: SerialPortLike) {}

  /** Asks the user to pick the port (must run in a user gesture). */
  static async request(
    baudRate: number,
    serial: SerialLike | null = getSerial()
  ): Promise<SerialPrinter> {
    if (!serial) throw new SerialUnsupportedError();
    const port = await serial.requestPort();
    await port.open({ baudRate });
    return new SerialPrinter(port);
  }

  /** Sends one receipt; receipts never mix. */
  print(bytes: Uint8Array): Promise<void> {
    const job = this.queue.then(async () => {
      if (!this.port.writable) throw new Error('The printer is not connected');
      const writer = this.port.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }
    });
    // Reported to the caller of this receipt; the next one is still tried.
    this.queue = job.catch(() => undefined);
    return job;
  }

  async close(): Promise<void> {
    await this.queue;
    await this.port.close();
  }
}
