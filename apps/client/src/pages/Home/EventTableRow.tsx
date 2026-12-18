import { CountryFlag, StatusBadge } from '@/components/atoms';
import { TableCell, TableRow } from '@/components/ui/table';
import { formatTimeToHms } from '@/lib/date';
import { cn } from '@/lib/utils';
import { Link } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EventEntriesStatus } from './EventListParts';
import { getEventDateParts } from './eventListUtils';
import type { HomeEventListItem } from './types';

interface EventTableRowProps {
  t: TFunction;
  event: HomeEventListItem;
  className?: string;
  style?: React.CSSProperties;
}

/** Table view row (d-events-table). */
export function EventTableRow({
  t,
  event,
  className,
  style,
}: EventTableRowProps) {
  const { i18n } = useTranslation();
  const parts = getEventDateParts(
    event,
    i18n.resolvedLanguage ?? i18n.language
  );
  const discipline = t(
    `Pages.Event.Form.DisciplineOptions.${event.discipline}`,
    { defaultValue: '' }
  );

  return (
    <TableRow
      className={cn('border-line hover:bg-surface', className)}
      style={style}
      data-event-id={event.id}
    >
      <TableCell className="py-3.5 align-middle whitespace-nowrap">
        <time
          dateTime={event.dateValue}
          className="tabular block font-semibold"
        >
          {parts ? (
            <>
              <span className="capitalize">{parts.weekday}</span> {event.date}
            </>
          ) : (
            event.date
          )}
        </time>
        {event.zeroTime ? (
          <span className="tabular block text-xs text-ink-muted">
            {formatTimeToHms(event.zeroTime, { dropZeroSeconds: true })}
          </span>
        ) : null}
      </TableCell>

      <TableCell className="min-w-56 py-3.5">
        <Link
          to="/events/$eventId"
          params={{ eventId: event.id }}
          className="rounded-sm font-semibold break-words hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {event.name}
        </Link>
        {event.organizer ? (
          <div className="text-xs text-ink-muted">{event.organizer}</div>
        ) : null}
      </TableCell>

      <TableCell className="py-3.5 text-ink-muted">
        <div className="flex items-center gap-2">
          {event.country?.countryCode ? (
            <CountryFlag
              countryCode={event.country.countryCode.toLowerCase()}
              size="xs"
              className="shrink-0"
            />
          ) : null}
          <span className="line-clamp-1" title={event.country?.countryName}>
            {event.location || event.country?.countryName || '—'}
          </span>
        </div>
      </TableCell>

      <TableCell className="py-3.5 text-ink-muted">
        <span className="block">{discipline || '—'}</span>
        <span className="block text-xs">{event.sport.name}</span>
      </TableCell>

      <TableCell className="py-3.5">
        <StatusBadge
          status={event.status}
          label={t(`Pages.Event.Detail.Status.Primary.${event.status}`)}
        />
      </TableCell>

      <TableCell className="py-3.5">
        <EventEntriesStatus event={event} t={t} />
        {!event.entriesConfigured ? (
          <span className="text-ink-muted">—</span>
        ) : null}
      </TableCell>

      <TableCell className="py-3.5 text-right whitespace-nowrap">
        <span className="inline-flex items-center gap-4 text-sm">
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
            className="inline-flex items-center gap-1 rounded-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t('Pages.Event.Tabs.Detail')}
            <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </span>
      </TableCell>
    </TableRow>
  );
}
