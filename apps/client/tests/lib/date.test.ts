import { describe, expect, it } from 'vitest';
import {
  applyTimeToDate,
  formatDate,
  formatDateForInput,
  formatDateTime,
  formatDateTimeForInput,
  formatDateTimeSeconds,
  formatDateWithDay,
  formatDurationTime,
  formatSecondsToHhMm,
  formatSecondsToTime,
  formatStoredUtcTimeForInput,
  formatStoredUtcTimeForTimezone,
  formatTimestamp,
  formatTimeToHms,
  getLocaleKey,
  localTimeToUtcTimeForStorage,
  millisToMinutesAndSeconds,
  normalizeTimeInput,
  parseDate,
  secondsToHms,
} from '@/lib/date';

// Local-time Date so assertions do not depend on the machine time zone.
const local = new Date(2026, 4, 9, 7, 5, 3);

describe('getLocaleKey', () => {
  it.each([
    [undefined, 'cs'],
    ['cs-CZ', 'cs'],
    ['DE', 'de'],
    ['es-ES', 'es'],
    ['fr', 'fr'],
    ['ro-RO', 'ro'],
    ['sv-SE', 'sv'],
    ['en-US', 'enGB'],
    ['pl', 'enGB'],
  ])('maps %s to %s', (language, expected) => {
    expect(getLocaleKey(language)).toBe(expected);
  });
});

describe('parseDate', () => {
  it('accepts valid dates, ISO strings and timestamps', () => {
    expect(parseDate(local)).toBe(local);
    expect(parseDate('2026-05-09T10:00:00Z')?.toISOString()).toBe(
      '2026-05-09T10:00:00.000Z'
    );
    expect(parseDate(0)?.getTime()).toBe(0);
  });

  it('returns null for invalid input', () => {
    expect(parseDate(new Date('x'))).toBeNull();
    expect(parseDate('not a date')).toBeNull();
    expect(parseDate(Number.NaN)).toBeNull();
    expect(parseDate({} as unknown as string)).toBeNull();
  });
});

describe('date formatting', () => {
  it('formats with and without a locale', () => {
    expect(formatDate(local)).toBe('9. 5. 2026');
    expect(formatDate(local, 'cs')).toBe('9. 5. 2026');
    expect(formatDateTime(local)).toBe('09. 05. 2026 07:05');
    expect(formatDateTime(local, 'enGB')).toBe('09. 05. 2026 07:05');
    expect(formatDateTimeSeconds(local)).toBe('09. 05. 2026 07:05:03');
    expect(formatDateTimeSeconds(local, 'de')).toBe('09. 05. 2026 07:05:03');
    expect(formatDateWithDay(local, 'enGB')).toBe('Sat, 09. 05. 2026');
    expect(formatDateWithDay(local)).toContain('09. 05. 2026');
  });

  it('returns empty strings for invalid input', () => {
    expect(formatDate('x')).toBe('');
    expect(formatDateTime('x')).toBe('');
    expect(formatDateTimeSeconds('x')).toBe('');
    expect(formatDateWithDay('x')).toBe('');
    expect(formatDateForInput('x')).toBe('');
    expect(formatDateTimeForInput('x')).toBe('');
  });

  it('formats values for date inputs', () => {
    expect(formatDateForInput(local)).toBe('2026-05-09');
    expect(formatDateTimeForInput(local)).toBe('2026-05-09T07:05');
  });
});

describe('formatTimeToHms', () => {
  it('formats dates and normalises raw time strings', () => {
    expect(formatTimeToHms(local)).toBe('07:05:03');
    expect(formatTimeToHms('10:30')).toBe('10:30:00');
    expect(formatTimeToHms('garbage')).toBe('');
    expect(formatTimeToHms(Number.NaN)).toBe('');
  });

  it('optionally drops zero seconds', () => {
    expect(formatTimeToHms('10:30', { dropZeroSeconds: true })).toBe('10:30');
    expect(formatTimeToHms('10:30:15', { dropZeroSeconds: true })).toBe(
      '10:30:15'
    );
  });
});

