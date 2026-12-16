import { describe, expect, it } from 'vitest';

import {
  applyClockOffset,
  formatDuration,
  HOUR_MS,
  resolveHalfDayTime,
  resolveTimeOfDay,
  truncateToPrecision,
} from './time.js';

const CEST = 2 * HOUR_MS;
const CET = HOUR_MS;
/** 2026-05-16 10:00:00 CEST. */
const REFERENCE = Date.UTC(2026, 4, 16, 8, 0, 0);
const hms = (h: number, m: number, s = 0): number => h * 3600 + m * 60 + s;

describe('resolveHalfDayTime', () => {
  it('uses the PM bit when it is known', () => {
    const result = resolveHalfDayTime(hms(1, 0), true, REFERENCE, CEST);
    expect(result.timeMs).toBe(Date.UTC(2026, 4, 16, 11, 0, 0)); // 13:00 CEST
    expect(result.ambiguous).toBe(false);
    expect(result.candidatesMs).toHaveLength(1);
  });

  it('flags ambiguity when the PM bit is unknown and both halves are plausible', () => {
    // 08:30 (1.5 h before the reference) and 20:30 (10.5 h after) are both in the window.
    const result = resolveHalfDayTime(hms(8, 30), null, REFERENCE, CEST);
    expect(result.ambiguous).toBe(true);
    expect(result.reason).toBe('HALF_DAY_UNKNOWN_PM');
    expect(result.timeMs).toBe(Date.UTC(2026, 4, 16, 6, 30, 0)); // closer candidate: 08:30
    expect(result.candidatesMs).toEqual([
      Date.UTC(2026, 4, 16, 6, 30, 0),
      Date.UTC(2026, 4, 16, 18, 30, 0),
    ]);
  });

  it('resolves without ambiguity when only one half is plausible', () => {
    // 11:00 vs. 23:00 the previous day (11 h before the reference → outside the window).
    const late = resolveHalfDayTime(hms(11, 0), null, REFERENCE, CEST);
    expect(late).toMatchObject({ timeMs: Date.UTC(2026, 4, 16, 9, 0, 0), ambiguous: false });
    // 07:00 is 3 h before the reference (window: 2 h) → 19:00 is used.
    const evening = resolveHalfDayTime(hms(7, 0), null, REFERENCE, CEST);
    expect(evening).toMatchObject({ timeMs: Date.UTC(2026, 4, 16, 17, 0, 0), ambiguous: false });
  });

  it('never returns a time more than 12 hours before the reference', () => {
    const result = resolveHalfDayTime(hms(1, 0), false, REFERENCE, CEST);
    expect(result.timeMs).toBe(Date.UTC(2026, 4, 15, 23, 0, 0)); // 01:00 CEST, 9 h before
    expect(result.ambiguous).toBe(true);
    expect(result.reason).toBe('OUTSIDE_EVENT_WINDOW');
  });

  it('rejects values outside the half day', () => {
    expect(() => resolveHalfDayTime(43_200, null, REFERENCE, CEST)).toThrow(RangeError);
    expect(() => resolveHalfDayTime(0xeeee, null, REFERENCE, CEST)).toThrow(RangeError);
    expect(() => resolveHalfDayTime(1.5, null, REFERENCE, CEST)).toThrow(RangeError);
  });
});

describe('resolveTimeOfDay', () => {
  /** Night event: zero time 2026-01-10 22:00 CET. */
  const zero = Date.UTC(2026, 0, 10, 21, 0, 0);

  it('rolls times after midnight to the next day', () => {
    expect(resolveTimeOfDay(hms(0, 30), zero, CET)).toEqual({
      timeMs: Date.UTC(2026, 0, 10, 23, 30, 0),
      rolledOver: true,
    });
  });

  it('keeps times within the tolerance before zero time on the same day', () => {
    expect(resolveTimeOfDay(hms(21, 0), zero, CET)).toEqual({
      timeMs: Date.UTC(2026, 0, 10, 20, 0, 0),
      rolledOver: false,
    });
  });

  it('uses a configurable tolerance (default 2 h)', () => {
    expect(resolveTimeOfDay(hms(19, 30), zero, CET).rolledOver).toBe(true);
    expect(resolveTimeOfDay(hms(19, 30), zero, CET, 3 * HOUR_MS)).toEqual({
      timeMs: Date.UTC(2026, 0, 10, 18, 30, 0),
      rolledOver: false,
    });
  });
});

describe('applyClockOffset', () => {
  it('adds the measured offset and passes null through', () => {
    expect(applyClockOffset(10_000, -200)).toBe(9_800);
    expect(applyClockOffset(null, 500)).toBeNull();
    expect(() => applyClockOffset(1.5, 0)).toThrow(RangeError);
  });
});

describe('truncateToPrecision', () => {
  it('truncates toward zero', () => {
    expect(truncateToPrecision(1_812_987, 1000)).toBe(1_812_000);
    expect(truncateToPrecision(1_812_987, 10)).toBe(1_812_980);
    expect(truncateToPrecision(-1_500, 1000)).toBe(-1_000);
    expect(Object.is(truncateToPrecision(-500, 1000), 0)).toBe(true);
    expect(() => truncateToPrecision(1, 0)).toThrow(RangeError);
  });
});

describe('formatDuration', () => {
  it.each([
    [0, 1000, '0:00'],
    [65_000, 1000, '1:05'],
    [65_999, 1000, '1:05'],
    [5_990, 100, '0:05.9'],
    [3_725_120, 10, '1:02:05.12'],
    [3_600_000, 1000, '1:00:00'],
    [61_007, 1, '1:01.007'],
    [-65_000, 1000, '-1:05'],
  ])('formatDuration(%i, %i) = %s', (ms, precision, expected) => {
    expect(formatDuration(ms, precision)).toBe(expected);
  });
});
