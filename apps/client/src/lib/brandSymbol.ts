/**
 * OFeed symbol geometry (OF monogram, 24-unit grid). Single source for the
 * client; apps/client/scripts/brand-icons.mjs and the server settlement PDF
 * keep copies, see docs/brand/README.md.
 */
export const BRAND_SYMBOL_ACCENT_PATH =
  'M12 2.4H8.024L2.4 8.024V12H4.8V9.018L9.018 4.8H12Z';
export const BRAND_SYMBOL_BODY_PATH =
  'M12 6.6H9.763L6.6 9.763V12H9V10.757L10.757 9H12ZM12 10.8H21.6V13.2H12ZM12 15H18.6V17.4H12ZM12 19.2H15.6V21.6H12Z';
/** viewBox cropped to the drawn shape (2.4–21.6 on both axes). */
export const BRAND_SYMBOL_VIEW_BOX = '2.4 2.4 19.2 19.2';

/** Light-variant colours (ink + darkened Signal), as in favicon-light.svg. */
const LIGHT_INK = '#0E0F12';
const LIGHT_ACCENT = '#7F8F00';

/**
 * Light symbol as an SVG data URL for raster contexts (QR code centre). The
 * full 24-unit viewBox keeps a one-stroke quiet zone around the shape.
 */
export function brandSymbolLightDataUrl(): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">` +
    `<path fill="${LIGHT_ACCENT}" d="${BRAND_SYMBOL_ACCENT_PATH}"/>` +
    `<path fill="${LIGHT_INK}" d="${BRAND_SYMBOL_BODY_PATH}"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
