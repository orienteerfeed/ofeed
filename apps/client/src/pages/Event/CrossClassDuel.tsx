import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import type {
  CrossClassCandidates,
  CrossClassDuel as CrossClassDuelData,
} from '@repo/shared';
import { Alert } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import { useIsAuthenticated } from '@/hooks/useAuth';
import { CrossClassDuelPicker } from './CrossClassDuelPicker';
import { CrossClassDuelResults } from './CrossClassDuelResults';
import {
  eligibleFavorites,
  MAX_CROSS_CLASS_OTHERS,
  toggleCompetitor,
  type CrossClassSelection,
} from './cross-class-duel.utils';
import { useEventFavorites } from './EventFavoritesProvider';

const MY_COMPETITORS = gql`
  query MyCrossClassDuelCompetitors($eventId: String!) {
    myCrossClassDuelCompetitorIds(eventId: $eventId)
  }
`;

const CANDIDATES = gql`
  query CrossClassDuelCandidates(
    $eventId: String!
    $referenceCompetitorId: Int
  ) {
    crossClassDuelCandidates(
      eventId: $eventId
      referenceCompetitorId: $referenceCompetitorId
    ) {
      classes {
        id
        name
        accessible
        sharedLegs
      }
      competitors {
        id
        firstname
        lastname
        organisation
        classId
      }
    }
  }
`;

const CROSS_CLASS_DUEL = gql`
  query CrossClassDuel(
    $eventId: String!
    $referenceCompetitorId: Int!
    $competitorIds: [Int!]!
  ) {
    crossClassDuel(
      eventId: $eventId
      referenceCompetitorId: $referenceCompetitorId
      competitorIds: $competitorIds
    ) {
      referenceCompetitorId
      competitors {
        id
        firstname
        lastname
        organisation
        classId
        className
        status
        issue
        source
      }
      excluded {
        competitorId
        reason
      }
      legs {
        number
        from
        to
        fromKind
        toKind
        sharedByAll
        cells {
          competitorId
          duration
          reason
          rank
          diffToReference
          ratioToReference
          diffToFastest
          ratioToFastest
          largestLoss
          cumulativeDiff
        }
      }
      group {
        legCount
        totals {
          competitorId
          totalSeconds
          diffSeconds
          diffRatio
          fastestLegs
        }
      }
      pairwise {
        competitorId
        legCount
        referenceSeconds
        competitorSeconds
        diffSeconds
        diffRatio
        won
        lost
        tied
      }
      coverage {
        referenceLegs
        referenceTimedLegs
        ambiguousLegs
      }
      methodology {
        legIdentity
        differences
      }
    }
  }
`;

/** Never cached: a revoked publication has to remove the data. */
const LIVE = {
  fetchPolicy: 'no-cache',
  pollInterval: 30_000,
  skipPollAttempt: () => document.hidden,
} as const;

const NO_FAVORITES: ReadonlySet<number> = new Set();

