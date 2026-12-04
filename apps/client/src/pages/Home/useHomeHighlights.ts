import { useQuery } from '@apollo/client/react';
import {
  mapGraphQLEventsToHomeEvents,
  mergeUniqueEvents,
  splitLiveEvents,
} from './eventListUtils';
import {
  EVENTS_QUERY,
  type EventsData,
  type EventsVariables,
} from './eventsGql';
import type { HomeEventListItem } from './types';

export const HIGHLIGHT_LIMIT = 4;

export interface HomeHighlights {
  /** Every LIVE event the page knows about (today first). */
  live: HomeEventListItem[];
  /** Next events that are not LIVE (today, then upcoming). */
  upcoming: HomeEventListItem[];
  /** Recently finished events that are not LIVE. */
  recent: HomeEventListItem[];
  loading: boolean;
  error: Error | undefined;
}

/**
 * Landing highlights. Uses the same `events` queries and variables as the
 * Overview tab (`EventsOverview`) with `cache-first`, so Apollo shares the
 * requests and cache entries instead of loading the data twice.
 */
export function useHomeHighlights(): HomeHighlights {
  const today = useQuery<EventsData, EventsVariables>(EVENTS_QUERY, {
    variables: { filter: 'TODAY', first: 50, after: null },
    fetchPolicy: 'cache-first',
  });
  const upcoming = useQuery<EventsData, EventsVariables>(EVENTS_QUERY, {
    variables: { filter: 'UPCOMING', first: 8, after: null },
    fetchPolicy: 'cache-first',
  });
  const recent = useQuery<EventsData, EventsVariables>(EVENTS_QUERY, {
    variables: { filter: 'RECENT', first: 8, after: null },
    fetchPolicy: 'cache-first',
  });

  const todayEvents = mapGraphQLEventsToHomeEvents(today.data?.events);
  const upcomingEvents = mapGraphQLEventsToHomeEvents(upcoming.data?.events);
  const recentEvents = mapGraphQLEventsToHomeEvents(recent.data?.events);

  const { live, other } = splitLiveEvents(
    mergeUniqueEvents([...todayEvents, ...upcomingEvents, ...recentEvents])
  );
  const liveIds = new Set(live.map(event => event.id));
  const recentIds = new Set(recentEvents.map(event => event.id));

  return {
    live,
    upcoming: other
      .filter(event => !recentIds.has(event.id) && event.status !== 'DONE')
      .slice(0, HIGHLIGHT_LIMIT),
    recent: recentEvents
      .filter(event => !liveIds.has(event.id))
      .slice(0, HIGHLIGHT_LIMIT),
    loading: today.loading || upcoming.loading || recent.loading,
    error: today.error ?? upcoming.error ?? recent.error,
  };
}
