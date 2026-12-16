/**
 * Time normalization and duration arithmetic in integer milliseconds.
 *
 * Assumptions:
 * - `timezoneOffsetMs` is local time minus UTC (CET = +3_600_000, CEST = +7_200_000) and is
 *   constant for the whole event. A DST change during the event is not handled; pass the
 *   offset valid at the event's zero time.
 * - SPORTident cards store punch times as seconds within a 12-hour half day (0..43199).
 *   Newer cards additionally store an AM/PM bit (and day of week, which is not used here:
 *   the reference instant resolves the day). `0xEEEE` means "no time"; callers must map it
 *   to `timeMs: null` before calling these helpers.
 * - All results are integer epoch milliseconds; floating point is never used for official
 *   durations.
 */

import { assertNullableSafeInteger, assertPositiveInteger, assertSafeInteger } from './internal.js';

export const SECOND_MS = 1000;
export const HOUR_MS = 3_600_000;
export const HALF_DAY_MS = 43_200_000;
export const DAY_MS = 86_400_000;
/** SPORTident marker for "punch has no time". */
export const SI_NO_TIME_RAW = 0xeeee;

/** Default tolerance before zero time within which a time is still the same day. */
export const DEFAULT_ROLLOVER_TOLERANCE_MS = 2 * HOUR_MS;

function floorDiv(value: number, divisor: number): number {
  return Math.floor(value / divisor);
}

export type HalfDayAmbiguity =
  /** PM bit unknown and both AM and PM candidates fall inside the event window. */
  | 'HALF_DAY_UNKNOWN_PM'
  /** No candidate falls inside the event window; the closest one was used. */
  | 'OUTSIDE_EVENT_WINDOW';

export interface HalfDayResolution {
  readonly timeMs: number;
  readonly ambiguous: boolean;
  readonly reason: HalfDayAmbiguity | null;
  /** Every candidate in `[reference - 12 h, reference + 12 h)`, ascending. */
  readonly candidatesMs: readonly number[];
}

export interface HalfDayOptions {
  /** How long before the reference a time is still plausible (default 2 h). */
  readonly windowBeforeMs?: number;
  /** How long after the reference a time is still plausible (default 12 h). */
  readonly windowAfterMs?: number;
}

/**
 * Resolves an SI 12-hour time to an epoch instant near `referenceEpochMs` (usually the
 * event zero time or the readout time minus a few hours).
 *
 * Candidates are restricted to `[reference - 12 h, reference + 12 h)`, i.e. never more than
 * 12 h before the reference. With a known PM bit there is exactly one candidate. With an
 * unknown PM bit (`null`, older cards) there are two, 12 h apart:
 * - the candidates inside the event window `[reference - windowBefore, reference + windowAfter]`
 *   are plausible; if exactly one is plausible it is used;
 * - if both are plausible the closer one is used (ties prefer the later) and the result is
 *   flagged `HALF_DAY_UNKNOWN_PM` so an operator can confirm it;
 * - if none is plausible the closest one is used and flagged `OUTSIDE_EVENT_WINDOW`.
 * A known-PM candidate outside the event window is also flagged `OUTSIDE_EVENT_WINDOW`.
 */
export function resolveHalfDayTime(
  secondsOfHalfDay: number,
  pmBit: boolean | null,
  referenceEpochMs: number,
  timezoneOffsetMs: number,
  options: HalfDayOptions = {}
): HalfDayResolution {
  assertSafeInteger('secondsOfHalfDay', secondsOfHalfDay);
  if (secondsOfHalfDay < 0 || secondsOfHalfDay >= HALF_DAY_MS / SECOND_MS) {
    throw new RangeError(`secondsOfHalfDay must be within 0..43199 (got ${secondsOfHalfDay})`);
  }
  assertSafeInteger('referenceEpochMs', referenceEpochMs);
  assertSafeInteger('timezoneOffsetMs', timezoneOffsetMs);
  const windowBeforeMs = options.windowBeforeMs ?? DEFAULT_ROLLOVER_TOLERANCE_MS;
  const windowAfterMs = options.windowAfterMs ?? HALF_DAY_MS;
  assertSafeInteger('windowBeforeMs', windowBeforeMs);
  assertSafeInteger('windowAfterMs', windowAfterMs);

  const localReference = referenceEpochMs + timezoneOffsetMs;
  const localDayStart = floorDiv(localReference, DAY_MS) * DAY_MS;
  const candidatesMs: number[] = [];
  for (let halfDay = -2; halfDay <= 3; halfDay += 1) {
    const isPm = ((halfDay % 2) + 2) % 2 === 1;
    if (pmBit !== null && isPm !== pmBit) continue;
    const local = localDayStart + halfDay * HALF_DAY_MS + secondsOfHalfDay * SECOND_MS;
    const epoch = local - timezoneOffsetMs;
    if (epoch >= referenceEpochMs - HALF_DAY_MS && epoch < referenceEpochMs + HALF_DAY_MS) {
      candidatesMs.push(epoch);
    }
  }

  const inWindow = (t: number): boolean =>
    t >= referenceEpochMs - windowBeforeMs && t <= referenceEpochMs + windowAfterMs;
  const closest = (values: readonly number[]): number => {
    let best: number | null = null;
    for (const value of values) {
      if (best === null) {
        best = value;
        continue;
      }
      const distance = Math.abs(value - referenceEpochMs);
      const bestDistance = Math.abs(best - referenceEpochMs);
      if (distance < bestDistance || (distance === bestDistance && value > best)) best = value;
    }
    if (best === null) throw new Error('resolveHalfDayTime: no candidate (internal error)');
    return best;
  };

  const plausible = candidatesMs.filter(inWindow);
  if (plausible.length === 1) {
    return { timeMs: closest(plausible), ambiguous: false, reason: null, candidatesMs };
  }
  if (plausible.length > 1) {
    return {
      timeMs: closest(plausible),
      ambiguous: true,
      reason: 'HALF_DAY_UNKNOWN_PM',
      candidatesMs,
    };
  }
  return {
    timeMs: closest(candidatesMs),
    ambiguous: true,
    reason: 'OUTSIDE_EVENT_WINDOW',
    candidatesMs,
  };
}

