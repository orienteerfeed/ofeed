import { EventCover, StatusBadge } from '@/components/atoms';
import { resolveFeaturedImageUrl } from '@/lib/images';
import { Link } from '@tanstack/react-router';
import { t } from 'i18next';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EventEntriesStatus, EventMeta } from './EventListParts';
import {
  canEnterEvent,
  getEventDateParts,
  getEventStartTime,
} from './eventListUtils';
import type { HomeEventListItem } from './types';

interface EventCardProps {
  event: HomeEventListItem;
}

/** Event card (d-events-cards): cover, date block, status, entries, actions. */
export const EventCard = ({ event }: EventCardProps) => {
  const { i18n } = useTranslation();
  const canEnter = canEnterEvent(event);
  const parts = getEventDateParts(
    event,
    i18n.resolvedLanguage ?? i18n.language
  );
  const startTime = getEventStartTime(event);
  const statusLabel = t(`Pages.Event.Detail.Status.Primary.${event.status}`);

  return (
    <article
      data-testid="event-card"
      className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-raised transition-shadow hover:shadow-md focus-within:shadow-md"
    >
      <Link
        to="/events/$eventId"
        params={{ eventId: event.id }}
        tabIndex={-1}
        aria-hidden
        className="block"
      >
        <EventCover
          eventId={event.id}
          imageUrl={resolveFeaturedImageUrl(event.featuredImage)}
          className="aspect-[2/1] w-full border-b border-line"
          imageClassName="transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </Link>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          {parts ? (
            <time dateTime={event.dateValue} title={event.date}>
              <span className="tabular block text-[34px] leading-none font-bold tracking-tight">
                {parts.day}
              </span>
              <span className="mt-1.5 block text-[11px] font-semibold tracking-[0.12em] whitespace-nowrap text-ink-muted uppercase">
                {parts.month} · {parts.weekday}
                {startTime ? (
                  <span className="tabular"> · {startTime}</span>
                ) : null}
              </span>
            </time>
          ) : (
            <time className="tabular text-sm font-semibold">{event.date}</time>
          )}
          <StatusBadge status={event.status} label={statusLabel} />
        </div>

        <div className="min-w-0 space-y-1">
          <h3 className="text-lg leading-snug font-bold tracking-tight break-words">
            <Link
              to="/events/$eventId"
              params={{ eventId: event.id }}
              className="rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {event.name}
            </Link>
          </h3>
          <EventMeta event={event} t={t} />
        </div>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-3 text-sm">
          <EventEntriesStatus event={event} t={t} />
          <span className="ml-auto flex items-center gap-4">
            <Link
              to="/events/$eventId"
              params={{ eventId: event.id }}
              search={{ tab: 'results' }}
              className="rounded-sm text-ink-muted hover:text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('Pages.Event.Tabs.Results')}
            </Link>
            <Link
              to="/events/$eventId"
              params={{ eventId: event.id }}
              search={{ tab: 'info' }}
              hash={canEnter ? 'entries' : ''}
              hashScrollIntoView={false}
              className="inline-flex items-center gap-1 rounded-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {canEnter
                ? t('Pages.Event.Entries.Enter')
                : t('Pages.Event.Tabs.Detail')}
              <ArrowRight aria-hidden className="size-3.5" />
            </Link>
          </span>
        </div>
      </div>
    </article>
  );
};
