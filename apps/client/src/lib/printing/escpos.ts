/**
 * ESC/POS output for receipt printers (Epson TM-T20 family and compatible).
 *
 * Commands: ESC @ (initialize), ESC E (bold), GS ! (character size), GS v 0
 * (raster image), ESC d (feed lines) and GS V 66 (feed and cut), see
 * https://download4.epson.biz/sec_pubs/pos/reference_en/escpos/.
 */

export interface EscPosLine {
  spans: ReadonlyArray<{ text: string; bold?: boolean }>;
  large?: boolean;
}

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

/** Letters that have no decomposition into a base letter and an accent. */
const LETTERS: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  Æ: 'AE',
  œ: 'oe',
  Œ: 'OE',
  ø: 'o',
  Ø: 'O',
  đ: 'd',
  Đ: 'D',
  ł: 'l',
  Ł: 'L',
  '–': '-',
  '—': '-',
  '·': '-',
  '’': "'",
  '„': '"',
  '“': '"',
  '”': '"',
};

/**
 * Printable ASCII for the text mode: code pages with accents differ between
 * printers. One character stays one column where possible; control characters
 * never reach the printer, so data cannot contain printer commands.
 */
export function toPrinterAscii(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]/gu, char => LETTERS[char] ?? '?');
}

function concat(parts: ReadonlyArray<ArrayLike<number>>): Uint8Array {
  const bytes = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0)
  );
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return bytes;
}

/** Feeds the receipt out, with a cut for printers that have a cutter. */
const finish = (cut: boolean): number[] =>
  cut ? [GS, 0x56, 66, 0] : [ESC, 0x64, 4];

export function escPosText(
  lines: readonly EscPosLine[],
  options: { cut: boolean }
): Uint8Array {
  const parts: number[][] = [[ESC, 0x40]];
  for (const line of lines) {
    parts.push([GS, 0x21, line.large ? 0x11 : 0x00]);
    for (const span of line.spans) {
      parts.push([ESC, 0x45, span.bold ? 1 : 0]);
      parts.push(Array.from(toPrinterAscii(span.text), c => c.charCodeAt(0)));
    }
    parts.push([LF]);
  }
  parts.push(finish(options.cut));
  return concat(parts);
}

export interface Bitmap {
  /** Multiple of 8. */
  width: number;
  height: number;
  /** Rows of `width / 8` bytes, highest bit left, 1 = black. */
  data: Uint8Array;
}

/** Rows sent in one command; small bands suit printers with small buffers. */
const BAND_ROWS = 128;

export function escPosBitmap(
  bitmap: Bitmap,
  options: { cut: boolean }
): Uint8Array {
  const stride = bitmap.width / 8;
  if (
    !Number.isInteger(stride) ||
    bitmap.data.length !== stride * bitmap.height
  ) {
    throw new Error('The receipt image has a wrong size');
  }
  const parts: ArrayLike<number>[] = [[ESC, 0x40]];
  for (let row = 0; row < bitmap.height; row += BAND_ROWS) {
    const rows = Math.min(BAND_ROWS, bitmap.height - row);
    parts.push([GS, 0x76, 0x30, 0, stride & 0xff, stride >> 8, rows, 0]);
    parts.push(bitmap.data.subarray(row * stride, (row + rows) * stride));
  }
  parts.push(finish(options.cut));
  return concat(parts);
}

/** Converts RGBA pixels to black and white. */
export function toBitmap(
  rgba: ArrayLike<number>,
  width: number,
  height: number
): Bitmap {
  const stride = width / 8;
  const data = new Uint8Array(stride * height);
  for (let pixel = 0; pixel < width * height; pixel += 1) {
    const at = pixel * 4;
    const light =
      ((rgba[at] ?? 0) + (rgba[at + 1] ?? 0) + (rgba[at + 2] ?? 0)) / 3;
    if (light < 160) {
      const x = pixel % width;
      const index = Math.floor(pixel / width) * stride + (x >> 3);
      data[index] = (data[index] ?? 0) | (0x80 >> (x & 7));
    }
  }
  return { width, height, data };
}

const CELL_WIDTH = 12;
const CELL_HEIGHT = 26;

/** Draws the lines in the character grid of the printer, with all accents. */
export function drawLines(
  lines: readonly EscPosLine[],
  width: number,
  doc: Document = document
): Bitmap {
  const canvas = doc.createElement('canvas');
  const heightOf = (line: EscPosLine) => CELL_HEIGHT * (line.large ? 2 : 1);
  canvas.width = width;
  canvas.height = lines.reduce((sum, line) => sum + heightOf(line), 0);
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot draw the receipt');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  let top = 0;
  for (const line of lines) {
    const scale = line.large ? 2 : 1;
    let column = 0;
    for (const { text, bold } of line.spans) {
      context.font = `${bold ? 700 : 500} ${20 * scale}px ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace`;
      // Each character in its own cell: the font of the system may be wider.
      for (const char of text.normalize('NFC')) {
        context.fillText(
          char,
          (column + 0.5) * CELL_WIDTH * scale,
          top + heightOf(line) / 2
        );
        column += 1;
      }
    }
    top += heightOf(line);
  }
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return toBitmap(data, canvas.width, canvas.height);
}
