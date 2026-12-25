import {
  POSITIVE_REACTION_KEYS,
  REACTION_KEYS,
  YOUTH_MAX_AGE,
  type ReactionKey,
  type ReactionNegativePolicy,
} from '@repo/shared';

export const REACTION_RETENTION_DAYS = 7;

type ClassAgeInfo = { name: string; maxAge: number | null };

// Orienteering youth class names such as D10, H14E, W16, M18, B12, G12.
const YOUTH_NAME = /^[DHWMBG]\s?(?:1[0-8]|[1-9])(?![0-9])/i;

/** A class is "youth" by `maxAge` when known, otherwise by its conventional name. */
export function isYouthClass(cls: ClassAgeInfo): boolean {
  if (cls.maxAge !== null) return cls.maxAge <= YOUTH_MAX_AGE;
  return YOUTH_NAME.test(cls.name.trim());
}

export function isPositiveOnly(policy: ReactionNegativePolicy, cls: ClassAgeInfo): boolean {
  if (policy === 'POSITIVE_ONLY') return true;
  if (policy === 'YOUTH_POSITIVE_ONLY') return isYouthClass(cls);
  return false;
}

export function allowedReactions(
  policy: ReactionNegativePolicy,
  cls: ClassAgeInfo,
): readonly ReactionKey[] {
  return isPositiveOnly(policy, cls) ? POSITIVE_REACTION_KEYS : REACTION_KEYS;
}

function zoneParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour'),
    minute: get('minute'),
    second: get('second'),
  };
}

/** Offset (ms) of `timeZone` from UTC at `instant`. */
function zoneOffsetMs(instant: Date, timeZone: string): number {
  const p = zoneParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** UTC instant of local 00:00 on the given calendar day in `timeZone` (DST-safe). */
function localMidnight(year: number, month: number, day: number, timeZone: string): Date {
  const naive = Date.UTC(year, month - 1, day);
  let guess = naive - zoneOffsetMs(new Date(naive), timeZone);
  // A second pass settles days where the offset changes between the guess and the result.
  guess = naive - zoneOffsetMs(new Date(guess), timeZone);
  return new Date(guess);
}

function safeTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

/**
 * Reactions stay open until the end of the event's local calendar day plus
 * `REACTION_RETENTION_DAYS` (ADR 0035). `Event` has no end date, so the start date is used.
 */
export function reactionWindowClosesAt(event: { date: Date; timezone: string }): Date {
  const timeZone = safeTimeZone(event.timezone);
  const local = zoneParts(event.date, timeZone);
  // Date.UTC normalizes day overflow, so month/year rollover is handled.
  const target = new Date(
    Date.UTC(local.year, local.month - 1, local.day + 1 + REACTION_RETENTION_DAYS),
  );
  return localMidnight(
    target.getUTCFullYear(),
    target.getUTCMonth() + 1,
    target.getUTCDate(),
    timeZone,
  );
}

export const isReactionWindowOpen = (
  event: { date: Date; timezone: string },
  now: Date = new Date(),
): boolean => now.getTime() < reactionWindowClosesAt(event).getTime();
