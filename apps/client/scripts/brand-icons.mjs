#!/usr/bin/env node
// Generates favicons and PWA icons from the OFeed symbol (docs/design/ofeed.pen,
// component "Symbol"). Run from apps/client: node scripts/brand-icons.mjs
// Needs the Playwright Chromium browser (pnpm exec playwright install chromium).
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

const RING =
  'M45.205 16.274q.795 2.183 1.128 4.481.36 2.484.166 4.986-.206 2.645-1.019 5.171-.838 2.599-2.271 4.923-1.433 2.324-3.38 4.239-1.891 1.861-4.162 3.232-2.149 1.298-4.53 2.091-2.203.734-4.51 1.004-2.307.269-4.62.063-2.5-.222-4.89-.989-2.527-.81-4.796-2.184-2.336-1.415-4.267-3.345-1.93-1.931-3.345-4.267-1.374-2.269-2.184-4.796-.767-2.39-.989-4.89-.206-2.313.063-4.62.27-2.307 1.004-4.51.793-2.381 2.091-4.53 1.371-2.271 3.232-4.162 1.915-1.947 4.239-3.38 2.324-1.433 4.923-2.271 2.526-.813 5.171-1.019 2.502-.194 4.986.166 2.298.333 4.481 1.128l-2.3 6.314q-1.532-.558-3.146-.792-1.744-.253-3.501-.116-1.857.144-3.63.715-1.825.588-3.457 1.595-1.632 1.006-2.976 2.373-1.307 1.328-2.269 2.922-.911 1.509-1.468 3.181-.516 1.547-.705 3.167-.189 1.619-.045 3.243.156 1.756.695 3.434.569 1.774 1.533 3.367.993 1.64 2.349 2.996 1.356 1.356 2.996 2.349 1.593.964 3.367 1.533 1.678.539 3.434.695 1.624.144 3.243-.045 1.62-.189 3.167-.705 1.672-.557 3.181-1.468 1.594-.962 2.922-2.269 1.367-1.344 2.373-2.976 1.007-1.632 1.595-3.457.571-1.773.715-3.63.137-1.757-.116-3.501-.234-1.614-.792-3.146z';
const SPLIT =
  'M38.329 2.088q3.233 1.63 5.793 4.19 2.56 2.56 4.19 5.793l-6 3.026q-1.145-2.269-2.942-4.067-1.798-1.797-4.067-2.942z';

const INK = '#0E0F12';
const PAPER = '#FCFCFC';
const NIGHT = '#0C0D0F';
const SIGNAL = '#E5F645';

/** Symbol centred in a square; `scale` is the symbol width share of the canvas. */
function iconSvg({ size, bg, ring, split, scale, radius = 0 }) {
  const w = 48.312;
  const s = (size * scale) / w;
  const tx = (size - w * s) / 2;
  const ty = (size - 48 * s) / 2;
  const rect = bg
    ? `<rect width="${size}" height="${size}" rx="${radius}" fill="${bg}"/>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${rect}<g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${s.toFixed(5)})"><path fill="${ring}" d="${RING}"/><path fill="${split}" d="${SPLIT}"/></g></svg>`;
}

const favicon = dark =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48.312 48"><path fill="${dark ? '#F5F5F5' : INK}" d="${RING}"/><path fill="${dark ? SIGNAL : INK}" d="${SPLIT}"/></svg>\n`;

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
      ring: '#F5F5F5',
      split: SIGNAL,
      scale: 0.58,
      radius: size * 0.22,
    });
  // Maskable: full-bleed background, symbol inside the 80 % safe zone.
  const maskable = size =>
    iconSvg({ size, bg: NIGHT, ring: '#F5F5F5', split: SIGNAL, scale: 0.5 });
  // Apple touch icon: iOS applies its own mask, so no transparency or radius.
  const apple = size =>
    iconSvg({ size, bg: NIGHT, ring: '#F5F5F5', split: SIGNAL, scale: 0.56 });
  const small = (size, dark) =>
    iconSvg({
      size,
      ring: dark ? '#F5F5F5' : INK,
      split: dark ? SIGNAL : INK,
      scale: 0.94,
    });

  const out = {
    'pwa-192x192.png': await render(tile(192), 192),
    'pwa-512x512.png': await render(tile(512), 512),
    'pwa-maskable-512x512.png': await render(maskable(512), 512),
    'apple-touch-icon.png': await render(apple(180), 180),
  };
  for (const [name, buffer] of Object.entries(out)) {
    writeFileSync(join(publicDir, name), buffer);
  }

  writeFileSync(join(publicDir, 'favicon-light.svg'), favicon(false));
  writeFileSync(join(publicDir, 'favicon-dark.svg'), favicon(true));
  for (const [name, dark] of [
    ['favicon-light.ico', false],
    ['favicon-dark.ico', true],
    ['favicon.ico', false],
  ]) {
    const images = [];
    for (const size of [16, 32, 48]) {
      images.push({ size, png: await render(small(size, dark), size) });
    }
    writeFileSync(join(publicDir, name), ico(images));
  }
  // PAPER is the manifest/theme background; exported for reference only.
  console.log(`Icons written to ${publicDir} (theme background ${PAPER}).`);
} finally {
  await browser.close();
}
