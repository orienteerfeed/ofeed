// Real Splits tab and Cross-Class Duel with a deterministic transport.
// Served only by Vite dev; not a production build entry.
import {
  ApolloClient,
  ApolloLink,
  InMemoryCache,
  Observable,
} from '@apollo/client';
import { ApolloProvider } from '@apollo/client/react';
import {
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { EventFavoritesProvider } from '../../src/pages/Event/EventFavoritesProvider';
import { EventSplitsView } from '../../src/pages/Event/EventSplitsView';
import { useAuthStore } from '../../src/stores/auth';
import type { Event } from '../../src/types/event';
import '../../src/i18n/i18n';
import '../../src/index.css';

const params = new URLSearchParams(location.search);
const signedIn = params.has('signedIn');
if (params.has('dark')) document.documentElement.classList.add('dark');
if (signedIn) {
  useAuthStore.setState({
    token: 'fixture-token',
    user: { id: 7, email: 'r@fixture.invalid', firstname: 'A', lastname: 'B' },
  });
}

const classes = [
  { id: 1, name: 'H21', sharedLegs: 3 },
  { id: 2, name: 'D21', sharedLegs: 2 },
];
const people = [
  { id: 1, classId: 1, lastname: 'Alpha' },
  { id: 2, classId: 2, lastname: 'Bravo' },
  { id: 3, classId: 2, lastname: 'Charlie' },
].map(row => ({ ...row, firstname: 'Jan', organisation: 'Test club' }));
if (!signedIn && params.has('guestFavorite')) {
  localStorage.setItem('ofeed:competitor-favorites:fixture', '[3]');
}

type Variables = { referenceCompetitorId: number; competitorIds: number[] };

function duel({ referenceCompetitorId, competitorIds }: Variables) {
  const ids = [referenceCompetitorId, ...competitorIds];
  // Deterministic: competitor n runs every leg n * 5 seconds off 2:00.
  const legs = [
    { number: 2, from: '31', to: '45' },
    { number: 3, from: '45', to: '52' },
  ].map((leg, index) => ({
    ...leg,
    fromKind: 'CONTROL',
    toKind: 'CONTROL',
    sharedByAll: true,
    cells: ids.map(id => {
      const diff = (id - referenceCompetitorId) * 5;
      return {
        competitorId: id,
        duration: 120 + diff,
        reason: null,
        rank: null,
        diffToReference: diff,
        ratioToReference: diff / 120,
        diffToFastest: null,
        ratioToFastest: null,
        largestLoss: false,
        cumulativeDiff: diff * (index + 1),
      };
    }),
  }));
  return {
    referenceCompetitorId,
    competitors: ids.map(id => {
      const person = people.find(row => row.id === id)!;
      return {
        ...person,
        className: classes.find(row => row.id === person.classId)!.name,
        status: 'OK',
        issue: null,
        source: 'COURSE',
      };
    }),
    excluded: [],
    legs,
    group: {
      legCount: 2,
      totals: ids.map(id => ({
        competitorId: id,
        totalSeconds: 240 + (id - referenceCompetitorId) * 10,
        diffSeconds: (id - referenceCompetitorId) * 10,
        diffRatio: null,
        fastestLegs: 0,
      })),
    },
    pairwise: [],
    coverage: { referenceLegs: 4, referenceTimedLegs: 4, ambiguousLegs: 0 },
    methodology: { legIdentity: '', differences: '' },
  };
}

const client = new ApolloClient({
  cache: new InMemoryCache(),
  link: new ApolloLink(
    operation =>
      new Observable(observer => {
        const name = operation.operationName ?? '';
        const data =
          name === 'CrossClassDuelCandidates'
            ? {
                crossClassDuelCandidates: {
                  classes: classes.map(row => ({ ...row, accessible: true })),
                  competitors: people,
                },
              }
            : name === 'CrossClassDuel'
              ? { crossClassDuel: duel(operation.variables as Variables) }
              : name === 'MyCrossClassDuelCompetitors'
                ? { myCrossClassDuelCompetitorIds: [1] }
                : name === 'MyEventFavoriteIds'
                  ? { myEventFavoriteCompetitorIds: [2] }
                  : name === 'SplitPublicationStatus'
                    ? {
                        splitPublicationStatus: {
                          eventId: 'fixture',
                          classId: 1,
                          mode: 'UNRESTRICTED',
                          isPublished: true,
                          isAccessible: true,
                          publishAt: null,
                          reason: 'PUBLISHED',
                        },
                      }
                    : name === 'SplitCourseDistances'
                      ? { splitCourseDistances: null }
                      : name === 'SplitCompetitorsByClassUpdated'
                        ? { splitCompetitorsByClassUpdated: [] }
                        : null;
        if (data) observer.next({ data });
        // Subscriptions stay open.
        if (!name.includes('Updated') && !name.includes('Changed')) {
          observer.complete();
        }
      })
  ),
});

const event = {
  id: 'fixture',
  name: 'Fixture event',
  relay: false,
  classes: classes.map(({ id, name }) => ({ id, name })),
} as Event;

function Fixture() {
  const { t } = useTranslation();
  return (
    <ApolloProvider client={client}>
      <main className="p-3">
        <EventFavoritesProvider eventId="fixture">
          <EventSplitsView t={t} event={event} />
        </EventFavoritesProvider>
      </main>
    </ApolloProvider>
  );
}

const rootRoute = createRootRoute();
const route = createRoute({
  getParentRoute: () => rootRoute,
  path: '/e2e/fixtures/cross-class.html',
  validateSearch: z.looseObject({
    splitView: z.literal('cross-class').optional().catch(undefined),
  }),
  component: Fixture,
});
const router = createRouter({ routeTree: rootRoute.addChildren([route]) });
createRoot(document.getElementById('root')!).render(
  <RouterProvider router={router} />
);