export interface TimeOfDayResolution {
  readonly timeMs: number;
  /** True when the time was moved to the day after the zero time's day. */
  readonly rolledOver: boolean;
}

/**
 * Resolves a 24-hour local time of day (0..86399 s) against the event zero time.
 * The time is placed on the zero time's local day; when it is earlier than
 * `zeroTime - rolloverToleranceMs` it is assumed to be after midnight and moved to the
 * next day (e.g. zero 22:00, punch 00:30 → next day 00:30). The tolerance allows early
 * pre-start activity (clear/check) before zero time.
 */
export function resolveTimeOfDay(
  secondsOfDay: number,
  zeroTimeMs: number,
  tzOffsetMs: number,
  rolloverToleranceMs: number = DEFAULT_ROLLOVER_TOLERANCE_MS
): TimeOfDayResolution {
  assertSafeInteger('secondsOfDay', secondsOfDay);
  if (secondsOfDay < 0 || secondsOfDay >= DAY_MS / SECOND_MS) {
    throw new RangeError(`secondsOfDay must be within 0..86399 (got ${secondsOfDay})`);
  }
  assertSafeInteger('zeroTimeMs', zeroTimeMs);
  assertSafeInteger('tzOffsetMs', tzOffsetMs);
  assertSafeInteger('rolloverToleranceMs', rolloverToleranceMs);
  const localZero = zeroTimeMs + tzOffsetMs;
  const localDayStart = floorDiv(localZero, DAY_MS) * DAY_MS;
  let local = localDayStart + secondsOfDay * SECOND_MS;
  let rolledOver = false;
  if (local < localZero - rolloverToleranceMs) {
    local += DAY_MS;
    rolledOver = true;
  }
  return { timeMs: local - tzOffsetMs, rolledOver };
}

/**
 * Corrects a device timestamp by the measured clock offset of that device.
 * `offsetMs` is `trueTime - deviceTime` (positive when the device clock is behind).
 * `null` (no time) passes through unchanged.
 */
export function applyClockOffset(timeMs: number | null, offsetMs: number): number | null {
  assertNullableSafeInteger('timeMs', timeMs);
  assertSafeInteger('offsetMs', offsetMs);
  return timeMs === null ? null : timeMs + offsetMs;
}

/** Truncates a duration toward zero to a multiple of `precisionMs` (CZ 21.9: whole seconds). */
export function truncateToPrecision(durationMs: number, precisionMs: number): number {
  assertSafeInteger('durationMs', durationMs);
  assertPositiveInteger('precisionMs', precisionMs);
  const truncated = durationMs - (durationMs % precisionMs);
  // Normalise -0 to 0 so results compare and serialise predictably.
  return truncated === 0 ? 0 : truncated;
}

function fractionDigits(precisionMs: number): number {
  if (precisionMs % 1000 === 0) return 0;
  if (precisionMs % 100 === 0) return 1;
  if (precisionMs % 10 === 0) return 2;
  return 3;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Formats a duration as `m:ss` (below one hour) or `h:mm:ss`, truncated to `precisionMs`,
 * with tenths/hundredths/thousandths when the precision is finer than a second.
 * Examples: `formatDuration(65_000, 1000)` → `1:05`; `formatDuration(3_725_120, 10)` →
 * `1:02:05.12`. Negative durations get a leading `-`.
 */
export function formatDuration(ms: number, precisionMs: number): string {
  const truncated = truncateToPrecision(ms, precisionMs);
  const sign = truncated < 0 ? '-' : '';
  const absolute = Math.abs(truncated);
  const totalSeconds = Math.floor(absolute / SECOND_MS);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const digits = fractionDigits(precisionMs);
  const fraction =
    digits > 0
      ? `.${String(absolute % SECOND_MS)
          .padStart(3, '0')
          .slice(0, digits)}`
      : '';
  return hours > 0
    ? `${sign}${hours}:${pad2(minutes)}:${pad2(seconds)}${fraction}`
    : `${sign}${minutes}:${pad2(seconds)}${fraction}`;
}
