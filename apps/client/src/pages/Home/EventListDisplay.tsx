import {
  Table,
  TableBody,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import type { TFunction } from 'i18next';
import { LayoutGrid, Loader2, Map as MapIcon, Table2 } from 'lucide-react';
import { type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { RadioControl } from './RadioControl';
import { EventCard } from './EventCard';
import { EventRow } from './EventListParts';
import { EventMapView } from './EventMapView';
import { EventTableRow } from './EventTableRow';
import { groupEventsByMonth, type EventListViewMode } from './eventListUtils';
import type { HomeEventListItem } from './types';

interface EventViewModeSwitcherProps {
  mapViewEnabled: boolean;
  onViewModeChange: (viewMode: EventListViewMode) => void;
  t: TFunction;
  viewMode: EventListViewMode;
}

const segmentClassName =
  'inline-flex h-full items-center gap-1.5 rounded-[3px] border border-transparent px-3 text-sm font-medium text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-line aria-pressed:bg-raised aria-pressed:font-semibold aria-pressed:text-ink';

/** Segmented card / table / map switch (map only with `ENABLE_MAP_VIEW`). */
export function EventViewModeSwitcher({
  mapViewEnabled,
  onViewModeChange,
  t,
  viewMode,
}: EventViewModeSwitcherProps) {
  const modes: {
    mode: EventListViewMode;
    icon: typeof LayoutGrid;
    label: string;
  }[] = [
    { mode: 'card', icon: LayoutGrid, label: t('Pages.Event.Tabs.Cards') },
    { mode: 'list', icon: Table2, label: t('Pages.Event.Tabs.List') },
    ...(mapViewEnabled
      ? [
          {
            mode: 'map' as const,
            icon: MapIcon,
            label: t('Pages.Event.Tabs.Map', { defaultValue: 'Map' }),
          },
        ]
      : []),
  ];

  return (
    <div
      role="group"
      aria-label={t('Pages.Home.ViewMode')}
      className="inline-flex h-10 items-center rounded-md bg-surface p-[3px]"
    >
      {modes.map(({ mode, icon: Icon, label }) => (
        <button
          key={mode}
          type="button"
          aria-pressed={viewMode === mode}
          aria-label={label}
          onClick={() => onViewModeChange(mode)}
          className={segmentClassName}
        >
          <Icon aria-hidden className="size-4" />
          <span aria-hidden className="hidden sm:inline">
            {label}
          </span>
        </button>
      ))}
    </div>
  );
}

interface EventCollectionProps {
  events: readonly HomeEventListItem[];
  mapViewEnabled: boolean;
  t: TFunction;
  viewMode: EventListViewMode;
}

export function EventCollection({
  events,
  mapViewEnabled,
  t,
  viewMode,
}: EventCollectionProps) {
  if (viewMode === 'card') {
    return <EventCardGrid events={events} />;
  }

  if (viewMode === 'list') {
    return (
      <>
        <div className="hidden md:block">
          <EventTable events={events} t={t} />
        </div>
        <div className="md:hidden">
          <EventGroupedList events={events} t={t} />
        </div>
      </>
    );
  }

  return mapViewEnabled ? <EventMapView events={[...events]} t={t} /> : null;
}

function EventCardGrid({ events }: { events: readonly HomeEventListItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {events.map((event, index) => (
        <div
          key={event.id}
          data-event-id={event.id}
          className="animate-fade-in"
          style={{ animationDelay: `${Math.min(index * 30, 300)}ms` }}
        >
          <EventCard event={event} />
        </div>
      ))}
    </div>
  );
}

/** Mobile list (m-event-discovery): rows grouped under month headings. */
export function EventGroupedList({
  events,
  t,
}: {
  events: readonly HomeEventListItem[];
  t: TFunction;
}) {
  const { i18n } = useTranslation();
  const groups = groupEventsByMonth(
    events,
    i18n.resolvedLanguage ?? i18n.language
  );

  return (
    <div className="-mx-4">
      {groups.map(group => (
        <section key={group.key} aria-label={group.label || undefined}>
          {group.label ? (
            <h3 className="border-b border-line bg-background px-4 pt-4 pb-2 text-xs font-semibold tracking-[0.1em] text-ink-muted uppercase">
              {group.label}
            </h3>
          ) : null}
          {group.events.map(event => (
            <EventRow key={event.id} event={event} t={t} className="px-4" />
          ))}
        </section>
      ))}
    </div>
  );
}

function EventTable({
  events,
  t,
}: {
  events: readonly HomeEventListItem[];
  t: TFunction;
}) {
  const headClassName =
    'h-9 text-xs font-semibold text-ink-muted whitespace-nowrap';
  return (
    <div className="overflow-hidden">
      <Table>
        <TableHeader className="bg-surface [&_tr]:border-line">
          <TableRow className="hover:bg-transparent">
            <TableHead className={headClassName}>
              {t('Pages.Event.Tables.Date')}
            </TableHead>
            <TableHead className={headClassName}>
              {t('Pages.Event.Tables.Name')}
            </TableHead>
            <TableHead className={headClassName}>
              {t('Pages.Event.Tables.Location')}
            </TableHead>
            <TableHead className={headClassName}>
              {t('Pages.Event.Form.Discipline')}
            </TableHead>
            <TableHead className={headClassName}>
              {t('Pages.Event.Tables.Status')}
            </TableHead>
            <TableHead className={headClassName}>
              {t('Pages.Event.Tables.Entries')}
            </TableHead>
            <TableHead className={cn(headClassName, 'text-right')}>
              <span className="sr-only">{t('Pages.Event.Tables.Actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map(event => (
            <EventTableRow key={event.id} t={t} event={event} />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

interface EventListInitialLoadingStateProps {
  showLabel?: boolean;
  t: TFunction;
}

export function EventListInitialLoadingState({
  showLabel = false,
  t,
}: EventListInitialLoadingStateProps) {
  if (!showLabel) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center py-12 space-y-4">
      <Loader2 className="w-8 h-8 animate-spin" />
      <p className="text-muted-foreground">
        {t('Pages.Home.Infinite.LoadingInitial')}
      </p>
    </div>
  );
}

export function EventListErrorState({
  message,
  t,
}: {
  message: string;
  t: TFunction;
}) {
  return (
    <div className="flex justify-center py-8">
      <p className="text-destructive">
        {t('Pages.Home.Infinite.LoadError', { message })}
      </p>
    </div>
  );
}

interface EventListPaginationStateProps {
  isLoadingMore: boolean;
  sentinelRef: Ref<HTMLDivElement>;
  t: TFunction;
}

export function EventListPaginationState({
  isLoadingMore,
  sentinelRef,
  t,
}: EventListPaginationStateProps) {
  return (
    <div
      ref={sentinelRef}
      className="flex flex-col items-center justify-center py-10 text-muted-foreground"
    >
      {isLoadingMore ? (
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{t('Pages.Home.Infinite.LoadingMore')}</span>
        </div>
      ) : (
        <div className="text-center text-sm">
          <span>{t('Pages.Home.Infinite.ScrollMore')}</span>
        </div>
      )}
    </div>
  );
}

export function EventListEndState({
  count,
  t,
}: {
  count: number;
  t: TFunction;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-10 text-muted-foreground">
      <p className="text-sm font-medium">
        {t('Pages.Home.Infinite.AllLoaded')}
      </p>
      <p className="text-xs">
        {t('Pages.Home.Infinite.FoundCount', { count })}
      </p>
    </div>
  );
}

export function EventListEmptyState({ t }: { t: TFunction }) {
  return (
    <div className="py-12 text-center text-muted-foreground">
      <RadioControl className="mx-auto mb-4" />
      <p className="text-sm font-medium text-ink">
        {t('Pages.Home.Infinite.NoEvents')}
      </p>
      <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed">
        {t('Pages.Home.Infinite.NoEventsHint')}
      </p>
    </div>
  );
}
