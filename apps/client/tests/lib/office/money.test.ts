import { describe, expect, it } from 'vitest';

import {
  formatMinor,
  minorToInput,
  parseMoneyToMinor,
} from '@/lib/office/money';

describe('parseMoneyToMinor', () => {
  it('parses whole amounts and one or two decimals with dot or comma', () => {
    expect(parseMoneyToMinor('350')).toBe(35_000);
    expect(parseMoneyToMinor('350,5')).toBe(35_050);
    expect(parseMoneyToMinor('350.05')).toBe(35_005);
    expect(parseMoneyToMinor(' 1 200,00 ')).toBe(120_000);
    expect(parseMoneyToMinor('0')).toBe(0);
  });

  it('rejects negative, malformed and over-precise amounts', () => {
    expect(parseMoneyToMinor('')).toBeNull();
    expect(parseMoneyToMinor('-5')).toBeNull();
    expect(parseMoneyToMinor('1.234')).toBeNull();
    expect(parseMoneyToMinor('12a')).toBeNull();
    expect(parseMoneyToMinor('1e3')).toBeNull();
    expect(parseMoneyToMinor('123456789')).toBeNull();
  });

  it('avoids floating point rounding', () => {
    // 0.29 * 100 = 28.999999999999996 in floating point.
    expect(parseMoneyToMinor('0.29')).toBe(29);
    expect(parseMoneyToMinor('1.15')).toBe(115);
  });
});

describe('minorToInput / formatMinor', () => {
  it('renders minor units back to decimal text', () => {
    expect(minorToInput(35_050)).toBe('350.50');
    expect(minorToInput(5)).toBe('0.05');
    expect(minorToInput(-250)).toBe('-2.50');
  });

  it('formats a currency and falls back for unknown codes', () => {
    expect(formatMinor(35_050, 'EUR', 'en')).toBe('€350.50');
    expect(formatMinor(100, 'XYZ1', 'en')).toBe('1.00 XYZ1');
  });
});
