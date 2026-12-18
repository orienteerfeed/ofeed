import type { Page } from '@playwright/test';
import { mockApi, type MockApiOptions } from './mock-api';

/** Mocked `Events` GraphQL nodes for the event discovery screens. */
export interface MockEventNode {
  id: string;
  name: string;
  organizer: string | null;
  date: string;
  timezone: string;
  zeroTime: string | null;
  location: string | null;
  latitude: number | null;
  longitude: number | null;
  featuredImage: string | null;
  country: { countryCode: string; countryName: string } | null;
  sport: { id: number; name: string };
  relay: boolean;
  discipline: string;
  entriesCloseAt?: string | null;
  statusSummary: {
    primary: 'LIVE' | 'UPCOMING' | 'DONE' | 'DRAFT';
    entries: 'OPEN' | 'CLOSED';
    entriesConfigured: boolean;
  };
}

const CZ = { countryCode: 'CZ', countryName: 'Czech Republic' };

export const BROKEN_IMAGE_URL = 'https://images.invalid/broken-cover.jpg';

export function mockEvent(
  overrides: Partial<MockEventNode> & Pick<MockEventNode, 'id' | 'name'>
): MockEventNode {
  return {
    organizer: 'SK Praga',
    date: '2026-12-07T00:00:00.000Z',
    timezone: 'Europe/Prague',
    zeroTime: '09:00:00',
    location: 'Praha, Hostivař',
    latitude: 50.05,
    longitude: 14.53,
    featuredImage: null,
    country: CZ,
    sport: { id: 1, name: 'OB' },
    relay: false,
    discipline: 'SPRINT',
    statusSummary: {
      primary: 'UPCOMING',
      entries: 'OPEN',
      entriesConfigured: true,
    },
    ...overrides,
  };
}

export const LONG_NAME =
  'Novoroční rogaining Krkonoše – dlouhá trať s velmi dlouhým názvem, který se musí zalomit i na úzkém displeji';

export const liveEvents = [
  mockEvent({
    id: 'live-1',
    name: 'Mistrovství ČR ve sprintu',
    organizer: 'SK Žabovřesky',
    date: '2026-12-04T00:00:00.000Z',
    location: 'Brno, Lesná',
    latitude: 49.225,
    longitude: 16.62,
    statusSummary: {
      primary: 'LIVE',
      entries: 'CLOSED',
      entriesConfigured: true,
    },
  }),
  mockEvent({
    id: 'live-2',
    name: 'Oblastní žebříček Vysočina',
    organizer: 'OK Jihlava',
    date: '2026-12-04T00:00:00.000Z',
    location: 'Jihlava',
    latitude: 49.4,
    longitude: 15.59,
    discipline: 'MIDDLE',
    statusSummary: {
      primary: 'LIVE',
      entries: 'CLOSED',
      entriesConfigured: false,
    },
  }),
];

export const upcomingEvents = [
  mockEvent({
    id: 'up-1',
    name: 'Pražský žebříček – noční',
    discipline: 'NIGHT',
    featuredImage: BROKEN_IMAGE_URL,
  }),
  mockEvent({
    id: 'up-2',
    name: 'Zimní liga Brno – 4. kolo',
    organizer: 'OK Brno',
    date: '2026-12-14T00:00:00.000Z',
    location: 'Brno, Bystrc',
    latitude: 49.22,
    longitude: 16.5,
    discipline: 'LONG',
    statusSummary: {
      primary: 'UPCOMING',
      entries: 'CLOSED',
      entriesConfigured: true,
    },
  }),
  mockEvent({
    id: 'up-3',
    name: LONG_NAME,
    organizer: 'SKOB Vrchlabí',
    date: '2027-01-09T00:00:00.000Z',
    location: 'Špindlerův Mlýn',
    latitude: 50.72,
    longitude: 15.6,
    discipline: 'ULTRALONG',
  }),
];

export const recentEvents = [
  mockEvent({
    id: 'done-1',
    name: 'Podzimní Praha – 2. etapa',
    date: '2026-11-30T00:00:00.000Z',
    location: 'Praha, Prokopské údolí',
    latitude: 50.03,
    longitude: 14.37,
    discipline: 'MIDDLE',
    statusSummary: {
      primary: 'DONE',
      entries: 'CLOSED',
      entriesConfigured: true,
    },
  }),
  mockEvent({
    id: 'done-2',
    name: 'Krajský přebor Jižní Morava',
    organizer: 'ABM Brno',
    date: '2026-11-29T00:00:00.000Z',
    location: 'Blansko',
    latitude: 49.36,
    longitude: 16.64,
    statusSummary: {
      primary: 'DONE',
      entries: 'CLOSED',
      entriesConfigured: true,
    },
  }),
];

const connection = (nodes: readonly MockEventNode[]) => ({
  events: {
    __typename: 'EventConnection',
    edges: nodes.map(node => ({
      __typename: 'EventEdge',
      cursor: node.id,
      node: {
        __typename: 'Event',
        ...node,
        country: node.country
          ? { __typename: 'Country', ...node.country }
          : null,
        sport: { __typename: 'Sport', ...node.sport },
        statusSummary: {
          __typename: 'EventStatusSummary',
          ...node.statusSummary,
        },
      },
    })),
    pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
  },
});

export interface DiscoveryData {
  live?: readonly MockEventNode[];
  upcoming?: readonly MockEventNode[];
  recent?: readonly MockEventNode[];
}

/** Runs the app with the `Events` query answered per filter. */
export async function mockDiscovery(
  page: Page,
  data: DiscoveryData = {},
  options: MockApiOptions = {}
) {
  const live = data.live ?? liveEvents;
  const upcoming = data.upcoming ?? upcomingEvents;
  const recent = data.recent ?? recentEvents;
  // Broken featured images answer 404 so the generated cover must appear.
  await page.route(/images\.invalid/, route =>
    route.fulfill({ status: 404, body: '' })
  );
  // No tile backend in e2e: answer tiles with an empty 404 quickly.
  await page.route(/\/map-tiles?\//, route =>
    route.fulfill({ status: 404, body: '' })
  );
  await mockApi(page, {
    ...options,
    graphql: {
      ...options.graphql,
      Events: variables => {
        switch (variables.filter) {
          case 'TODAY':
            return connection(live);
          case 'UPCOMING':
            return connection(upcoming);
          case 'RECENT':
            return connection(recent);
          default:
            return connection([...live, ...upcoming, ...recent]);
        }
      },
    },
  });
}
