/**
 * Minimal Web Bluetooth transport for SPORTident Reader BT (Bluetooth Low
 * Energy), see https://docs.sportident.com/developers/reader-bt.
 *
 * Web Bluetooth is available in Chromium-based browsers on a secure origin
 * only; Firefox and Safari (also every browser on iOS) do not implement it.
 * The reader needs no pairing in macOS or Windows. Pairing it there can even
 * block the connection.
 *
 * The DOM typings do not include Web Bluetooth, so the used subset is declared
 * here (https://webbluetoothcg.github.io/web-bluetooth/).
 */
import { READER_BT_UUID } from '@repo/event-core';

export interface BluetoothCharacteristicLike {
  readonly value?: DataView | null | undefined;
  startNotifications(): Promise<unknown>;
  writeValueWithResponse(value: Uint8Array): Promise<void>;
  addEventListener(
    type: 'characteristicvaluechanged',
    listener: () => void
  ): void;
}

export interface BluetoothServerLike {
  readonly connected: boolean;
  connect(): Promise<BluetoothServerLike>;
  disconnect(): void;
  getPrimaryService(uuid: string): Promise<{
    getCharacteristic(uuid: string): Promise<BluetoothCharacteristicLike>;
  }>;
}

export interface BluetoothDeviceLike {
  readonly name?: string | undefined;
  readonly gatt?: BluetoothServerLike | undefined;
  addEventListener(type: 'gattserverdisconnected', listener: () => void): void;
}

export interface BluetoothLike {
  requestDevice(options: {
    filters: Array<{ services: string[] }>;
    optionalServices: string[];
  }): Promise<BluetoothDeviceLike>;
}

export function getBluetooth(
  nav: Navigator | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator
): BluetoothLike | null {
  if (!nav || !('bluetooth' in nav)) return null;
  return (nav as Navigator & { bluetooth?: BluetoothLike }).bluetooth ?? null;
}

export class BluetoothUnsupportedError extends Error {
  constructor() {
    super('Web Bluetooth is not available in this browser');
    this.name = 'BluetoothUnsupportedError';
  }
}

export interface BluetoothCallbacks {
  onMessage: (characteristic: string, bytes: Uint8Array) => void;
  /** Called once when the reader disconnects; `error` is null after `close()`. */
  onClosed: (error: unknown) => void;
}

/** Notifications are subscribed in this order, before anything is written. */
const SUBSCRIPTIONS = [
  [READER_BT_UUID.SETTINGS_SERVICE, READER_BT_UUID.READ_SETTINGS],
  [READER_BT_UUID.CARD_SERVICE, READER_BT_UUID.CARD_DATA],
  [READER_BT_UUID.CARD_SERVICE, READER_BT_UUID.CARD_STATE],
] as const;

export class ReaderBtConnection {
  private readonly characteristics = new Map<
    string,
    BluetoothCharacteristicLike
  >();
  private closed = false;
  /** GATT allows one operation at a time. */
  private queue: Promise<void> = Promise.resolve();

  private constructor(private readonly server: BluetoothServerLike) {}

  /** Asks the user to pick a reader (must run in a user gesture) and connects. */
  static async request(
    callbacks: BluetoothCallbacks,
    options: { bluetooth?: BluetoothLike | null | undefined } = {}
  ): Promise<ReaderBtConnection> {
    const bluetooth =
      options.bluetooth === undefined ? getBluetooth() : options.bluetooth;
    if (!bluetooth) throw new BluetoothUnsupportedError();
    const device = await bluetooth.requestDevice({
      filters: [{ services: [READER_BT_UUID.SETTINGS_SERVICE] }],
      // Not advertised, so access has to be requested separately.
      optionalServices: [READER_BT_UUID.CARD_SERVICE],
    });
    if (!device.gatt) throw new Error('The reader offers no GATT connection');
    const server = await device.gatt.connect();
    const connection = new ReaderBtConnection(server);
    device.addEventListener('gattserverdisconnected', () => {
      const requested = connection.closed;
      connection.closed = true;
      callbacks.onClosed(
        requested
          ? null
          : new Error(`${device.name ?? 'Reader BT'} disconnected`)
      );
    });
    try {
      await connection.subscribe(callbacks);
    } catch (error) {
      await connection.close();
      throw error;
    }
    return connection;
  }

  private async subscribe(callbacks: BluetoothCallbacks): Promise<void> {
    // Services are looked up after each connection: firmware updates move them.
    for (const [serviceUuid, uuid] of SUBSCRIPTIONS) {
      const service = await this.server.getPrimaryService(serviceUuid);
      const characteristic = await service.getCharacteristic(uuid);
      characteristic.addEventListener('characteristicvaluechanged', () => {
        const { value } = characteristic;
        if (!value || this.closed) return;
        // Copied: the browser may reuse the buffer for the next notification.
        callbacks.onMessage(
          uuid,
          new Uint8Array(
            value.buffer,
            value.byteOffset,
            value.byteLength
          ).slice()
        );
      });
      await characteristic.startNotifications();
      this.characteristics.set(uuid, characteristic);
    }
  }

  write(characteristic: string, bytes: Uint8Array): Promise<void> {
    const operation = this.queue.then(async () => {
      const target = this.characteristics.get(characteristic);
      if (!target || this.closed) throw new Error('Reader BT is not connected');
      await target.writeValueWithResponse(bytes);
    });
    // A failed write is reported to its caller and must not block the next one.
    this.queue = operation.catch(() => undefined);
    return operation;
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.server.connected) this.server.disconnect();
  }
}
