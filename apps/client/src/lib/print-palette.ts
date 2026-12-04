/**
 * Brand colours for print-only HTML opened in a separate window
 * (`window.open` + `document.write`). Those documents do not load
 * `src/index.css`, so the semantic CSS custom properties are unavailable.
 * The values are sRGB equivalents of the light-theme tokens in `index.css`
 * (Split design); keep them in sync when the tokens change.
 */
export const PRINT_PALETTE = {
  /** `--ink` */
  ink: '#0E0F12',
  /** `--ink-muted` */
  inkMuted: '#5A5E63',
  /** `--line` */
  line: '#E2E1DE',
  /** `--line-strong` */
  lineStrong: '#8F9298',
  /** `--surface`: table header rows and panels */
  surface: '#F4F3F1',
  /** `--sunk`: zebra rows */
  sunk: '#FAFAF9',
  /** `--raised`: paper */
  paper: '#FFFFFF',
  /** `--success` */
  success: '#1D7D3E',
  /** `--warning` */
  warning: '#9D6300',
  /** `--error` */
  error: '#D42325',
} as const;

/** Font stack for print popups; Archivo is used when installed locally. */
export const PRINT_FONT_FAMILY =
  "'Archivo', 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/**
 * Shared table/body CSS for print popups: ink text, surface header row and
 * line separators, matching the on-screen tables.
 */
export function buildPrintTableCss(): string {
  const p = PRINT_PALETTE;
  return [
    `body { font-family: ${PRINT_FONT_FAMILY}; color: ${p.ink}; background: ${p.paper}; padding: 24px; }`,
    `h1 { font-size: 20px; font-weight: 700; margin: 0 0 4px; }`,
    `p { font-size: 12px; color: ${p.inkMuted}; margin: 0 0 16px; }`,
    `table { width: 100%; border-collapse: collapse; font-size: 11px; font-variant-numeric: tabular-nums; }`,
    `th, td { border-bottom: 1px solid ${p.line}; padding: 6px 8px; text-align: left; vertical-align: top; }`,
    `th { background: ${p.surface}; font-weight: 600; color: ${p.ink}; }`,
    `tr:nth-child(even) td { background: ${p.sunk}; }`,
    `.muted { color: ${p.inkMuted}; }`,
  ].join('\n');
}
