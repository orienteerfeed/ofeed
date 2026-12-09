import { EventCover, StatusBadge } from '@/components/atoms';
import { Button } from '@/components/ui/button';
import { formatTimeToHms } from '@/lib/date';
import { resolveFeaturedImageUrl } from '@/lib/images';
import { Link } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { ArrowRight, Radio } from 'lucide-react';
import { RadioControl } from './RadioControl';
import { getEventMetaParts } from './EventListParts';
import type { HomeEventListItem } from './types';

interface LiveNowPanelProps {
  live: readonly HomeEventListItem[];
  /** Shown when nothing is LIVE: the next upcoming event. */
  next: HomeEventListItem | undefined;
  loading: boolean;
  t: TFunction;
}

function FeaturedEvent({
  event,
  isLive,
  t,
}: {
  event: HomeEventListItem;
  isLive: boolean;
  t: TFunction;
}) {
  const meta = getEventMetaParts(event, t);
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] sm:items-start">
      <div className="min-w-0 space-y-3">
        {!isLive ? (
          <StatusBadge
            status={event.status}
            label={t(`Pages.Event.Detail.Status.Primary.${event.status}`)}
          />
        ) : null}
        <h2 className="text-2xl leading-tight font-bold tracking-tight break-words md:text-[30px]">
          <Link
            to="/events/$eventId"
            params={{ eventId: event.id }}
            className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {event.name}
          </Link>
        </h2>
        {meta.length > 0 ? (
          <p className="text-sm text-ink-muted">{meta.join(' · ')}</p>
        ) : null}
        <p className="tabular text-sm font-semibold">
          <time dateTime={event.dateValue}>{event.date}</time>
          {event.zeroTime
            ? ` · ${formatTimeToHms(event.zeroTime, { dropZeroSeconds: true })}`
            : null}
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {isLive ? (
            <Button asChild>
              <Link
                to="/events/$eventId"
                params={{ eventId: event.id }}
                search={{ tab: 'results' }}
              >
                {t('Pages.Home.Hero.WatchLive')}
              </Link>
            </Button>
          ) : null}
          <Button asChild variant={isLive ? 'outline' : 'default'}>
            <Link
              to="/events/$eventId"
              params={{ eventId: event.id }}
              search={{ tab: 'info' }}
            >
              {t('Pages.Home.Hero.EventDetail')}
            </Link>
          </Button>
        </div>
      </div>
      <EventCover
        eventId={event.id}
        imageUrl={resolveFeaturedImageUrl(event.featuredImage)}
        className="hidden aspect-[4/3] w-full rounded-lg border border-line sm:block"
      />
    </div>
  );
}

/**
 * Landing "live now" panel (AC-04a): LIVE events come first; without any,
 * the next event is featured. The live activity feed of the design needs API
 * changes (#706) and is not part of this panel yet.
 */
export function LiveNowPanel({ live, next, loading, t }: LiveNowPanelProps) {
  const [featured, ...others] = live;
  const hasLive = featured !== undefined;

  if (loading && !hasLive && !next) {
    return (
      <div
        aria-busy="true"
        aria-label={t('Pages.Home.Infinite.LoadingInitial')}
        className="h-72 animate-pulse rounded-xl bg-surface"
      />
    );
  }

  return (
    <section
      aria-labelledby="live-now-heading"
      data-testid="live-now-panel"
      className="overflow-hidden rounded-xl bg-surface"
    >
      <div className="space-y-5 p-5 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <h2
            id="live-now-heading"
            className="inline-flex items-center gap-2 text-xs font-bold tracking-[0.1em] uppercase"
          >
            {hasLive ? (
              <>
                <span
                  aria-hidden
                  className="size-2 rounded-full bg-live animate-live-pulse"
                />
                <span className="text-ink">{t('Pages.Home.Hero.LiveNow')}</span>
              </>
            ) : (
              <>
                <Radio aria-hidden className="size-3.5 text-ink-muted" />
                <span className="text-ink-muted">
                  {t('Pages.Home.Hero.NoLiveNow')}
                </span>
              </>
            )}
          </h2>
          {hasLive ? (
            <span className="tabular rounded-md border border-line bg-raised px-2 py-0.5 text-xs font-semibold">
              {t('Pages.Home.Infinite.EventsCount', { count: live.length })}
            </span>
          ) : null}
        </div>

        {featured ? (
          <FeaturedEvent event={featured} isLive t={t} />
        ) : next ? (
          <>
            <p className="text-xs font-semibold tracking-[0.1em] text-ink-muted uppercase">
              {t('Pages.Home.Hero.NextEvent')}
            </p>
            <FeaturedEvent event={next} isLive={false} t={t} />
          </>
        ) : (
          <div className="flex min-h-[180px] flex-col items-center justify-center gap-4 text-center">
            <RadioControl className="h-28 w-32" />
            <p className="max-w-xs text-sm leading-relaxed text-ink-muted">
              {t('Pages.Home.Hero.NoLiveNowHint')}
            </p>
          </div>
        )}
      </div>

      {others.length > 0 ? (
        <ul
          aria-label={t('Pages.Home.Hero.OtherLive')}
          className="border-t border-line"
        >
          {others.map(event => (
            <li key={event.id} className="border-b border-line last:border-b-0">
              <Link
                to="/events/$eventId"
                params={{ eventId: event.id }}
                search={{ tab: 'results' }}
                className="flex items-center gap-3 px-5 py-3 transition-colors hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:px-6"
              >
                <span
                  aria-hidden
                  className="size-2 shrink-0 rounded-full bg-live"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">
                    {event.name}
                  </span>
                  {event.location ? (
                    <span className="block truncate text-xs text-ink-muted">
                      {event.location}
                    </span>
                  ) : null}
                </span>
                <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
                  {t('Pages.Event.Tabs.Results')}
                  <ArrowRight aria-hidden className="size-3.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
