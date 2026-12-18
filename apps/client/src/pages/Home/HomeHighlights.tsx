import { Link } from '@tanstack/react-router';
import type { TFunction } from 'i18next';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { EventRow, getEventMetaParts } from './EventListParts';
import { getEventDateParts } from './eventListUtils';
import type { HomeEventListItem } from './types';

interface HomeHighlightsProps {
  upcoming: readonly HomeEventListItem[];
  recent: readonly HomeEventListItem[];
  loading: boolean;
  onShowTab: (tab: 'upcoming' | 'recent') => void;
  t: TFunction;
}

function SectionHeader({
  id,
  title,
  action,
  onAction,
}: {
  id: string;
  title: string;
  action: string;
  onAction: () => void;
}) {
  return (
    <div className="flex items-end justify-between gap-4 border-b border-line pb-2 md:border-ink md:pb-3">
      <h2
        id={id}
        className="text-xs font-semibold tracking-[0.1em] text-ink-muted uppercase md:text-[28px] md:leading-tight md:font-bold md:tracking-tight md:text-ink md:normal-case"
      >
        {title}
      </h2>
      <button
        type="button"
        onClick={onAction}
        className="inline-flex cursor-pointer items-center gap-1 rounded-sm text-sm font-semibold hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {action}
        <ArrowRight aria-hidden className="size-3.5" />
      </button>
    </div>
  );
}

function RecentRow({ event, t }: { event: HomeEventListItem; t: TFunction }) {
  const { i18n } = useTranslation();
  const parts = getEventDateParts(
    event,
    i18n.resolvedLanguage ?? i18n.language
  );
  const meta = getEventMetaParts(event, t);
  return (
    <li className="border-b border-line">
      <Link
        to="/events/$eventId"
        params={{ eventId: event.id }}
        search={{ tab: 'results' }}
        data-event-id={event.id}
        className="group flex items-center gap-4 px-1 py-3.5 transition-colors hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <time
          dateTime={event.dateValue}
          className="tabular hidden w-12 shrink-0 text-sm font-semibold text-ink-muted md:block"
        >
          {parts?.short ?? event.date}
        </time>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold break-words sm:text-[17px]">
            {event.name}
          </span>
          <span className="block truncate text-xs text-ink-muted">
            <time dateTime={event.dateValue} className="tabular md:hidden">
              {parts?.short ?? event.date}
              {meta.length > 0 ? ' · ' : ''}
            </time>
            {meta.join(' · ')}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold">
          <span className="md:sr-only">{t('Pages.Event.Tabs.Results')}</span>
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform group-hover:translate-x-0.5"
          />
        </span>
      </Link>
    </li>
  );
}

/** Landing lists: next events and recent results (after the LIVE panel). */
export function HomeHighlights({
  upcoming,
  recent,
  loading,
  onShowTab,
  t,
}: HomeHighlightsProps) {
  return (
    <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-12">
      <section aria-labelledby="home-upcoming-heading">
        <SectionHeader
          id="home-upcoming-heading"
          title={t('Pages.Home.Sections.Upcoming')}
          action={t('Pages.Home.Sections.Calendar')}
          onAction={() => onShowTab('upcoming')}
        />
        {upcoming.length > 0 ? (
          <ul>
            {upcoming.map(event => (
              <li key={event.id}>
                <EventRow event={event} t={t} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-6 text-sm text-ink-muted">
            {loading
              ? t('Pages.Home.Infinite.LoadingInitial')
              : t('Pages.Event.Overview.NoUpcoming')}
          </p>
        )}
      </section>

      <section aria-labelledby="home-recent-heading">
        <SectionHeader
          id="home-recent-heading"
          title={t('Pages.Home.Sections.Recent')}
          action={t('Pages.Home.Sections.Archive')}
          onAction={() => onShowTab('recent')}
        />
        {recent.length > 0 ? (
          <ul>
            {recent.map(event => (
              <RecentRow key={event.id} event={event} t={t} />
            ))}
          </ul>
        ) : (
          <p className="py-6 text-sm text-ink-muted">
            {loading
              ? t('Pages.Home.Infinite.LoadingInitial')
              : t('Pages.Event.Overview.NoRecent')}
          </p>
        )}
      </section>
    </div>
  );
}
