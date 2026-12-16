import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ENDPOINTS } from '@/lib/api/endpoints';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { TFunction } from 'i18next';
import {
  Eye,
  EyeOff,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, StatusBadge } from '../../components/atoms';
import { useApi } from '../../hooks';
import { MainPageLayout } from '../../templates';
import type { EventStatusPrimary } from '../../types/event';
import { EventForm } from '../Event/Settings/EventForm';

// Types based on your API response
interface Event {
  id: string;
  name: string;
  date: string;
  location: string;
  organizer: string;
  published: boolean;
  relay: boolean;
  statusSummary: {
    primary: EventStatusPrimary;
  };
}

// The API returns { data: Event[] }
interface MyEventsResponse {
  data: Event[];
}

interface CreateEventDialogProps {
  t: TFunction;
}

// API function using apiClient
const useMyEvents = () => {
  const api = useApi();

  return useQuery<MyEventsResponse, Error>({
    queryKey: ['myEvents'],
    queryFn: () => api.get<MyEventsResponse>(ENDPOINTS.myEvents()),
  });
};

const statusLabel = (t: TFunction, status: EventStatusPrimary) =>
  t(`Pages.Event.Detail.Status.Primary.${status}`);

const formatLabel = (t: TFunction, isRelay: boolean) =>
  isRelay
    ? t('Pages.MyEvents.Format.Relay')
    : t('Pages.MyEvents.Format.Individual');

const formatDate = (value: string, language: string | undefined) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(language, {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
      });
};

const Visibility = ({ isPublic }: { isPublic: boolean }) => {
  const { t } = useTranslation('common');
  const Icon = isPublic ? Eye : EyeOff;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-sm text-ink-muted">
      <Icon aria-hidden className="size-4" />
      {isPublic ? t('Public') : t('Private')}
    </span>
  );
};

