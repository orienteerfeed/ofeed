import { gql } from '@apollo/client';
import { useQuery, useSubscription } from '@apollo/client/react';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { formatSecondsToTime, formatTimeToHms } from '@/lib/date';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { CompetitorName } from './CompetitorName';
import { FavoriteCompetitorButton } from './FavoriteCompetitorButton';
import { useEventFavorites } from './EventFavoritesProvider';
import { shouldDisplayResultTimes } from './result-list.utils';
import { formatCompetitorStatus } from '@/lib/competitor-status';

const FAVORITE_COMPETITORS = gql`
  query EventFavoriteCompetitors($eventId: String!, $competitorIds: [Int!]!) {
    eventFavoriteCompetitors(eventId: $eventId, competitorIds: $competitorIds) {
      id
      firstname
      lastname
      registration
      organisation
      status
      startTime
      finishTime
      time
      class {
        id
        name
        resultListMode
      }
      radioSplits {
        controlCode
        time
      }
    }
  }
`;
const RESULT_CHANGED = gql`
  subscription FavoriteCompetitorUpdated($eventId: String!) {
    competitorUpdated(eventId: $eventId) {
      id
    }
  }
`;
const headCellClassName =
  'h-9 px-2 text-xs font-medium text-ink-muted whitespace-nowrap';

type FavoriteRow = {
  id: number | string;
  firstname: string;
  lastname: string;
  registration: string;
  organisation: string | null;
  status: string | null;
  startTime: string | null;
  finishTime: string | null;
  time: number | null;
  class: { id: number; name: string; resultListMode?: string | null };
  radioSplits: Array<{ controlCode: number; time: number | null }>;
};

