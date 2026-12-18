import type { Country } from '@/types/country';
import type {
  EventDiscipline,
  EventEntriesStatus,
  EventSport,
  EventStatusPrimary,
} from '@/types/event';

export interface HomeEventListItem {
  id: string;
  slug: string;
  name: string;
  /** Display date (d. M. yyyy). */
  date: string;
  /** Raw ISO date from the API, used for the day/month/weekday blocks. */
  dateValue?: string;
  /** Local time in the event's timezone, formatted as HH:mm:ss. */
  zeroTime?: string;
  organizer?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  featuredImage?: string;
  country?: Country;
  sport: EventSport;
  discipline: EventDiscipline;
  relay: boolean;
  status: EventStatusPrimary;
  entriesStatus: EventEntriesStatus;
  entriesConfigured: boolean;
  entriesCloseAt?: string;
}
