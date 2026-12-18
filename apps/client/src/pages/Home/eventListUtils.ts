import { formatTimeToHms } from '@/lib/date';
import type { EventFilter } from '@/types/event';
import { convertGraphQLEventToHomeEvent, type EventsData } from './eventsGql';
import type { HomeEventListItem } from './types';

export type EventListViewMode = 'card' | 'list' | 'map';

export const VIEW_MODE_KEY = 'homeEventsViewMode';
export const DEFAULT_VIEW_MODE: Exclude<EventListViewMode, 'map'> = 'card';

export function isEventListViewMode(
  value: string | null
): value is EventListViewMode {
  return value === 'card' || value === 'list' || value === 'map';
}

export function resolveInitialViewMode(
  mapViewEnabled: boolean
): EventListViewMode {
  try {
    const stored = localStorage.getItem(VIEW_MODE_KEY);

    if (isEventListViewMode(stored)) {
      if (!mapViewEnabled && stored === 'map') {
        return DEFAULT_VIEW_MODE;
      }

      return stored;
    }
  } catch {
    // ignore storage errors
  }

  return DEFAULT_VIEW_MODE;
}

export function mapFilterToGraphQL(filter: EventFilter): string | null {
  switch (filter) {
    case 'ongoing':
      return 'TODAY';
    case 'upcoming':
      return 'UPCOMING';
    case 'recent':
      return 'RECENT';
    case 'all':
    default:
      return null;
  }
}

export function mapGraphQLEventsToHomeEvents(
  events: EventsData['events'] | undefined
): HomeEventListItem[] {
  return (
    events?.edges.map(edge => convertGraphQLEventToHomeEvent(edge.node)) ?? []
  );
}

export function mergeUniqueEvents(
  events: readonly HomeEventListItem[]
): HomeEventListItem[] {
  return events.filter(
    (event, index, self) =>
      self.findIndex(entry => entry.id === event.id) === index
  );
}

export function appendUniqueEvents(
  currentEvents: HomeEventListItem[],
  nextEvents: readonly HomeEventListItem[]
): HomeEventListItem[] {
  const existingIds = new Set(currentEvents.map(event => event.id));
  const uniqueNextEvents = nextEvents.filter(
    event => !existingIds.has(event.id)
  );

  return uniqueNextEvents.length === 0
    ? currentEvents
    : [...currentEvents, ...uniqueNextEvents];
}

export function getEventLocationLabel(event: HomeEventListItem): string {
  return (
    [event.location, event.country?.countryName].filter(Boolean).join(', ') ||
    '—'
  );
}

/** Local start time ("10:15"), or an empty string when the event has none. */
export function getEventStartTime(event: HomeEventListItem): string {
  return event.zeroTime
    ? formatTimeToHms(event.zeroTime, { dropZeroSeconds: true })
    : '';
}

export interface EventDateParts {
  /** Two-digit day of month, e.g. `07`. */
  day: string;
  /** Short weekday, e.g. `so` / `Sat`. */
  weekday: string;
  /** Standalone month name, e.g. `prosinec`. */
  month: string;
  /** Month and year heading, e.g. `prosinec 2026`. */
  monthYear: string;
  /** Short numeric date, e.g. `7. 12.` (cs) or `07/12` (en). */
  short: string;
  /** Stable month key for grouping, e.g. `2026-12`. */
  monthKey: string;
}

/**
 * Splits the event date into the parts used by the date blocks. Falls back to
 * `null` when the raw API date is missing or invalid; callers then show the
 * preformatted `event.date`.
 */
export function getEventDateParts(
  event: Pick<HomeEventListItem, 'dateValue'>,
  language: string
): EventDateParts | null {
  if (!event.dateValue) return null;
  const value = new Date(event.dateValue);
  if (Number.isNaN(value.getTime())) return null;

  const locale = language || 'en';
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, options).format(value);

  return {
    day: String(value.getDate()).padStart(2, '0'),
    weekday: format({ weekday: 'short' }).replace(/\.$/, ''),
    month: format({ month: 'long' }),
    monthYear: format({ month: 'long', year: 'numeric' }),
    short: format({ day: 'numeric', month: 'numeric' }),
    monthKey: `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}`,
  };
}

export interface EventMonthGroup {
  key: string;
  label: string;
  events: HomeEventListItem[];
}

/** Groups consecutive events by month, keeping the incoming order. */
export function groupEventsByMonth(
  events: readonly HomeEventListItem[],
  language: string
): EventMonthGroup[] {
  const groups: EventMonthGroup[] = [];
  for (const event of events) {
    const parts = getEventDateParts(event, language);
    const key = parts?.monthKey ?? 'unknown';
    const last = groups.at(-1);
    if (last && last.key === key) {
      last.events.push(event);
    } else {
      groups.push({ key, label: parts?.monthYear ?? '', events: [event] });
    }
  }
  return groups;
}

/** LIVE events first (AC-04a); order inside each group is preserved. */
export function splitLiveEvents(events: readonly HomeEventListItem[]): {
  live: HomeEventListItem[];
  other: HomeEventListItem[];
} {
  const live: HomeEventListItem[] = [];
  const other: HomeEventListItem[] = [];
  for (const event of events) {
    (event.status === 'LIVE' ? live : other).push(event);
  }
  return { live, other };
}

/** Whether the event can be entered online from the list. */
export function canEnterEvent(event: HomeEventListItem): boolean {
  return (
    !event.relay && event.entriesConfigured && event.entriesStatus === 'OPEN'
  );
}

export interface GeoBoundsLike {
  south: number;
  west: number;
  north: number;
  east: number;
}

/** Events with coordinates inside the given bounds ("search this area"). */
export function filterEventsInBounds(
  events: readonly HomeEventListItem[],
  bounds: GeoBoundsLike | null
): HomeEventListItem[] {
  if (!bounds) return [...events];
  return events.filter(
    event =>
      typeof event.latitude === 'number' &&
      typeof event.longitude === 'number' &&
      event.latitude >= bounds.south &&
      event.latitude <= bounds.north &&
      event.longitude >= bounds.west &&
      event.longitude <= bounds.east
  );
}