export function CrossClassDuel({
  eventId,
  selection,
  onSelectionChange,
}: {
  eventId: string;
  selection: CrossClassSelection;
  onSelectionChange: (selection: CrossClassSelection) => void;
}) {
  const { t } = useTranslation();
  const authenticated = useIsAuthenticated();
  const favorites = useEventFavorites();
  const favoriteIds = favorites?.ids ?? NO_FAVORITES;

  const mine = useQuery<{ myCrossClassDuelCompetitorIds: number[] }>(
    MY_COMPETITORS,
    {
      variables: { eventId },
      skip: !authenticated,
      fetchPolicy: 'no-cache',
    }
  );
  const ownIds =
    (authenticated && mine.data?.myCrossClassDuelCompetitorIds) || [];
  const requestedReference =
    selection.referenceId ?? (ownIds.length === 1 ? ownIds[0]! : null);

  const candidatesQuery = useQuery<{
    crossClassDuelCandidates: CrossClassCandidates;
  }>(CANDIDATES, {
    variables: { eventId, referenceCompetitorId: requestedReference },
    ...LIVE,
  });
  const candidates = candidatesQuery.error
    ? undefined
    : (candidatesQuery.data ?? candidatesQuery.previousData)
        ?.crossClassDuelCandidates;
  const referenceId = candidates?.competitors.some(
    row => row.id === requestedReference
  )
    ? requestedReference
    : null;

  // Potential shared legs depend on the reference, so wait for its own response.
  // Data, not `loading`: polls of this query and of favorites must not reset the
  // automatic selection.
  const settled =
    candidatesQuery.data !== undefined &&
    !(favorites?.loading && favoriteIds.size === 0);
  const eligible =
    candidates && referenceId !== null && settled
      ? eligibleFavorites(candidates, favoriteIds, referenceId)
      : [];
  // A chosen competitor can stop being offered (publication revoked, entry
  // deleted). They have no row to untick, so they must not hold a slot.
  const offered = new Set(candidates?.competitors.map(row => row.id));
  const chosen = (
    selection.ids ?? eligible.slice(0, MAX_CROSS_CLASS_OTHERS)
  ).filter(id => id !== referenceId);
  const selectedIds = chosen.filter(id => offered.has(id));
  const dropped = chosen.length - selectedIds.length;
  const leftOut = eligible.filter(id => !selectedIds.includes(id)).length;

  const duelQuery = useQuery<{ crossClassDuel: CrossClassDuelData }>(
    CROSS_CLASS_DUEL,
    {
      variables: {
        eventId,
        referenceCompetitorId: referenceId ?? 0,
        competitorIds: selectedIds,
      },
      skip: referenceId === null || selectedIds.length === 0,
      ...LIVE,
    }
  );
  // The previous answer bridges a change of selection, so the view keeps its
  // state; it is never shown for another reference or after an error.
  const answer =
    duelQuery.data ?? (duelQuery.loading ? duelQuery.previousData : undefined);
  const duel =
    selectedIds.length === 0 ||
    duelQuery.error ||
    answer?.crossClassDuel.referenceCompetitorId !== referenceId
      ? undefined
      : answer.crossClassDuel;

  if (candidatesQuery.error) {
    return (
      <Alert
        severity="error"
        variant="outlined"
        title={t('Pages.Event.Splits.ErrorLoadingTimes')}
      >
        <Button
          size="sm"
          variant="outline"
          onClick={() => void candidatesQuery.refetch()}
        >
          {t('Notifications.Retry')}
        </Button>
      </Alert>
    );
  }

  if (!candidates) {
    return (
      <p role="status" className="flex items-center gap-2 py-6 text-sm">
        <Loader2 aria-hidden="true" className="size-4 animate-spin" />
        {t('Pages.Event.Splits.LoadingTimes')}
      </p>
    );
  }

  const restricted = candidates.classes.filter(row => !row.accessible);

  return (
    <section
      className="mb-4 min-w-0 space-y-3"
      aria-label={t('Pages.Event.Splits.CrossClass.Title')}
    >
      <p className="text-sm text-muted-foreground">
        {t('Pages.Event.Splits.CrossClass.Description')}
      </p>
      {authenticated && mine.error && (
        <p
          role="alert"
          className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"
        >
          {t('Pages.Event.Splits.CrossClass.MyResultError')}
          <Button
            size="sm"
            variant="outline"
            onClick={() => void mine.refetch()}
          >
            {t('Notifications.Retry')}
          </Button>
        </p>
      )}
      {restricted.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {t('Pages.Event.Splits.CrossClass.Restricted', {
            classes: restricted.map(row => row.name).join(', '),
          })}
        </p>
      )}
      {candidates.competitors.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('Pages.Event.Splits.CrossClass.NoData')}
        </p>
      ) : (
        <>
          {referenceId === null && (
            <p className="text-sm font-medium">
              {ownIds.length > 1
                ? t('Pages.Event.Splits.CrossClass.AmbiguousIdentity')
                : t('Pages.Event.Splits.CrossClass.ChooseReference')}
            </p>
          )}
          {leftOut > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('Pages.Event.Splits.CrossClass.MoreFavorites', {
                count: leftOut,
              })}
            </p>
          )}
          {dropped > 0 && (
            <p role="status" className="text-sm text-muted-foreground">
              {t('Pages.Event.Splits.CrossClass.Excluded', { count: dropped })}
            </p>
          )}
          <CrossClassDuelPicker
            // Changes made before the answer for this reference arrives would
            // freeze an unfinished automatic selection.
            busy={!settled}
            candidates={candidates}
            referenceId={referenceId}
            selectedIds={selectedIds}
            favoriteIds={favoriteIds}
            ownIds={ownIds}
            onReference={id =>
              onSelectionChange({
                referenceId: id,
                // A manual comparison list survives a change of reference.
                ids: selection.ids?.filter(other => other !== id) ?? null,
              })
            }
            onToggle={id =>
              onSelectionChange({
                referenceId,
                ids: toggleCompetitor(selectedIds, id),
              })
            }
          />
          {referenceId !== null && selectedIds.length === 0 && settled && (
            <p className="text-sm text-muted-foreground">
              {favoriteIds.size === 0
                ? t('Pages.Event.Splits.CrossClass.AddWithoutFavorites')
                : t('Pages.Event.Splits.CrossClass.AddCompetitor')}
            </p>
          )}
        </>
      )}
      {duelQuery.error && referenceId !== null && (
        <Alert
          severity="error"
          variant="outlined"
          title={t('Pages.Event.Splits.ErrorLoadingTimes')}
        >
          <Button
            size="sm"
            variant="outline"
            onClick={() => void duelQuery.refetch()}
          >
            {t('Notifications.Retry')}
          </Button>
        </Alert>
      )}
      {duelQuery.loading && !duel && (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Loader2 aria-hidden="true" className="size-4 animate-spin" />
          {t('Pages.Event.Splits.LoadingTimes')}
        </p>
      )}
      {duel && <CrossClassDuelResults duel={duel} />}
    </section>
  );
}
