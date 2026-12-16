import { describe, expect, it, vi } from 'vitest';

import {
  drawLines,
  escPosBitmap,
  escPosText,
  toBitmap,
  toPrinterAscii,
} from '@/lib/printing/escpos';
import { SerialPrinter } from '@/lib/printing/serial-printer';
import type { SerialPortLike } from '@/lib/sportident/web-serial';

const text = (bytes: Uint8Array) => String.fromCharCode(...bytes);

describe('ESC/POS text', () => {
  it('replaces accents and never passes control characters on', () => {
    expect(toPrinterAscii('Žluťoučký kůň Łódź Øst')).toBe(
      'Zlutoucky kun Lodz Ost'
    );
    expect(toPrinterAscii('–·')).toBe('--');
    // A name cannot carry a printer command.
    expect(toPrinterAscii('A\x1b@\x1dV\x00\n')).toBe('A?@?V??');
  });

  it('initializes, prints bold and large lines and cuts', () => {
    const bytes = escPosText(
      [
        { spans: [{ text: 'AB' }, { text: 'C', bold: true }] },
        { spans: [{ text: 'OK', bold: true }], large: true },
      ],
      { cut: true }
    );
    expect(text(bytes)).toBe(
      '\x1b@' +
        '\x1d!\x00\x1bE\x00AB\x1bE\x01C\n' +
        '\x1d!\x11\x1bE\x01OK\n' +
        '\x1dVB\x00'
    );
    expect(text(escPosText([], { cut: false }))).toBe('\x1b@\x1bd\x04');
  });
});

describe('ESC/POS graphics', () => {
  it('packs dark pixels, highest bit first', () => {
    const rgba = new Uint8ClampedArray(16 * 2 * 4).fill(255);
    for (const pixel of [0, 9, 31]) rgba.fill(0, pixel * 4, pixel * 4 + 3);
    expect([...toBitmap(rgba, 16, 2).data]).toEqual([0x80, 0x40, 0x00, 0x01]);
  });

  it('sends the image in bands of at most 128 rows', () => {
    const bitmap = {
      width: 576,
      height: 300,
      data: new Uint8Array(72 * 300).fill(0xff),
    };
    const bytes = escPosBitmap(bitmap, { cut: true });
    let at = 2;
    const rows: number[] = [];
    while (bytes[at] === 0x1d && bytes[at + 1] === 0x76) {
      expect([...bytes.subarray(at, at + 6)]).toEqual([
        0x1d, 0x76, 0x30, 0, 72, 0,
      ]);
      const height = (bytes[at + 6] ?? 0) + ((bytes[at + 7] ?? 0) << 8);
      rows.push(height);
      at += 8 + 72 * height;
    }
    expect(rows).toEqual([128, 128, 44]);
    expect([...bytes.subarray(at)]).toEqual([0x1d, 0x56, 66, 0]);
    expect(() =>
      escPosBitmap({ ...bitmap, height: 299 }, { cut: true })
    ).toThrow('wrong size');
  });

  it('draws each character in its own cell of the printer grid', () => {
    const fillText = vi.fn();
    const context = {
      fillRect: vi.fn(),
      fillText,
      getImageData: (_x: number, _y: number, w: number, h: number) => ({
        data: new Uint8ClampedArray(w * h * 4).fill(255),
      }),
    };
    const canvas = { width: 0, height: 0, getContext: () => context };
    const doc = { createElement: () => canvas } as unknown as Document;
    const bitmap = drawLines(
      [{ spans: [{ text: 'Áb' }] }, { spans: [{ text: 'OK' }], large: true }],
      384,
      doc
    );
    expect(bitmap).toMatchObject({ width: 384, height: 78 });
    expect(fillText.mock.calls).toEqual([
      ['Á', 6, 13],
      ['b', 18, 13],
      ['O', 12, 52],
      ['K', 36, 52],
    ]);
    canvas.getContext = () => null as never;
    expect(() => drawLines([], 384, doc)).toThrow('cannot draw');
  });
});

describe('SerialPrinter', () => {
  function fakePort(write: (chunk: Uint8Array) => void | Promise<void>) {
    const port = {
      readable: null,
      writable: new WritableStream<Uint8Array>({ write }),
      open: vi.fn(async () => undefined),
      close: vi.fn(async () => undefined),
    } satisfies SerialPortLike;
    return port;
  }

  it('prints receipts one after another and closes the port', async () => {
    const written: number[] = [];
    const port = fakePort(chunk => {
      written.push(...chunk);
    });
    const printer = await SerialPrinter.request(19200, {
      requestPort: async () => port,
    });
    expect(port.open).toHaveBeenCalledWith({ baudRate: 19200 });
    const first = printer.print(Uint8Array.of(1, 2));
    const second = printer.print(Uint8Array.of(3));
    await printer.close();
    await Promise.all([first, second]);
    expect(written).toEqual([1, 2, 3]);
    expect(port.close).toHaveBeenCalledTimes(1);
  });

  it('reports an unplugged printer for every receipt', async () => {
    const port = fakePort(() => {
      throw new Error('The device has been lost.');
    });
    const printer = await SerialPrinter.request(9600, {
      requestPort: async () => port,
    });
    await expect(printer.print(Uint8Array.of(1))).rejects.toThrow('lost');
    await expect(printer.print(Uint8Array.of(2))).rejects.toThrow('lost');
  });

  it('needs Web Serial', async () => {
    await expect(SerialPrinter.request(9600, null)).rejects.toThrow(
      'Web Serial'
    );
  });
});