describe('normalizeTimeInput', () => {
  it.each([
    [undefined, undefined],
    ['', undefined],
    ['   ', undefined],
    ['09:15:30', '09:15:30'],
    ['09:15', '09:15:00'],
    ['2026-05-09T08:30:00Z', '08:30:00'],
    ['09.05.2026 08:30', '08:30:00'],
    ['25:99', undefined],
    ['nonsense', undefined],
  ])('normalises %s', (input, expected) => {
    expect(normalizeTimeInput(input)).toBe(expected);
  });
});

describe('UTC storage helpers', () => {
  it('converts a local time to UTC for storage', () => {
    expect(
      localTimeToUtcTimeForStorage('10:00', '2026-05-09', 'Europe/Prague')
    ).toBe('08:00:00');
    expect(
      localTimeToUtcTimeForStorage(
        '10:00',
        new Date(Date.UTC(2026, 0, 15)),
        'Europe/Prague'
      )
    ).toBe('09:00:00');
  });

  it('returns undefined for invalid inputs', () => {
    expect(
      localTimeToUtcTimeForStorage('x', '2026-05-09', 'Europe/Prague')
    ).toBeUndefined();
    expect(
      localTimeToUtcTimeForStorage('10:00', 'not-a-date', 'Europe/Prague')
    ).toBeUndefined();
  });

  it('formats stored UTC times in a time zone', () => {
    expect(
      formatStoredUtcTimeForInput('08:00:00', '2026-05-09', 'Europe/Prague')
    ).toBe('10:00:00');
    expect(
      formatStoredUtcTimeForTimezone('08:00', '2026-05-09T00:00:00Z', 'UTC')
    ).toBe('08:00:00');
    expect(formatStoredUtcTimeForInput('x', '2026-05-09', 'UTC')).toBe('');
    expect(formatStoredUtcTimeForTimezone('08:00', 'x', 'UTC')).toBe('');
  });
});

describe('numeric formatting', () => {
  it('formatTimestamp accepts numbers and numeric strings', () => {
    const ms = Date.UTC(2026, 4, 9, 12);
    expect(formatTimestamp(ms, 'en-GB')).toBe('09/05/2026');
    expect(formatTimestamp(String(ms))).toMatch(/09\.\s?05\.\s?2026/);
    expect(formatTimestamp('abc')).toBe('');
  });

  it('formatDurationTime renders localized durations', () => {
    expect(formatDurationTime(3723, 'enGB')).toBe('1 hour 2 minutes 3 seconds');
    expect(formatDurationTime(60)).not.toBe('');
    expect(formatDurationTime(-1)).toBe('');
    expect(formatDurationTime(Number.POSITIVE_INFINITY)).toBe('');
  });

  it('formatSecondsToTime switches format at three hours', () => {
    expect(formatSecondsToTime(65)).toBe('1:05');
    expect(formatSecondsToTime(7200)).toBe('120:00');
    expect(formatSecondsToTime(3 * 3600 + 61)).toBe('03:01:01');
    expect(formatSecondsToTime(-5)).toBe('');
  });

  it('formatSecondsToHhMm can exceed 24 hours', () => {
    expect(formatSecondsToHhMm(90_000)).toBe('25:00');
    expect(formatSecondsToHhMm(Number.NaN)).toBe('');
  });

  it('millisToMinutesAndSeconds renders M:SS', () => {
    expect(millisToMinutesAndSeconds(125_000)).toBe('2:05');
    expect(millisToMinutesAndSeconds(-1)).toBe('');
  });

  it('secondsToHms supports both modes', () => {
    expect(secondsToHms(3725)).toBe('01:02:05');
    expect(secondsToHms(3725, 'hm')).toBe('1:02');
    expect(secondsToHms(-1)).toBe('');
  });
});

describe('applyTimeToDate', () => {
  it('applies a time without mutating the input', () => {
    const base = new Date(2026, 4, 9, 0, 0, 0);
    const result = applyTimeToDate(base, '13:45:10');
    expect(result.getHours()).toBe(13);
    expect(result.getMinutes()).toBe(45);
    expect(result.getSeconds()).toBe(10);
    expect(base.getHours()).toBe(0);
  });

  it('defaults non-numeric parts to zero', () => {
    const result = applyTimeToDate(new Date(2026, 4, 9, 5, 5, 5), 'x:y');
    expect([
      result.getHours(),
      result.getMinutes(),
      result.getSeconds(),
    ]).toEqual([0, 0, 0]);
  });
});
