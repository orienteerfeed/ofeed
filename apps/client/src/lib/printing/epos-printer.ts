/**
 * Epson receipt printers on the network: ePOS-Print XML over HTTP.
 *
 * The page talks to the printer itself; neither the OFeed server nor a helper
 * application is involved. Endpoint, request headers, elements and codes follow
 * the "ePOS-Print XML User's Manual" (Rev. AJ),
 * https://files.support.epson.com/pdf/pos/bulk/epos-print_xml_um_en_revaj.pdf.
 */
import type { Bitmap } from './escpos';

const EPOS_NAMESPACE = 'http://www.epson-pos.com/schemas/2011/03/epos-print';
const SOAP_NAMESPACE = 'http://schemas.xmlsoap.org/soap/envelope/';

/** The printer gives up after this time, e.g. while it is out of paper. */
const PRINTER_TIMEOUT_MS = 10_000;
/** Longer: the first request also waits for the consent of the operator. */
const REQUEST_TIMEOUT_MS = 30_000;
/** Highest black and white image the printers take in one element. */
const MAX_IMAGE_ROWS = 2400;

/** `UNREACHABLE`, `TIMEOUT`, `HTTP_<status>`, `BAD_RESPONSE` or a printer code. */
export class EposPrinterError extends Error {
  constructor(
    readonly code: string,
    options?: ErrorOptions
  ) {
    super(`The network printer failed: ${code}`, options);
    this.name = 'EposPrinterError';
  }
}

/**
 * Origin of the printer from what the operator typed: an IP address or a host
 * name, optionally with `http://` (default) or `https://`. Null when invalid.
 */
export function printerOrigin(address: string): string | null {
  const text = address.trim();
  if (text === '') return null;
  let url: URL;
  try {
    url = new URL(
      /^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `http://${text}`
    );
  } catch {
    return null;
  }
  const plain =
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.username === '' &&
    url.password === '' &&
    url.pathname === '/' &&
    url.search === '' &&
    url.hash === '';
  return plain ? url.origin : null;
}

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** Print document with the receipt as an image, so it keeps all accents. */
export function eposDocument(
  bitmap: Bitmap,
  options: { cut: boolean }
): string {
  const stride = bitmap.width / 8;
  const images: string[] = [];
  for (let row = 0; row < bitmap.height; row += MAX_IMAGE_ROWS) {
    const rows = Math.min(MAX_IMAGE_ROWS, bitmap.height - row);
    const data = bitmap.data.subarray(row * stride, (row + rows) * stride);
    images.push(
      `<image width="${bitmap.width}" height="${rows}" color="color_1" mode="mono">${toBase64(data)}</image>`
    );
  }
  return (
    `<?xml version="1.0" encoding="utf-8"?>` +
    `<s:Envelope xmlns:s="${SOAP_NAMESPACE}"><s:Body>` +
    `<epos-print xmlns="${EPOS_NAMESPACE}">${images.join('')}` +
    (options.cut ? '<cut type="feed"/>' : '<feed line="4"/>') +
    `</epos-print></s:Body></s:Envelope>`
  );
}

/**
 * Local Network Access of Chrome and Edge: names the request as local, so a
 * page on HTTPS may call a printer on HTTP after the operator allowed it. Other
 * browsers ignore the option. Not in the DOM types yet.
 * https://developer.chrome.com/blog/local-network-access
 */
interface LocalRequestInit extends RequestInit {
  targetAddressSpace: 'local' | 'loopback';
}

const isLoopback = (origin: string) =>
  /^(localhost|127(\.\d+){3}|\[::1\])$/.test(new URL(origin).hostname);

/** Prints one document; resolves when the printer reports it as printed. */
export async function printEpos(
  origin: string,
  document: string
): Promise<void> {
  const init: LocalRequestInit = {
    method: 'POST',
    // Exactly the headers of the manual: the printer has to allow each of them.
    headers: {
      'Content-Type': 'text/xml; charset=utf-8',
      'If-Modified-Since': 'Thu, 01 Jan 1970 00:00:00 GMT',
      SOAPAction: '""',
    },
    body: document,
    credentials: 'omit',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    targetAddressSpace: isLoopback(origin) ? 'loopback' : 'local',
  };
  let status: number;
  let body: string;
  try {
    const response = await fetch(
      `${origin}/cgi-bin/epos/service.cgi?devid=local_printer&timeout=${PRINTER_TIMEOUT_MS}`,
      init
    );
    status = response.status;
    body = await response.text();
  } catch (cause) {
    const timedOut =
      cause instanceof DOMException && cause.name === 'TimeoutError';
    throw new EposPrinterError(timedOut ? 'TIMEOUT' : 'UNREACHABLE', { cause });
  }
  if (status !== 200) throw new EposPrinterError(`HTTP_${status}`);
  const result = new DOMParser()
    .parseFromString(body, 'text/xml')
    .getElementsByTagNameNS(EPOS_NAMESPACE, 'response')[0];
  if (!result) throw new EposPrinterError('BAD_RESPONSE');
  const success = result.getAttribute('success');
  if (success !== 'true' && success !== '1') {
    throw new EposPrinterError(result.getAttribute('code') || 'BAD_RESPONSE');
  }
}
