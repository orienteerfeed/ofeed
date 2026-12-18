import { format, isValid, parse } from 'date-fns';

/** Value contracts of the app date pickers mirror the native input strings. */
export const DATE_VALUE_FORMAT = 'yyyy-MM-dd';
export const MONTH_VALUE_FORMAT = 'yyyy-MM';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;
const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;

export type TimeParts = { hours: number; minutes: number; seconds: number };

/** "YYYY-MM-DD" -> local Date (undefined when empty or invalid). */
export function parseDateValue(value: string | undefined): Date | undefined {
  if (!value || !DATE_RE.test(value)) return undefined;
  const date = parse(value, DATE_VALUE_FORMAT, new Date());
  return isValid(date) ? date : undefined;
}

export function toDateValue(date: Date): string {
  return format(date, DATE_VALUE_FORMAT);
}

/** "YYYY-MM" -> Date at the first of the month. */
export function parseMonthValue(value: string | undefined): Date | undefined {
  if (!value || !MONTH_RE.test(value)) return undefined;
  const date = parse(value, MONTH_VALUE_FORMAT, new Date());
  return isValid(date) ? date : undefined;
}

export function toMonthValue(date: Date): string {
  return format(date, MONTH_VALUE_FORMAT);
}

/** "HH:mm" or "HH:mm:ss" -> parts, undefined when malformed or out of range. */
export function parseTimeValue(
  value: string | undefined
): TimeParts | undefined {
  if (!value) return undefined;
  const match = TIME_RE.exec(value);
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = match[3] === undefined ? 0 : Number(match[3]);
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
  return { hours, minutes, seconds };
}

const pad = (n: number): string => n.toString().padStart(2, '0');

export function toTimeValue(parts: TimeParts, withSeconds: boolean): string {
  const base = `${pad(parts.hours)}:${pad(parts.minutes)}`;
  return withSeconds ? `${base}:${pad(parts.seconds)}` : base;
}

/** Native `step` semantics: seconds are editable when step < 60. */
export function stepUsesSeconds(step: number | string | undefined): boolean {
  if (step === undefined || step === '') return false;
  const n = Number(step);
  return Number.isFinite(n) && n > 0 && n < 60;
}

/** "YYYY-MM-DDTHH:mm" -> date and time halves (either may be empty). */
export function splitDateTimeValue(value: string | undefined): {
  date: string;
  time: string;
} {
  if (!value) return { date: '', time: '' };
  const [date = '', time = ''] = value.split('T');
  return { date, time };
}

export function joinDateTimeValue(date: string, time: string): string {
  if (!date) return '';
  return `${date}T${time || '00:00'}`;
}

/**
 * Normalises typed digits to a time value, e.g. "9" -> "09:00", "930" ->
 * "09:30", "9:5" -> "09:05". Returns undefined for impossible times.
 */
export function normalizeTypedTime(
  draft: string,
  withSeconds: boolean
): string | undefined {
  const trimmed = draft.trim();
  if (!trimmed) return undefined;
  let hh: string;
  let mm = '00';
  let ss = '00';
  if (trimmed.includes(':')) {
    const [h = '', m = '', s = ''] = trimmed.split(':');
    hh = h;
    mm = m || '00';
    ss = s || '00';
  } else {
    const digits = trimmed.replace(/\D/g, '');
    if (digits.length <= 2) hh = digits;
    else if (digits.length === 3) {
      hh = digits.slice(0, 1);
      mm = digits.slice(1);
    } else {
      hh = digits.slice(0, 2);
      mm = digits.slice(2, 4);
      ss = digits.slice(4, 6) || '00';
    }
  }
  if (![hh, mm, ss].every(part => /^\d{1,2}$/.test(part))) return undefined;
  const parts = parseTimeValue(
    `${hh.padStart(2, '0')}:${mm.padStart(2, '0')}:${ss.padStart(2, '0')}`
  );
  return parts ? toTimeValue(parts, withSeconds) : undefined;
}

/** Day bounds for the calendar from min/max value strings (date or datetime). */
export function parseBound(value: string | undefined): Date | undefined {
  return parseDateValue(splitDateTimeValue(value).date);
}
