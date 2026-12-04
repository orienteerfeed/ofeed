import type {
  EventsData,
  GraphQLEvent,
} from '../../../src/pages/Home/eventsGql';
import type { HomeEventListItem } from '../../../src/pages/Home/types';

export const homeEvent = (
  overrides: Partial<HomeEventListItem> = {}
): HomeEventListItem => ({
  id: 'event-1',
  slug: 'city-sprint',
  name: 'City Sprint',
  date: '7. 12. 2026',
  dateValue: '2026-12-07T00:00:00.000Z',
  discipline: 'SPRINT',
  sport: { id: 1, name: 'Orienteering' },
  relay: false,
  status: 'UPCOMING',
  entriesConfigured: true,
  entriesStatus: 'OPEN',
  ...overrides,
});

export const graphqlEvent = (
  overrides: Partial<GraphQLEvent> = {}
): GraphQLEvent => ({
  id: 'event-1',
  name: 'City Sprint',
  organizer: 'SK Praga',
  date: '2026-12-07T00:00:00.000Z',
  timezone: 'Europe/Prague',
  zeroTime: '09:00:00',
  location: 'Praha',
  latitude: 50.05,
  longitude: 14.5,
  featuredImage: null,
  country: { countryCode: 'CZ', countryName: 'Czechia' },
  sport: { id: 1, name: 'Orienteering' },
  discipline: 'SPRINT',
  relay: false,
  statusSummary: {
    primary: 'UPCOMING',
    entries: 'OPEN',
    entriesConfigured: true,
  },
  ...overrides,
});

export const connection = (
  nodes: readonly GraphQLEvent[],
  hasNextPage = false
): EventsData => ({
  events: {
    edges: nodes.map(node => ({ node, cursor: node.id })),
    pageInfo: {
      hasNextPage,
      endCursor: hasNextPage ? (nodes.at(-1)?.id ?? null) : null,
    },
  },
});

export const LIVE = graphqlEvent({
  id: 'live-1',
  name: 'Championship Sprint',
  date: '2026-12-04T00:00:00.000Z',
  statusSummary: {
    primary: 'LIVE',
    entries: 'CLOSED',
    entriesConfigured: true,
  },
});
export const LIVE_2 = graphqlEvent({
  id: 'live-2',
  name: 'Regional Cup',
  location: 'Jihlava',
  date: '2026-12-04T00:00:00.000Z',
  statusSummary: {
    primary: 'LIVE',
    entries: 'CLOSED',
    entriesConfigured: false,
  },
});
export const UPCOMING = graphqlEvent({ id: 'up-1', name: 'Night Cup' });
export const UPCOMING_2 = graphqlEvent({
  id: 'up-2',
  name: 'Winter League',
  date: '2027-01-09T00:00:00.000Z',
  statusSummary: {
    primary: 'UPCOMING',
    entries: 'CLOSED',
    entriesConfigured: true,
  },
});
export const DONE = graphqlEvent({
  id: 'done-1',
  name: 'Autumn Prague',
  date: '2026-11-30T00:00:00.000Z',
  statusSummary: {
    primary: 'DONE',
    entries: 'CLOSED',
    entriesConfigured: true,
  },
});
