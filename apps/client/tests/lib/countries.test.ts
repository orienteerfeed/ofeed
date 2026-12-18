import type { Country } from '@repo/shared';
import { describe, expect, it } from 'vitest';
import { getCountryOptions } from '@/lib/countries';

const countries = [
  { countryCode: 'DE', countryName: 'Germany' },
  { countryCode: 'CZ', countryName: 'Czech Republic' },
  { countryCode: 'XX', countryName: 'Unknownland' },
] as unknown as Country[];

describe('getCountryOptions', () => {
  it('localises names, falls back to the stored name and sorts', () => {
    expect(getCountryOptions(countries, 'en')).toEqual([
      { value: 'CZ', label: 'Czechia' },
      { value: 'DE', label: 'Germany' },
      { value: 'XX', label: 'Unknownland' },
    ]);
  });

  it('uses the requested locale', () => {
    const labels = getCountryOptions(countries, 'de').map(o => o.label);
    expect(labels).toContain('Deutschland');
    expect(labels).toContain('Tschechien');
  });
});
