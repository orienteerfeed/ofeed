import { Country } from './country';
import { User } from './user';
import type {
  EventDataSourceValue,
  EventDiscipline as SharedEventDiscipline,
  EventPassword as SharedEventPassword,
  Sport as SharedEventSport,
} from '@repo/shared';
export type EventFilter =
  | 'all'
  | 'ongoing'
  | 'upcoming'
  | 'recent'
  | 'past'
  | 'featured'
  | 'popular'
  | 'nearby';

export interface EventCourse {
  id: number;
  name: string;
  length?: number | null;
  climb?: number | null;
}

export interface EventClass {
  id: number;
  name: string;
  description?: string;
  length?: number;
  climb?: number;
  controls?: number;
  resultListMode?: string | null;
  course?: EventCourse | null;
}

export type EventStatusPrimary = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'DONE';

export type EventLifecycleStatus = 'DRAFT' | 'UPCOMING' | 'LIVE' | 'DONE';
export type EventResultsStatus = 'NONE' | 'LIVE' | 'UNOFFICIAL' | 'OFFICIAL';
export type EventEntriesStatus = 'CLOSED' | 'OPEN';
export type EventOfficialResultsSource = 'ORIS' | 'EVENTOR' | 'LOCAL';
export type SplitPublicationMode =
  'UNRESTRICTED' | 'LAST_START' | 'SCHEDULED' | 'DISABLED';
export type SplitPublicationReason =
  'PUBLISHED' | 'WAITING_FOR_LAST_START' | 'WAITING_FOR_SCHEDULED' | 'DISABLED';

export interface EventStatusSummary {
  primary: EventStatusPrimary;
  lifecycle: EventLifecycleStatus;
  results: EventResultsStatus;
  entries: EventEntriesStatus;
  entriesConfigured: boolean;
  officialResultsUrl?: string | null;
  officialResultsSource?: EventOfficialResultsSource | null;
  resultsOfficialAt?: string | null;
  resultsOfficialCheckedAt?: string | null;
}

export interface SplitPublicationStatus {
  eventId: string;
  classId: number;
  mode: SplitPublicationMode;
  isPublished: boolean;
  isAccessible: boolean;
  publishAt?: string | null;
  reason: SplitPublicationReason;
}

export interface Event {
  id: string;
  slug?: string | null;
  name: string;
  date: string;
  description?: string;
  featuredImage?: string;

  organizer: string;
  location: string;
  country: Country;
  latitude?: number;
  longitude?: number;
  // Event details
  sportId: number;
  sport: EventSport;
  discipline: EventDiscipline;
  timezone?: string; // IANA timezone (e.g., 'Europe/Prague', 'America/New_York')
  externalSource?: 'ORIS' | 'EVENTOR';
  externalEventId?: string;
  /** System of record (ADR 0022); null when not configured. */
  /** System of record (ADR 0022); shared with the server contract. */
  dataSource?: EventDataSourceValue | null;
  entriesOpenAt?: string | null;
  entriesCloseAt?: string | null;
  splitPublicationMode?: SplitPublicationMode;
  splitPublicationAt?: string | null;
  resultsOfficialAt?: string | null;
  resultsOfficialManuallySetAt?: string | null;
  relay: boolean;
  defaultStartMode?: StartMode;
  currency?: string | null;
  ranking: boolean;
  coefRanking?: number;
  statusSummary: EventStatusSummary;

  // Classes and participation
  classes?: EventClass[];
  maxParticipants?: number;
  currentParticipants?: number;

  // Settings
  eventPassword?: EventPassword;
  meosEventBindings?: MeosEventBinding[];

  // Metadata
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  published: boolean;
  status: 'upcoming' | 'past' | 'ongoing';
  /** Historical creator; carries no access rights (ADR 0034). */
  createdById: number | null;
  user: User | null;
}

export interface EventsFilterParams {
  filter?: EventFilter;
  sport?: EventSport;
  discipline?: EventDiscipline;
  search?: string;
  page?: number;
  limit?: number;
  sort?: 'date' | 'name' | 'distance' | 'popularity';
}

export type EventSport = SharedEventSport;

export type EventDiscipline = SharedEventDiscipline;

export interface EventQueryData {
  event: Event;
}

export interface EventQueryVariables {
  eventId: string;
}

export type EventPassword = Pick<SharedEventPassword, 'password'> & {
  expiresAt: string;
};

export interface MeosEventBinding {
  id: number;
}

export type StartMode =
  'StartList' | 'MassStart' | 'PursuitStart' | 'WaveStart' | 'FreeStart';

export interface EventFormData {
  id?: string;
  name: string;
  featuredImage?: string | undefined;
  sportId: number;
  date: string;
  timezone: string;
  organizer: string;
  location: string;
  latitude?: number | undefined;
  longitude?: number | undefined;
  countryCode?: string;
  zeroTime: string;
  discipline: EventDiscipline;
  defaultStartMode?: StartMode;
  currency?: string;
  ranking: boolean;
  coefRanking?: number | undefined;
  relay: boolean;
  published: boolean;
  externalSource?: 'ORIS' | 'EVENTOR';
  externalEventId?: string;
}

// Helper types for form conversion
export interface EventFormValues {
  eventName: string;
  sportId: string;
  date: string;
  timezone: string;
  organizer: string;
  location: string;
  latitude: string;
  longitude: string;
  countryCode: string;
  zeroTime: string;
  discipline: EventDiscipline | '';
  defaultStartMode: StartMode;
  currency: string;
  ranking: boolean;
  coefRanking: string;
  published: boolean;
}
