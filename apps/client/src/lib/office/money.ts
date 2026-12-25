/**
 * Money at the race office is handled in integer minor units of a
 * two-decimal currency (the server contract for `payment.record`). Parsing
 * works on the digit string, never on floats.
 */
export const MAX_AMOUNT_MINOR = 9_999_999_999;

const AMOUNT_PATTERN = /^(\d{1,8})(?:[.,](\d{1,2}))?$/;

/** "350", "350,5", "350.50" → 35000, 35050, 35050; null when invalid. */
export function parseMoneyToMinor(input: string): number | null {
  const text = input.replace(/\s/g, ''); // \s includes no-break spaces
  const match = AMOUNT_PATTERN.exec(text);
  if (!match) return null;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? '').padEnd(2, '0'));
  const minor = whole * 100 + fraction;
  return minor <= MAX_AMOUNT_MINOR ? minor : null;
}

/** Plain decimal text for an input field, e.g. 35050 → "350.50". */
export function minorToInput(minor: number): string {
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(minor);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function formatMinor(
  minor: number,
  currency: string,
  locale?: string
): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(minor / 100);
  } catch {
    // Unknown currency code: fall back to a neutral rendering.
    return `${minorToInput(minor)} ${currency}`;
  }
}
