import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  eposDocument,
  EposPrinterError,
  printEpos,
  printerOrigin,
} from '@/lib/printing/epos-printer';

const NAMESPACE = 'http://www.epson-pos.com/schemas/2011/03/epos-print';

describe('printerOrigin', () => {
  it.each([
    ['192.168.1.50', 'http://192.168.1.50'],
    ['  tiskarna.local ', 'http://tiskarna.local'],
    ['192.168.1.50:8080/', 'http://192.168.1.50:8080'],
    ['https://192.168.1.50', 'https://192.168.1.50'],
  ])('accepts %j', (address, origin) => {
    expect(printerOrigin(address)).toBe(origin);
  });

  it.each([
    '',
    '   ',
    'ftp://192.168.1.50',
    'javascript://x',
    'user:secret@192.168.1.50',
    '192.168.1.50/print?x=1',
    'http://',
    'my printer',
  ])('refuses %j', address => {
    expect(printerOrigin(address)).toBeNull();
  });
});

const parse = (xml: string) =>
  new DOMParser().parseFromString(xml, 'text/xml').documentElement;

describe('eposDocument', () => {
  it('sends the receipt as an image and cuts', () => {
    const root = parse(
      eposDocument(
        { width: 16, height: 2, data: Uint8Array.of(0x80, 0x40, 0, 0xff) },
        { cut: true }
      )
    );
    const [image, cut] = root.getElementsByTagNameNS(
      NAMESPACE,
      'epos-print'
    )[0]!.children;
    expect(image!.localName).toBe('image');
    expect(image!.getAttribute('width')).toBe('16');
    expect(image!.getAttribute('height')).toBe('2');
    expect(image!.textContent).toBe(btoa('\x80\x40\x00\xff'));
    expect(cut!.localName).toBe('cut');
  });

  it('splits an image higher than the printer takes', () => {
    const root = parse(
      eposDocument(
        { width: 8, height: 2401, data: new Uint8Array(2401) },
        { cut: false }
      )
    );
    const images = [...root.getElementsByTagNameNS(NAMESPACE, 'image')];
    expect(images.map(image => image.getAttribute('height'))).toEqual([
      '2400',
      '1',
    ]);
    expect(atob(images[1]!.textContent ?? '')).toHaveLength(1);
    expect(root.getElementsByTagNameNS(NAMESPACE, 'cut')).toHaveLength(0);
    expect(root.getElementsByTagNameNS(NAMESPACE, 'feed')).toHaveLength(1);
  });
});

describe('printEpos', () => {
  const fetchMock = vi.fn();
  beforeEach(() => vi.stubGlobal('fetch', fetchMock));
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  const answer = (attributes: string) =>
    new Response(
      `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><response ${attributes} xmlns="${NAMESPACE}"/></s:Body></s:Envelope>`
    );
  const codeOf = async () => {
    const error: unknown = await printEpos('http://192.168.1.50', '<x/>').catch(
      (cause: unknown) => cause
    );
    return error instanceof EposPrinterError ? error.code : error;
  };

  it('posts the document to the printer as a local request', async () => {
    fetchMock.mockResolvedValue(answer('success="true" code="" status="2"'));
    await printEpos('http://192.168.1.50', '<x/>');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://192.168.1.50/cgi-bin/epos/service.cgi?devid=local_printer&timeout=10000',
      expect.objectContaining({
        method: 'POST',
        body: '<x/>',
        credentials: 'omit',
        targetAddressSpace: 'local',
      })
    );
    fetchMock.mockResolvedValue(answer('success="1"'));
    await printEpos('http://127.0.0.1:8080', '<x/>');
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({
      targetAddressSpace: 'loopback',
    });
  });

  it('reports why the receipt was not printed', async () => {
    fetchMock.mockResolvedValueOnce(
      answer('success="false" code="EPTR_REC_EMPTY"')
    );
    expect(await codeOf()).toBe('EPTR_REC_EMPTY');
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    expect(await codeOf()).toBe('HTTP_404');
    fetchMock.mockResolvedValueOnce(new Response('<html/>'));
    expect(await codeOf()).toBe('BAD_RESPONSE');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await codeOf()).toBe('UNREACHABLE');
    fetchMock.mockRejectedValueOnce(new DOMException('late', 'TimeoutError'));
    expect(await codeOf()).toBe('TIMEOUT');
  });
});
