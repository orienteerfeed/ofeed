import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { expect, test, type Page } from '@playwright/test';

import { sampleReceipt } from '../src/pages/Event/Readout/sample-receipt';
import { managementGraphql } from './support/event-management-fixtures';
import { mockApi } from './support/mock-api';
import { EVENT_ID } from './support/organizer-fixtures';

/** What the fake devices below share with the test. */
interface DeviceWindow {
  insertCard: (cardNumber: number) => void;
  removeCard: () => void;
  printed: number[][];
  readAt: number;
  printedAt: number;
}

/** A Reader BT and a serial receipt printer, as the browser APIs show them. */
async function fakeDevices(page: Page) {
  await page.addInitScript(() => {
    const shared = window as unknown as DeviceWindow;
    const uuid = (short: string) =>
      `bd5100${short}-6aec-4628-a146-f3e95bc49e62`;
    const u16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
    const u32 = (value: number) => [
      ...u16(value & 0xffff),
      ...u16(value >>> 16),
    ];
    const characteristics = new Map<
      string,
      EventTarget & { value: DataView | null }
    >();
    const notify = (id: string, message: number, payload: number[]) => {
      const bytes = Uint8Array.of(
        ...u16(message),
        ...u16(payload.length),
        ...payload
      );
      const target = characteristics.get(uuid(id))!;
      target.value = new DataView(bytes.buffer);
      target.dispatchEvent(new Event('characteristicvaluechanged'));
    };
    let card = 0;
    const punch = (type: number, code: number, seconds: number) => [
      0,
      type,
      ...u16(code),
      ...u32(seconds * 1000),
    ];
    const onWrite = (message: number) => {
      if (message === 0x010c)
        notify('02', 0x010c, [...u16(5), 5, 0, 0, 0, 0, 0, 0, 0]);
      if (message === 0x1103) {
        notify('13', 0x1103, [
          ...u32(card),
          15,
          ...u16(3),
          ...punch(3, 1, 36_000),
          ...punch(7, 31, 36_185),
          ...punch(5, 2, 37_880),
          // Production data: measured battery 2980 mV, changed 2024-02-12.
          ...[0x10, 0x2b, 0xf8, 3, 0x36, 0, 0xa4, 0x0b, 0x18, 2, 12, 0x18, 2],
        ]);
      }
    };
    const server = {
      connected: true,
      connect: async () => server,
      disconnect: () => undefined,
      getPrimaryService: async () => ({
        getCharacteristic: async (id: string) => {
          const target = Object.assign(new EventTarget(), {
            value: null as DataView | null,
            startNotifications: async () => undefined,
            writeValueWithResponse: async (bytes: Uint8Array) => {
              const message = bytes[0]! | (bytes[1]! << 8);
              setTimeout(() => onWrite(message), 5);
            },
          });
          characteristics.set(id, target);
          return target;
        },
      }),
    };
    const device = Object.assign(new EventTarget(), {
      name: 'Reader BT 12345',
      gatt: server,
    });
    const define = (name: string, value: unknown) =>
      Object.defineProperty(navigator, name, { value, configurable: true });
    define('bluetooth', { requestDevice: async () => device });
    define('serial', {
      requestPort: async () => ({
        open: async () => undefined,
        close: async () => undefined,
        readable: null,
        writable: new WritableStream<Uint8Array>({
          write: chunk => {
            shared.printedAt = performance.now();
            shared.printed.push([...chunk]);
          },
        }),
      }),
    });
    shared.printed = [];
    shared.insertCard = cardNumber => {
      card = cardNumber;
      shared.readAt = performance.now();
      notify('12', 0x1101, [...u32(card), 1, ...u16(5)]);
    };
    shared.removeCard = () =>
      notify('12', 0x1101, [...u32(card), 0, ...u16(5)]);
  });
}

