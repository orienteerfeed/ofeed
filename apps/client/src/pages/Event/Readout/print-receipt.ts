import { PAPER, type PaperWidth, type ReceiptLine } from './receipt-layout';

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ESCAPES[char] ?? char);
}

const LINE_MM = 3.4;
const LARGE_LINE_MM = 6.4;
const MARGIN_MM = 3;

/**
 * Self-contained HTML of the receipt for a browser print. The page gets the
 * exact height of the receipt, because CSS has no automatic page height: the
 * printer feeds only what is needed. A4 printers print a narrow column.
 */
export function receiptHtml(
  lines: readonly ReceiptLine[],
  paper: PaperWidth,
  title: string
): string {
  const { dots, columns } = PAPER[paper];
  const widthMm = dots / 8;
  // Monospace characters are 0.6 em wide; a little less keeps every column.
  const fontMm = (widthMm / columns / 0.605).toFixed(3);
  const height = lines.reduce(
    (sum, line) => sum + (line.large ? LARGE_LINE_MM : LINE_MM),
    2 * MARGIN_MM + 1
  );
  const body = lines
    .map(
      line =>
        `<div${line.large ? ' class="large"' : ''}>${line.spans
          .map(({ text, bold }) =>
            bold ? `<b>${escapeHtml(text)}</b>` : escapeHtml(text)
          )
          .join('')}</div>`
    )
    .join('\n');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
@page { size: ${paper}mm ${height.toFixed(1)}mm; margin: ${MARGIN_MM}mm ${(paper - widthMm) / 2}mm; }
body { margin: 0; width: ${widthMm}mm; color: #000; background: #fff; font: ${fontMm}mm/${LINE_MM}mm ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace; }
div { height: ${LINE_MM}mm; white-space: pre; overflow: hidden; }
.large { height: ${LARGE_LINE_MM}mm; font-size: 2em; line-height: ${LARGE_LINE_MM}mm; }
</style></head><body>
${body}
</body></html>`;
}

/**
 * Prints the receipt through a hidden iframe so the page stays usable. The
 * browser shows its print dialog; printing without a dialog needs a kiosk
 * setup (Chrome/Edge `--kiosk-printing` with the receipt printer as default).
 */
export function printReceipt(html: string, doc: Document = document): void {
  const frame = doc.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.position = 'fixed';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.style.right = '0';
  frame.style.bottom = '0';
  doc.body.appendChild(frame);
  const view = frame.contentWindow;
  const frameDoc = frame.contentDocument;
  if (!view || !frameDoc) {
    frame.remove();
    throw new Error('Receipt printing is not available in this browser.');
  }
  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();
  const cleanup = () => frame.remove();
  view.addEventListener('afterprint', cleanup, { once: true });
  // Some browsers never fire afterprint for iframes.
  window.setTimeout(cleanup, 60_000);
  view.focus();
  view.print();
}

export const AUTO_PRINT_STORAGE_KEY = 'ofeed.readout.autoPrint';

export function readAutoPrint(storage: Storage | undefined): boolean {
  try {
    return storage?.getItem(AUTO_PRINT_STORAGE_KEY) === '1';
  } catch {
    // Storage blocked (privacy mode): printing stays manual.
    return false;
  }
}

export function writeAutoPrint(
  storage: Storage | undefined,
  enabled: boolean
): void {
  try {
    storage?.setItem(AUTO_PRINT_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}
