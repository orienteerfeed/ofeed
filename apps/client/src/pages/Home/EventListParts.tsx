import { CountryFlag } from '@/components/atoms';
import { useEntriesPhase } from '@/hooks/useEntriesPhase';
import { cn } from '@/lib/utils';
import { Link } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { ChevronRight, Hourglass, Lock, PenLine } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { getEventDateParts, getEventStartTime } from './eventListUtils';
import type { HomeEventListItem } from './types';

/** Location, discipline and organizer joined for a one-line subtitle. */
export function getEventMetaParts(
  event: HomeEventListItem,
  t: TFunction,
  { organizer = true }: { organizer?: boolean } = {}
): string[] {
  const discipline = event.discipline
    ? t(`Pages.Event.Form.DisciplineOptions.${event.discipline}`, {
        defaultValue: '',
      })
    : '';
  return [
    event.location,
    discipline,
    organizer ? event.organizer : undefined,
  ].filter((part): part is string => Boolean(part));
}

export function EventMeta({
  event,
  t,
  organizer,
  className,
}: {
  event: HomeEventListItem;
  t: TFunction;
  organizer?: boolean;
  className?: string;
}) {
  const parts = getEventMetaParts(
    event,
    t,
    organizer === undefined ? {} : { organizer }
  );
  if (parts.length === 0 && !event.country?.countryCode) return null;
  return (
    <p
      className={cn(
        'flex min-w-0 items-center gap-1.5 text-sm text-ink-muted',
        className
      )}
    >
      {event.country?.countryCode ? (
        <CountryFlag
          countryCode={event.country.countryCode.toLowerCase()}
          size="xs"
          className="shrink-0"
        />
      ) : null}
      <span className="truncate">{parts.join(' · ')}</span>
    </p>
  );
}

/** Large tabular day with the weekday and start time underneath (list rows). */
export function EventDateBlock({
  event,
  variant = 'weekday',
  className,
}: {
  event: HomeEventListItem;
  /** `weekday` → "SO", `month` → "PRO" (map side list). */
  variant?: 'weekday' | 'month';
  className?: string;
}) {
  const { i18n } = useTranslation();
  const parts = getEventDateParts(
    event,
    i18n.resolvedLanguage ?? i18n.language
  );

  if (!parts) {
    return (
      <time className={cn('tabular text-sm font-semibold', className)}>
        {event.date}
      </time>
    );
  }

  const caption = variant === 'month' ? parts.month.slice(0, 3) : parts.weekday;
  const startTime = getEventStartTime(event);

  return (
    <time
      dateTime={event.dateValue}
      title={event.date}
      className={cn('flex w-12 shrink-0 flex-col items-center', className)}
    >
      <span className="tabular text-[28px] leading-none font-bold tracking-tight">
        {parts.day}
      </span>
      <span className="mt-1 text-[11px] font-semibold tracking-[0.12em] text-ink-muted uppercase">
        {caption}
      </span>
      {startTime ? (
        <span className="tabular mt-0.5 text-[11px] font-semibold text-ink-muted">
          {startTime}
        </span>
      ) : null}
    </time>
  );
}

/** Entries state as icon + text; `null` when entries are not configured. */
export function EventEntriesStatus({
  event,
  t,
  className,
}: {
  event: HomeEventListItem;
  t: TFunction;
  className?: string;
}) {
  const phase = useEntriesPhase(event.entriesStatus, event.entriesCloseAt);
  if (!event.entriesConfigured) return null;
  const Icon =
    phase === 'OPEN' ? PenLine : phase === 'CLOSING_SOON' ? Hourglass : Lock;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-xs font-semibold',
        phase === 'OPEN' && 'text-success',
        phase === 'CLOSING_SOON' && 'text-closing',
        phase === 'CLOSED' && 'text-ink-muted',
        className
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {t(`Pages.Event.Detail.Status.Entries.${phase}`)}
    </span>
  );
}

/**
 * Compact event row: date block, name, meta line and entries state. The whole
 * row links to the event detail (landing lists, mobile list, map side list).
 */
export function EventRow({
  event,
  t,
  dateVariant = 'weekday',
  showEntries = true,
  organizer,
  trailing,
  className,
  onHighlight,
}: {
  event: HomeEventListItem;
  t: TFunction;
  dateVariant?: 'weekday' | 'month';
  showEntries?: boolean;
  organizer?: boolean;
  trailing?: ReactNode;
  className?: string;
  onHighlight?: (eventId: string | null) => void;
}) {
  const highlight = onHighlight
    ? {
        onMouseEnter: () => onHighlight(event.id),
        onMouseLeave: () => onHighlight(null),
        onFocus: () => onHighlight(event.id),
        onBlur: () => onHighlight(null),
      }
    : {};
  return (
    <Link
      to="/events/$eventId"
      params={{ eventId: event.id }}
      data-event-id={event.id}
      className={cn(
        'group flex items-center gap-4 border-b border-line px-1 py-3.5 transition-colors hover:bg-surface focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
      {...highlight}
    >
      <EventDateBlock event={event} variant={dateVariant} />
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex min-w-0 items-center gap-2">
          <span className="line-clamp-2 font-semibold break-words text-ink sm:text-[17px]">
            {event.name}
          </span>
          {event.status === 'LIVE' ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-bold tracking-[0.04em] text-live uppercase">
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-live animate-live-pulse"
              />
              {t('Pages.Event.Detail.Status.Primary.LIVE')}
            </span>
          ) : null}
        </p>
        <EventMeta
          event={event}
          t={t}
          {...(organizer === undefined ? {} : { organizer })}
        />
        {showEntries ? <EventEntriesStatus event={event} t={t} /> : null}
      </div>
      {trailing ?? (
        <ChevronRight
          aria-hidden
          className="size-4 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5"
        />
      )}
    </Link>
  );
}
