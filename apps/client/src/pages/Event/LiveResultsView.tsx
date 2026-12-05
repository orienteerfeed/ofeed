import { Input } from '@/components/ui/input';
import { formatSecondsToTime, formatTimeToHms } from '@/lib/date';
import { cn } from '@/lib/utils';
import { TFunction } from 'i18next';
import { Ban, Flag, Loader2, Radio, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/atoms';
import { Alert } from '../../components/organisms';
import { CompetitorName } from './CompetitorName';
import {
  compareByFinishDesc,
  formatLiveFeedAgo,
  matchesLiveFeedQuery,
  rankFeedRows,
} from './live-feed.utils';
import { ResultsViewport } from './ResultsViewport';
import {
  isUnorderedResultListMode,
  getResultStatusLabel,
  shouldDisplayResultTimes,
} from './result-list.utils';
import { useLiveResultFeed } from './useLiveResultFeed';

/** How many rows are revealed at a time; the rest waits behind a button. */
const PAGE_SIZE = 50;

interface LiveResultsViewProps {
  t: TFunction;
  eventId: string;
  /** From `event.relay`, which the server derives from the event discipline. */
  isRelay: boolean;
  onSelectClass: (className: string) => void;
  onSelectClub: (clubId: number | null) => void;
}

export const LiveResultsView = (props: LiveResultsViewProps) => (
  <EventLiveResultsView key={props.eventId} {...props} />
);

const EventLiveResultsView = ({
  t,
  eventId,
  isRelay,
  onSelectClass,
  onSelectClub,
}: LiveResultsViewProps) => {
  const { i18n } = useTranslation();
  const { rows, highlighted, loading, error } = useLiveResultFeed(eventId);
  const [search, setSearch] = useState('');
  const [revealed, setRevealed] = useState(PAGE_SIZE);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // A narrower query should start from the top of its own result set.
  useEffect(() => setRevealed(PAGE_SIZE), [search]);

  // Every merged backfill or subscription row counts as a successful sync.
  useEffect(() => {
    if (!loading && !error) setSyncedAt(Date.now());
  }, [rows, loading, error]);

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const allRows = useMemo(() => [...rows.values()], [rows]);
  const ranks = useMemo(
    () => rankFeedRows(allRows, isRelay),
    [allRows, isRelay]
  );
  const matched = useMemo(
    () =>
      allRows
        .slice()
        .sort(compareByFinishDesc)
        .filter(row => matchesLiveFeedQuery(row, search)),
    [allRows, search]
  );
  const visible = matched.slice(0, revealed);

  if (loading && allRows.length === 0) {
    return (
      <div
        role="status"
        className="flex items-center justify-center py-12 text-ink-muted"
      >
        <Loader2 aria-hidden="true" className="w-6 h-6 animate-spin mr-2" />
        <span>{t('Pages.Event.Results.Loading')}</span>
      </div>
    );
  }

  if (error && allRows.length === 0) {
    return (
      <Alert
        severity="error"
        variant="outlined"
        title={t('Pages.Event.Live.ErrorTitle')}
      >
        {error.message}
      </Alert>
    );
  }

  return (
    <ResultsViewport
      resetKey={search}
      error={error}
      className="flex flex-col gap-3"
    >
      <p
        role="status"
        data-sync={error ? 'offline' : 'synced'}
        className={cn(
          'inline-flex w-fit items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-xs font-semibold tabular-nums',
          error ? 'text-offline' : 'text-ink'
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-2 shrink-0 rounded-full',
            error ? 'bg-offline' : 'bg-success'
          )}
        />
        {error
          ? t('Pages.Event.Results.Reconnecting')
          : syncedAt === null
            ? t('Pages.Event.Live.Synced')
            : t('Pages.Event.Live.SyncedAgo', {
                ago: formatLiveFeedAgo(i18n.language, syncedAt, now),
              })}
      </p>

      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder={t('Pages.Event.Live.SearchPlaceholder')}
          aria-label={t('Pages.Event.Live.SearchPlaceholder')}
          className="h-9 pl-8"
        />
      </div>

      {allRows.length === 0 && (
        <div className="rounded-xl border border-line p-8 text-center">
          <Radio
            aria-hidden="true"
            className="w-10 h-10 mx-auto mb-4 text-live"
          />
          <h3 className="text-xl font-bold mb-2">
            {t('Pages.Event.Live.Title')}
          </h3>
          <p className="text-muted-foreground">
            {t('Pages.Event.Live.Description')}
          </p>
        </div>
      )}

      {allRows.length > 0 && matched.length === 0 && (
        <Alert
          severity="info"
          variant="outlined"
          title={t('Pages.Event.Live.NoMatchesTitle')}
        >
          {t('Pages.Event.Live.NoMatches', { query: search })}
        </Alert>
      )}

      {visible.length > 0 && (
        <ol
          data-live-feed
          aria-label={t('Pages.Event.Live.Title')}
          className="flex flex-col border-t border-line"
        >
          {visible.map(row => {
            const rank = ranks.get(row.id);
            const readoutFallback = !row.finishTime;
            const finishLabel = formatTimeToHms(
              row.finishTime ?? row.updatedAt
            );
            const isResult = row.status === 'OK';
            const showTime =
              shouldDisplayResultTimes(row.class.resultListMode) &&
              row.time != null;
            const rankLabel =
              rank == null
                ? null
                : isUnorderedResultListMode(row.class.resultListMode)
                  ? null
                  : t('Pages.Event.Live.Place', { rank });
            const rankHint =
              rank != null && isRelay && row.leg != null
                ? t('Pages.Event.Live.RelayRankHint', { leg: row.leg })
                : undefined;
            const summary = [
              showTime ? formatSecondsToTime(row.time as number) : null,
              rankLabel ?? (isResult ? null : getResultStatusLabel(row.status)),
            ].filter((part): part is string => Boolean(part));

            return (
              <li
                key={row.id}
                data-feed-item
                data-status={row.status}
                data-updated={highlighted.has(row.id) || undefined}
                className={cn(
                  'grid grid-cols-[4.25rem_2.25rem_minmax(0,1fr)] items-start gap-x-3 border-b border-line px-1 py-3 transition-colors',
                  highlighted.has(row.id)
                    ? 'animate-fade-in bg-signal-soft'
                    : 'bg-background'
                )}
              >
                <time
                  className={cn(
                    'pt-0.5 text-sm tabular-nums',
                    readoutFallback ? 'text-ink-muted' : 'text-ink'
                  )}
                  title={
                    readoutFallback
                      ? t('Pages.Event.Live.ReadoutTimeHint')
                      : undefined
                  }
                >
                  {finishLabel}
                </time>
                <span
                  aria-hidden="true"
                  className="flex size-9 items-center justify-center rounded-full bg-surface text-ink"
                >
                  {isResult ? (
                    <Flag className="size-4" />
                  ) : (
                    <Ban className="size-4 text-ink-muted" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                    <span>
                      {isResult
                        ? t('Pages.Event.Live.Kind.Result')
                        : row.status === 'DidNotStart'
                          ? t('Pages.Event.Live.Kind.DidNotStart')
                          : t('Pages.Event.Live.Kind.StatusChange')}
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectClass(row.class.name)}
                      className="rounded-sm font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      title={row.class.name}
                    >
                      {row.class.name}
                    </button>
                    {row.leg != null && (
                      <span className="whitespace-nowrap">
                        {t('Pages.Event.Live.Leg', { leg: row.leg })}
                      </span>
                    )}
                  </p>
                  <p className="flex min-w-0 items-baseline gap-1 text-sm font-semibold text-ink sm:text-base">
                    <span className="min-w-0 truncate">
                      <CompetitorName competitor={row} />
                    </span>
                    {summary.length > 0 && (
                      <span
                        data-feed-summary
                        className="shrink-0 whitespace-nowrap tabular-nums"
                        title={rankHint}
                      >
                        {' · '}
                        {summary.join(' · ')}
                      </span>
                    )}
                  </p>
                  {row.organisation &&
                    (row.organisationId ? (
                      <button
                        type="button"
                        onClick={() => onSelectClub(row.organisationId ?? null)}
                        className="block max-w-full truncate rounded-sm text-left text-xs text-ink-muted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        title={row.organisation}
                      >
                        {row.organisation}
                      </button>
                    ) : (
                      <span className="block truncate text-xs text-ink-muted">
                        {row.organisation}
                      </span>
                    ))}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {matched.length > visible.length && (
        <Button
          variant="outline"
          className="w-full"
          onClick={() => setRevealed(current => current + PAGE_SIZE)}
        >
          {t('Pages.Event.Live.ShowMore', {
            next: Math.min(PAGE_SIZE, matched.length - visible.length),
            shown: visible.length,
            total: matched.length,
          })}
        </Button>
      )}
    </ResultsViewport>
  );
};