async function openReadout(page: Page, theme: 'light' | 'dark' = 'light') {
  await mockApi(page, {
    signedIn: true,
    theme,
    graphql: {
      ...managementGraphql,
      Event: {
        event: { ...managementGraphql.Event.event, dataSource: 'OFEED' },
      },
    },
  });
  /** Card number by command id, known once the sync delivered the readout. */
  const recorded = new Map<string, { card: string; battery: unknown }>();
  const root = new RegExp(`/rest/v1/operations/events/${EVENT_ID}/`);
  await page.route(root, async route => {
    const url = new URL(route.request().url());
    const reply = (data: unknown, status = 200) =>
      route.fulfill({
        status,
        contentType: 'application/json',
        body: JSON.stringify(
          status === 200 ? { results: { data } } : { message: 'Not found' }
        ),
      });
    if (url.pathname.endsWith('/commands')) {
      const { commands } = route.request().postDataJSON() as {
        commands: Array<{
          commandId: string;
          payload: { transponderId: string; evidence: { battery?: unknown } };
        }>;
      };
      for (const { commandId, payload } of commands) {
        recorded.set(commandId, {
          card: payload.transponderId,
          battery: payload.evidence.battery,
        });
      }
      return reply({
        outcomes: commands.map(({ commandId }) => ({
          commandId,
          status: 'APPLIED',
          serverSequence: recorded.size,
        })),
        serverSequence: recorded.size,
      });
    }
    if (url.pathname.endsWith('/changes'))
      return reply({ changes: [], nextCursor: 0, hasMore: false });
    const id = /readouts\/([^/]+)\/receipt$/.exec(url.pathname)?.[1];
    if (id === undefined) return reply([]);
    const readout = recorded.get(id);
    if (!readout) return reply(null, 404);
    return reply({
      ...sampleReceipt(),
      readoutId: id,
      commandId: id,
      transponderId: readout.card,
    });
  });
  await page.goto(`/events/${EVENT_ID}/manage/readout`);
  return recorded;
}

/** Rebuilds the printed image from the raster commands of one receipt. */
function rasterOf(bytes: number[]) {
  expect(bytes.slice(0, 2)).toEqual([0x1b, 0x40]);
  const rows: number[][] = [];
  let at = 2;
  while (bytes[at] === 0x1d && bytes[at + 1] === 0x76) {
    const stride = bytes[at + 4]! + (bytes[at + 5]! << 8);
    const height = bytes[at + 6]! + (bytes[at + 7]! << 8);
    for (let row = 0; row < height; row += 1) {
      const from = at + 8 + row * stride;
      rows.push(bytes.slice(from, from + stride));
    }
    at += 8 + stride * height;
  }
  expect(bytes.slice(at)).toEqual([0x1d, 0x56, 66, 0]);
  return rows;
}

