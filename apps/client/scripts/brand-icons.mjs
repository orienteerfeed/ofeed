#!/usr/bin/env node
// Generates every raster and SVG export of the OFeed symbol: client favicons
// and PWA icons, board favicons, the email/QR logo and the brand assets in
// docs/brand/assets. Run from apps/client: node scripts/brand-icons.mjs
// Needs the Playwright Chromium browser (pnpm exec playwright install chromium).
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const repoDir = join(clientDir, '..', '..');
const clientPublic = join(clientDir, 'public');
const boardPublic = join(repoDir, 'apps', 'board', 'public');
const brandAssets = join(repoDir, 'docs', 'brand', 'assets');

// OF monogram on a 24-unit grid (keep in sync with BrandSymbol.tsx).
// Stroke 2.4, gap 1.8, sharp edges only: the O is two octagonal quarter bands,
// cuts sit on the x = 12 / y = 12 axes.
// ACCENT: outer band of the O. BODY: inner band + three F bars (9.6, 6.6, 3.6).
const ACCENT = 'M12 2.4H8.024L2.4 8.024V12H4.8V9.018L9.018 4.8H12Z';
const BODY =
  'M12 6.6H9.763L6.6 9.763V12H9V10.757L10.757 9H12ZM12 10.8H21.6V13.2H12ZM12 15H18.6V17.4H12ZM12 19.2H15.6V21.6H12Z';
/** The drawn shape spans 2.4–21.6 on both axes and is centred at (12, 12). */
const CONTENT = 19.2;

const INK = '#0E0F12';
const LIGHT_INK = '#F5F5F5';
const NIGHT = '#0C0D0F';
const SIGNAL = '#E5F645';
/** Darkened Signal for light backgrounds (index.css --symbol-accent, light). */
const SIGNAL_DARK = '#7F8F00';

const LIGHT = { body: INK, accent: SIGNAL_DARK };
const DARK = { body: LIGHT_INK, accent: SIGNAL };

const symbolSvg = ({ body, accent }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="2.4 2.4 19.2 19.2"><path fill="${accent}" d="${ACCENT}"/><path fill="${body}" d="${BODY}"/></svg>\n`;

/** Symbol centred in a square; `scale` is the drawn shape's share of the canvas. */
function iconSvg({ size, bg, colors, scale, radius = 0 }) {
  const s = (size * scale) / CONTENT;
  const t = size / 2 - 12 * s;
  const rect = bg
    ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${bg}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${rect}<g transform="translate(${t.toFixed(3)} ${t.toFixed(3)}) scale(${s.toFixed(5)})"><path fill="${colors.accent}" d="${ACCENT}"/><path fill="${colors.body}" d="${BODY}"/></g></svg>`;
}

/** ICO container with embedded PNG images (supported by all current browsers). */
function ico(images) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = 6 + images.length * 16;
  const entries = images.map(({ size, png }) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...images.map(i => i.png)]);
}

const write = (dir, name, data) => {
  const target = join(dir, name);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, data);
  console.log(`  ${target.slice(repoDir.length + 1)}`);
};

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const render = async (svg, size) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg}</body></html>`
    );
    return page.locator('svg').screenshot({ omitBackground: true });
  };

  // Any-purpose icons: dark rounded tile reads well on light and dark launchers.
  const tile = size =>
    iconSvg({
      size,
      bg: NIGHT,
      colors: DARK,
      scale: 0.56,
      radius: size * 0.22,
    });
  // Maskable: full-bleed background, symbol well inside the 80 % safe zone.
  const maskable = size =>
    iconSvg({ size, bg: NIGHT, colors: DARK, scale: 0.46 });
  // Apple touch icon: iOS applies its own mask, so no transparency or radius.
  const apple = size => iconSvg({ size, bg: NIGHT, colors: DARK, scale: 0.54 });
  // Transparent symbol for favicons, emails and the QR code centre.
  const bare = (size, colors, scale = 0.92) => iconSvg({ size, colors, scale });

  const faviconIco = async colors => {
    const images = [];
    for (const size of [16, 32, 48]) {
      images.push({ size, png: await render(bare(size, colors), size) });
    }
    return ico(images);
  };

  console.log('Writing OFeed symbol exports:');

  // Client
  write(clientPublic, 'favicon-light.svg', symbolSvg(LIGHT));
  write(clientPublic, 'favicon-dark.svg', symbolSvg(DARK));
  const lightIco = await faviconIco(LIGHT);
  write(clientPublic, 'favicon-light.ico', lightIco);
  write(clientPublic, 'favicon-dark.ico', await faviconIco(DARK));
  write(clientPublic, 'favicon.ico', lightIco);
  write(clientPublic, 'pwa-192x192.png', await render(tile(192), 192));
  const tile512 = await render(tile(512), 512);
  write(clientPublic, 'pwa-512x512.png', tile512);
  const maskable512 = await render(maskable(512), 512);
  write(clientPublic, 'pwa-maskable-512x512.png', maskable512);
  write(clientPublic, 'apple-touch-icon.png', await render(apple(180), 180));
  // Email header and QR code centre: light variant on transparent background.
  write(
    clientPublic,
    'images/logos/ofeed-symbol-light-192.png',
    await render(bare(192, LIGHT, 0.9), 192)
  );

  // Board
  write(boardPublic, 'favicon-light.svg', symbolSvg(LIGHT));
  write(boardPublic, 'favicon-dark.svg', symbolSvg(DARK));
  write(boardPublic, 'favicon.ico', lightIco);

  // Brand assets
  write(brandAssets, 'ofeed-symbol.svg', symbolSvg(LIGHT));
  write(brandAssets, 'ofeed-symbol-dark.svg', symbolSvg(DARK));
  write(brandAssets, 'ofeed-app-icon-512.png', tile512);
  write(brandAssets, 'ofeed-app-icon-maskable-512.png', maskable512);
} finally {
  await browser.close();
}