const EventActions = ({ t, event }: { t: TFunction; event: Event }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        aria-label={t('Pages.MyEvents.ActionsFor', { name: event.name })}
        onClick={e => e.stopPropagation()}
      >
        <MoreHorizontal aria-hidden className="size-4" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem asChild>
        <Link to="/events/$eventId" params={{ eventId: event.id }}>
          <Eye aria-hidden className="mr-2 size-4" />
          {t('Pages.MyEvents.ViewEvent')}
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem asChild>
        <Link to="/events/$eventId/manage/settings" params={{ eventId: event.id }}>
          <Pencil aria-hidden className="mr-2 size-4" />
          {t('Pages.Event.Operations.EditEvent')}
        </Link>
      </DropdownMenuItem>
      <DropdownMenuItem className="text-error">
        <Trash2 aria-hidden className="mr-2 size-4" />
        {/* TODO: handleClick delete event */}
        {t('Pages.Event.Operations.DeleteEvent')}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

const FetchState = ({
  t,
  isLoading,
  error,
  filtered,
}: {
  t: TFunction;
  isLoading: boolean;
  error: Error | null;
  filtered: boolean;
}) => {
  if (isLoading) {
    return (
      <div
        role="status"
        className="flex items-center justify-center py-10 text-sm text-ink-muted"
      >
        <Loader2 aria-hidden className="mr-2 size-5 animate-spin" />
        {t('Pages.MyEvents.Loading')}
      </div>
    );
  }
  if (error) {
    return (
      <div role="alert" className="py-10 text-center text-sm text-error">
        {t('Pages.MyEvents.LoadError', { message: error.message })}
      </div>
    );
  }
  return (
    <div className="py-10 text-center text-sm text-ink-muted">
      {filtered ? t('Pages.MyEvents.NoMatch') : t('Pages.MyEvents.Empty')}
    </div>
  );
};

const thClass = 'h-9 px-3 text-xs font-semibold text-ink-muted';

// Event list: table on desktop, stacked rows on mobile.
const MyEventList: React.FC<CreateEventDialogProps> = ({ t }) => {
  const { i18n } = useTranslation();
  const { data, isLoading, error } = useMyEvents();
  const [query, setQuery] = useState('');
  const language = i18n.resolvedLanguage ?? i18n.language;

  const events = data?.data ?? [];
  const normalized = query.trim().toLocaleLowerCase();
  const visible = normalized
    ? events.filter(event =>
        [event.name, event.location, event.organizer].some(value =>
          (value ?? '').toLocaleLowerCase().includes(normalized)
        )
      )
    : events;
  const showState = isLoading || !!error || visible.length === 0;
  const state = (
    <FetchState
      t={t}
      isLoading={isLoading}
      error={error}
      filtered={events.length > 0}
    />
  );

  return (
    <>
      <div className="mb-3 flex items-center justify-between gap-4 md:mb-4">
        <label className="relative block w-full md:max-w-[360px]">
          <span className="sr-only">{t('Pages.MyEvents.Search')}</span>
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted"
          />
          <Input
            type="search"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder={t('Pages.MyEvents.Search')}
            className="h-11 border-transparent bg-surface pl-9"
          />
        </label>
        {!isLoading && !error && (
          <p
            className="hidden shrink-0 text-xs font-semibold tabular-nums text-ink-muted md:block"
            aria-live="polite"
          >
            {t('Pages.MyEvents.Count', { count: visible.length })}
          </p>
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <Table>
          <TableHeader className="bg-surface [&_tr]:border-0">
            <TableRow className="hover:bg-transparent">
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Name')}
              </TableHead>
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Date')}
              </TableHead>
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Location')}
              </TableHead>
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Organizer')}
              </TableHead>
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Format')}
              </TableHead>
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Status')}
              </TableHead>
              <TableHead className={thClass}>
                {t('Pages.Event.Tables.Visibility')}
              </TableHead>
              <TableHead className={`${thClass} w-12`}>
                <span className="sr-only">
                  {t('Pages.Event.Tables.Actions')}
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {showState ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={8}>{state}</TableCell>
              </TableRow>
            ) : (
              visible.map(event => (
                <TableRow key={event.id} className="border-line">
                  <TableCell className="h-14 px-3">
                    <Link
                      to="/events/$eventId"
                      params={{ eventId: event.id }}
                      className="rounded-sm text-[15px] font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {event.name}
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-3 text-sm font-semibold tabular-nums text-ink">
                    {formatDate(event.date, language)}
                  </TableCell>
                  <TableCell className="px-3 text-sm text-ink-muted">
                    {event.location}
                  </TableCell>
                  <TableCell className="px-3 text-sm text-ink-muted">
                    {event.organizer}
                  </TableCell>
                  <TableCell className="px-3 text-sm text-ink-muted">
                    {formatLabel(t, event.relay)}
                  </TableCell>
                  <TableCell className="px-3">
                    <StatusBadge
                      status={event.statusSummary.primary}
                      label={statusLabel(t, event.statusSummary.primary)}
                    />
                  </TableCell>
                  <TableCell className="px-3">
                    <Visibility isPublic={event.published} />
                  </TableCell>
                  <TableCell className="px-3 text-right">
                    <EventActions t={t} event={event} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Mobile list */}
      <div className="md:hidden">
        {showState ? (
          state
        ) : (
          <ul className="-mx-4 divide-y divide-line border-y border-line">
            {visible.map(event => (
              <li key={event.id} className="flex gap-2 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <Link
                    to="/events/$eventId"
                    params={{ eventId: event.id }}
                    className="block rounded-sm text-base font-bold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {event.name}
                  </Link>
                  <p className="text-[13px] text-ink-muted">
                    <span className="tabular-nums">
                      {formatDate(event.date, language)}
                    </span>
                    {event.location ? ` · ${event.location}` : null}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-0.5">
                    <StatusBadge
                      status={event.statusSummary.primary}
                      label={statusLabel(t, event.statusSummary.primary)}
                    />
                    <Visibility isPublic={event.published} />
                    <span className="text-sm text-ink-muted">
                      {formatLabel(t, event.relay)}
                    </span>
                  </div>
                </div>
                <EventActions t={t} event={event} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
};

const CreateEventDialog: React.FC<CreateEventDialogProps> = ({ t }) => {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          size="lg"
          className="shrink-0 px-4 md:px-5"
          aria-label={t('Pages.Event.Operations.CreateEvent')}
        >
          <Plus aria-hidden />
          <span className="md:hidden">{t('Pages.MyEvents.AddShort')}</span>
          <span className="hidden md:inline">
            {t('Pages.Event.Operations.CreateEvent')}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('Pages.Event.Operations.CreateEvent')}</DialogTitle>
          <DialogDescription>
            {t('Pages.Event.Operations.CreateDescription')}
          </DialogDescription>
        </DialogHeader>
        <EventForm
          t={t}
          renderSubmitButton={({ isSubmitting, canSubmit }) => (
            <div className="flex justify-end gap-2 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={isSubmitting}
              >
                {t('Operations.Cancel', { ns: 'common' })}
              </Button>
              <Button
                type="submit"
                disabled={!canSubmit || isSubmitting}
                className="min-w-24"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 aria-hidden className="mr-2 animate-spin" />
                    {t('Operations.Submitting', { ns: 'common' })}
                  </>
                ) : (
                  t('Operations.Create', { ns: 'common' })
                )}
              </Button>
            </div>
          )}
        />
      </DialogContent>
    </Dialog>
  );
};

// Main page component
export const MyEventsPage = () => {
  const { t } = useTranslation();

  return (
    <MainPageLayout t={t} pageName={t('Pages.Event.MyEvents')}>
      <div className="mx-auto max-w-[1440px] px-4 py-6 md:px-8 md:py-8 lg:px-12">
        <div className="mb-4 flex items-start justify-between gap-4 md:mb-5 md:items-end">
          <div>
            <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] text-ink md:text-[40px]">
              {t('Pages.Event.MyEvents')}
            </h1>
            <p className="text-[13px] text-ink-muted md:text-[15px]">
              {t('Pages.Event.MyEventsDescription')}
            </p>
          </div>
          <CreateEventDialog t={t} />
        </div>

        <MyEventList t={t} />
      </div>
    </MainPageLayout>
  );
};
