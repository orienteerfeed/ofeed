import { describe, expect, it } from 'vitest';
import { createValidations } from '@/lib/validation';

const v = createValidations({ t: key => key });

describe('createValidations', () => {
  it('required rejects empty values and blank strings', () => {
    expect(v.required('')).toBe('Validations.Required');
    expect(v.required('   ')).toBe('Validations.Required');
    expect(v.required(null)).toBe('Validations.Required');
    expect(v.required(0)).toBe('Validations.Required');
    expect(v.required('x')).toBeUndefined();
    expect(v.required(5)).toBeUndefined();
  });

  it('email accepts empty or valid addresses', () => {
    expect(v.email('')).toBeUndefined();
    expect(v.email('a@b.cz')).toBeUndefined();
    expect(v.email('nope')).toBe('Validations.Email');
  });

  it('requiredEmail combines required and email', () => {
    expect(v.requiredEmail('')).toBe('Validations.Required');
    expect(v.requiredEmail('nope')).toBe('Validations.Email');
    expect(v.requiredEmail('a@b.cz')).toBeUndefined();
  });

  it('url validates absolute URLs', () => {
    expect(v.url('')).toBeUndefined();
    expect(v.url('https://ofeed.example')).toBeUndefined();
    expect(v.url('not a url')).toBe('Validations.Url');
  });

  it('number and requiredNumber validate numeric input', () => {
    expect(v.number('')).toBeUndefined();
    expect(v.number('12')).toBeUndefined();
    expect(v.number('abc')).toBe('Validations.Number');
    expect(v.requiredNumber('')).toBe('Validations.Required');
    expect(v.requiredNumber('abc')).toBe('Validations.Number');
    expect(v.requiredNumber('3')).toBeUndefined();
  });

  it('minLength uses a dedicated key for a minimum of one', () => {
    expect(v.minLength(3)('')).toBeUndefined();
    expect(v.minLength(3)('ab')).toBe('Validations.MinLength');
    expect(v.minLength(1)('a')).toBeUndefined();
    expect(v.minLength(3)('abc')).toBeUndefined();
    // Only reachable for non-empty strings below the minimum
    expect(v.minLength(2)('a')).toBe('Validations.MinLength');
  });

  it('maxLength rejects long strings', () => {
    expect(v.maxLength(2)('')).toBeUndefined();
    expect(v.maxLength(2)('ab')).toBeUndefined();
    expect(v.maxLength(2)('abc')).toBe('Validations.MaxLength');
  });

  it('min and max check numeric bounds and skip null', () => {
    const nullish = null as unknown as number;
    expect(v.min(2)(nullish)).toBeUndefined();
    expect(v.min(2)(1)).toBe('Validations.Min');
    expect(v.min(2)(2)).toBeUndefined();
    expect(v.max(2)(nullish)).toBeUndefined();
    expect(v.max(2)(3)).toBe('Validations.Max');
    expect(v.max(2)(2)).toBeUndefined();
  });

  it('time and requiredTime validate H:M[:S]', () => {
    expect(v.time('')).toBeUndefined();
    expect(v.time('10:30')).toBeUndefined();
    expect(v.time('10:30:15')).toBeUndefined();
    expect(v.time('1030')).toBe('Validations.Time');
    expect(v.requiredTime('')).toBe('Validations.Required');
    expect(v.requiredTime('xx')).toBe('Validations.Time');
    expect(v.requiredTime('9:05')).toBeUndefined();
  });

  it('csosRegNum and requiredCsosRegNum validate ABC1234', () => {
    expect(v.csosRegNum('')).toBeUndefined();
    expect(v.csosRegNum('ABC1234')).toBeUndefined();
    expect(v.csosRegNum('abc1234')).toBe('Validations.RegNum');
    expect(v.requiredCsosRegNum('')).toBe('Validations.Required');
    expect(v.requiredCsosRegNum('X')).toBe('Validations.RegNum');
    expect(v.requiredCsosRegNum('ZBM8001')).toBeUndefined();
  });

  it('gps coordinates stay within range', () => {
    const nullish = null as unknown as number;
    expect(v.gpsLatitude(nullish)).toBeUndefined();
    expect(v.gpsLatitude(91)).toBe('Validations.Latitude');
    expect(v.gpsLatitude(-91)).toBe('Validations.Latitude');
    expect(v.gpsLatitude(50)).toBeUndefined();
    expect(v.gpsLongitude(nullish)).toBeUndefined();
    expect(v.gpsLongitude(181)).toBe('Validations.Longitude');
    expect(v.gpsLongitude(-181)).toBe('Validations.Longitude');
    expect(v.gpsLongitude(14)).toBeUndefined();
  });

  it('emails rejects invalid and duplicate addresses', () => {
    expect(v.emails('')).toBeUndefined();
    expect(v.emails('a@b.cz, c@d.cz; e@f.cz')).toBeUndefined();
    expect(v.emails('a@b.cz, nope')).toBe('Validations.EmailsContainNotEmail');
    expect(v.emails('a@b.cz a@b.cz')).toBe('Validations.EmailsUnique');
  });

  it('uniqueMinMaxEmails enforces the count with specific keys', () => {
    expect(v.uniqueMinMaxEmails(1, 1)('nope')).toBe(
      'Validations.EmailsContainNotEmail'
    );
    expect(v.uniqueMinMaxEmails(1, 1)('a@b.cz, c@d.cz')).toBe(
      'Validations.EmailsExactlyOne'
    );
    expect(v.uniqueMinMaxEmails(1, 2)('a@b.cz c@d.cz e@f.cz')).toBe(
      'Validations.EmailsMinOne'
    );
    expect(v.uniqueMinMaxEmails(2, 3)('a@b.cz')).toBe(
      'Validations.EmailsMinMax'
    );
    expect(v.uniqueMinMaxEmails(1, 2)('a@b.cz')).toBeUndefined();
  });

  it('file validations require a PDF when requested', () => {
    const pdf = new File(['x'], 'a.pdf', { type: 'application/pdf' });
    const png = new File(['x'], 'a.png', { type: 'image/png' });
    expect(v.fileRequired(null)).toBe('Validations.FileRequired');
    expect(v.fileRequired(png)).toBeUndefined();
    expect(v.fileRequiredPdf(null)).toBe('Validations.FileRequired');
    expect(v.fileRequiredPdf(png)).toBe('Validations.PdfOnly');
    expect(v.fileRequiredPdf(pdf)).toBeUndefined();
  });

  it('requiredArrayOfNumbers validates numeric arrays', () => {
    expect(v.requiredArrayOfNumbers(null as unknown as number[])).toBe(
      'Validations.Required'
    );
    expect(v.requiredArrayOfNumbers('12' as unknown as number[])).toBe(
      'Validations.Array'
    );
    expect(v.requiredArrayOfNumbers([1, 'x'] as unknown as number[])).toBe(
      'Validations.ArrayOfNumbers'
    );
    expect(v.requiredArrayOfNumbers([1, 2])).toBeUndefined();
  });
});