/** Selected competitors of the event as a results-style table. */
export function EventFavoritesView() {
  const favorites = useEventFavorites();
  const { t } = useTranslation();
  const ids = useMemo(
    () => [...(favorites?.ids ?? [])].sort((a, b) => a - b),
    [favorites?.ids]
  );
  const query = useQuery<{ eventFavoriteCompetitors: FavoriteRow[] }>(
    FAVORITE_COMPETITORS,
    {
      variables: { eventId: favorites?.eventId ?? '', competitorIds: ids },
      skip: !favorites || !ids.length,
      fetchPolicy: 'network-only',
      pollInterval: 30_000,
      skipPollAttempt: () => document.hidden,
    }
  );
  const { refetch } = query;
  useSubscription(RESULT_CHANGED, {
    variables: { eventId: favorites?.eventId ?? '' },
    skip: !favorites || !ids.length,
    onData: () => {
      void refetch().catch(() => {});
    },
  });
  useEffect(() => {
    if (!ids.length) return;
    const reconcile = () => {
      if (!document.hidden) void refetch().catch(() => {});
    };
    window.addEventListener('focus', reconcile);
    window.addEventListener('online', reconcile);
    document.addEventListener('visibilitychange', reconcile);
    return () => {
      window.removeEventListener('focus', reconcile);
      window.removeEventListener('online', reconcile);
      document.removeEventListener('visibilitychange', reconcile);
    };
  }, [ids.length, refetch]);
  if (!favorites) return null;
  const rows = ids.length
    ? (query.data?.eventFavoriteCompetitors ?? []).filter(row =>
        favorites.ids.has(Number(row.id))
      )
    : [];
  return (
    <section className="space-y-4" aria-label={t('Favorites.Title')}>
      <p className="text-sm text-ink-muted">
        {favorites.authenticated
          ? t('Favorites.AccountHint')
          : t('Favorites.GuestHint')}
      </p>
      {(favorites.loading || query.loading) && (
        <p role="status">{t('Notifications.Loading')}</p>
      )}
      {query.error && (
        <div role="alert">
          <p>{t('Favorites.LoadError')}</p>
          <Button
            variant="outline"
            onClick={() => {
              void refetch().catch(() => {});
            }}
          >
            {t('Notifications.Retry')}
          </Button>
        </div>
      )}
      {!favorites.loading && !ids.length && (
        <p className="rounded-xl border border-dashed border-line-strong p-6 text-center text-ink-muted">
          {t('Favorites.Empty')}
        </p>
      )}
      {!!ids.length &&
        !query.loading &&
        !query.error &&
        !query.data?.eventFavoriteCompetitors.length && (
          <p>{t('Favorites.Unavailable')}</p>
        )}
      {!favorites.authenticated &&
        !query.loading &&
        !query.error &&
        query.data &&
        query.data.eventFavoriteCompetitors.length < ids.length && (
          <Button
            variant="outline"
            onClick={() => {
              const available = new Set(
                query.data?.eventFavoriteCompetitors.map(row => Number(row.id))
              );
              void (async () => {
                for (const id of ids)
                  if (!available.has(id)) await favorites.toggle(id);
              })();
            }}
          >
            {t('Favorites.RemoveUnavailable')}
          </Button>
        )}
      {!!rows.length && (
        <div className="overflow-hidden rounded-lg border border-border">
          <div className="overflow-x-auto [&_table]:text-sm [&_td]:px-1.5 sm:[&_td]:px-2 [&_td]:py-0.5 sm:[&_td]:py-1 [&_th]:px-1.5 sm:[&_th]:px-2">
            <Table data-results-table="favorites">
              <TableHeader>
                <TableRow className="bg-surface hover:bg-surface">
                  <TableHead className={cn(headCellClassName, 'w-8')}>
                    <span className="sr-only">{t('Favorites.Title')}</span>
                  </TableHead>
                  <TableHead className={headCellClassName}>
                    {t('Pages.Event.Results.Relay.Name')}
                  </TableHead>
                  <TableHead className={cn(headCellClassName, 'w-20')}>
                    {t('Pages.Event.Live.Columns.Class')}
                  </TableHead>
                  <TableHead
                    className={cn(headCellClassName, 'hidden md:table-cell')}
                  >
                    {t('Pages.Event.Tabs.Club')}
                  </TableHead>
                  <TableHead className={cn(headCellClassName, 'w-20')}>
                    {t('Favorites.Start')}
                  </TableHead>
                  <TableHead
                    className={cn(headCellClassName, 'w-24 text-right')}
                  >
                    {t('Favorites.Time')}
                  </TableHead>
                  <TableHead className={cn(headCellClassName, 'w-24')}>
                    {t('Pages.Event.Live.Columns.Status')}
                  </TableHead>
                  <TableHead
                    className={cn(headCellClassName, 'hidden lg:table-cell')}
                  >
                    {t('Favorites.Radio')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(row => {
                  const showTimes = shouldDisplayResultTimes(
                    row.class.resultListMode
                  );
                  return (
                    <TableRow
                      key={row.id}
                      data-status={row.status ?? undefined}
                      className={cn(
                        'h-10 border-b border-line bg-background hover:bg-surface',
                        row.status && row.status !== 'OK' && 'text-ink-muted'
                      )}
                    >
                      <TableCell>
                        <FavoriteCompetitorButton competitorId={row.id} />
                      </TableCell>
                      <TableCell className="font-medium">
                        <CompetitorName competitor={row} />
                        {row.organisation && (
                          <span className="block text-xs font-normal text-ink-muted md:hidden">
                            {row.organisation}
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {row.class.name}
                      </TableCell>
                      <TableCell className="hidden text-ink-muted md:table-cell">
                        {row.organisation || row.registration}
                      </TableCell>
                      <TableCell className="whitespace-nowrap tabular-nums">
                        {row.startTime ? formatTimeToHms(row.startTime) : '—'}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap tabular-nums font-semibold">
                        {showTimes && row.time !== null
                          ? formatSecondsToTime(row.time)
                          : '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatCompetitorStatus(row.status, t)}
                      </TableCell>
                      <TableCell className="hidden text-ink-muted tabular-nums lg:table-cell">
                        {showTimes && row.radioSplits.length
                          ? row.radioSplits
                              .map(
                                split =>
                                  `${split.controlCode}: ${split.time === null ? '—' : formatSecondsToTime(split.time)}`
                              )
                              .join(' · ')
                          : '—'}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </section>
  );
}