for (const viewport of [
  { name: 'desktop', width: 1280, height: 900, theme: 'light' },
  { name: 'mobile', width: 390, height: 844, theme: 'dark' },
] as const) {
  test(`reads cards over Bluetooth and prints each at once (${viewport.name})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await fakeDevices(page);
    const recorded = await openReadout(page, viewport.theme);

    await page.getByLabel('Způsob tisku').click();
    await page
      .getByRole('option', { name: 'Přímo na pokladní tiskárnu' })
      .click();
    await page.getByRole('button', { name: 'Připojit tiskárnu' }).click();
    await expect(page.getByText('Připojena', { exact: true })).toBeVisible();
    await page.getByLabel('Tisknout mezičasy po vyčtení').click();
    await page.getByRole('button', { name: 'Připojit Reader BT' }).click();
    await expect(page.getByText(/Připraveno · Reader BT/)).toBeVisible();

    // The second card comes before the receipt of the first is printed.
    await page.evaluate(() => {
      const devices = window as unknown as DeviceWindow;
      devices.insertCard(8_123_456);
      setTimeout(() => {
        devices.removeCard();
        devices.insertCard(8_123_457);
      }, 60);
    });
    const printed = () =>
      page.evaluate(() => (window as unknown as DeviceWindow).printed);
    await expect.poll(async () => (await printed()).length).toBe(2);
    expect([...recorded.values()]).toEqual(
      ['si:8123456', 'si:8123457'].map(card => ({
        card,
        battery: { voltageMv: 2980, low: null, batteryDate: '2024-02-12' },
      }))
    );
    const delay = await page.evaluate(() => {
      const devices = window as unknown as DeviceWindow;
      return devices.printedAt - devices.readAt;
    });
    test
      .info()
      .annotations.push({ type: 'print delay ms', description: `${delay}` });
    expect(delay).toBeLessThan(3_000);

    const rows = rasterOf((await printed())[0]!);
    expect(rows[0]).toHaveLength(72);
    const png = await page.evaluate(image => {
      const canvas = document.createElement('canvas');
      canvas.width = image[0]!.length * 8;
      canvas.height = image.length;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#000';
      image.forEach((row, y) =>
        row.forEach((byte, index) => {
          for (let bit = 0; bit < 8; bit += 1)
            if (byte & (0x80 >> bit))
              context.fillRect(index * 8 + bit, y, 1, 1);
        })
      );
      return canvas.toDataURL('image/png').split(',')[1]!;
    }, rows);
    await test.info().attach('receipt.png', {
      body: Buffer.from(png, 'base64'),
      contentType: 'image/png',
    });

    await expect(page.getByText(/Čtu čip/)).toHaveCount(0);
    const receipt = page.getByTestId('readout-receipt');
    await expect(receipt.getByText('Půjčený čip')).toBeVisible();
    await expect(receipt.getByText('2,98 V – OK')).toBeVisible();
    await expect(receipt.getByText('2. místo z 14')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: test.info().outputPath(`readout-${viewport.name}.png`),
      fullPage: true,
    });
  });
}

/**
 * An ePOS-Print printer on its own origin: the browser makes the real
 * preflight and reads the real response.
 */
async function fakeNetworkPrinter() {
  const documents: string[] = [];
  const reply = { success: true, code: '' };
  const server = createServer((request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, If-Modified-Since, SOAPAction'
    );
    if (request.method === 'OPTIONS') {
      response.writeHead(204).end();
      return;
    }
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      if (reply.success) documents.push(Buffer.concat(chunks).toString('utf8'));
      response.setHeader('Content-Type', 'text/xml; charset=utf-8');
      response.end(
        `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><response success="${reply.success}" code="${reply.code}" status="2" xmlns="http://www.epson-pos.com/schemas/2011/03/epos-print"/></s:Body></s:Envelope>`
      );
    });
  });
  await new Promise<void>(resolve => {
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    address: `127.0.0.1:${(server.address() as AddressInfo).port}`,
    documents,
    reply,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close(error => (error ? reject(error) : resolve()));
      }),
  };
}

test('prints each card on a network printer', async ({ page }) => {
  const printer = await fakeNetworkPrinter();
  try {
    await fakeDevices(page);
    await openReadout(page);
    await page.getByLabel('Způsob tisku').click();
    await page
      .getByRole('option', { name: 'Na síťovou tiskárnu (Epson)' })
      .click();
    await page.getByLabel('Adresa tiskárny').fill(printer.address);

    Object.assign(printer.reply, { success: false, code: 'EPTR_REC_EMPTY' });
    await page.getByRole('button', { name: 'Zkušební tisk' }).click();
    await expect(page.getByText('V tiskárně došel papír.')).toBeVisible();
    await page.screenshot({
      path: test.info().outputPath('network-printer.png'),
      fullPage: true,
    });

    Object.assign(printer.reply, { success: true, code: '' });
    await page.getByRole('button', { name: 'Zkušební tisk' }).click();
    await expect.poll(() => printer.documents.length).toBe(1);
    await expect(page.getByText('V tiskárně došel papír.')).toHaveCount(0);

    await page.getByLabel('Tisknout mezičasy po vyčtení').click();
    await page.getByRole('button', { name: 'Připojit Reader BT' }).click();
    await expect(page.getByText(/Připraveno · Reader BT/)).toBeVisible();
    await page.evaluate(() =>
      (window as unknown as DeviceWindow).insertCard(8_123_456)
    );
    await expect.poll(() => printer.documents.length).toBe(2);

    const image =
      /<image width="576" height="(\d+)"[^>]*>([^<]+)<\/image><cut type="feed"\/>/.exec(
        printer.documents[1]!
      );
    const data = Buffer.from(image![2]!, 'base64');
    expect(data).toHaveLength(72 * Number(image![1]));
    expect(data.some(byte => byte !== 0)).toBe(true);
  } finally {
    await printer.close();
  }
});
