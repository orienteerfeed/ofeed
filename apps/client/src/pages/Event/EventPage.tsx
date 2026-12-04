import { Link, notFound, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import {
  ArrowLeft,
  ChartNoAxesCombined,
  ClipboardList,
  FileText,
  Loader2,
  MonitorUp,
  MoreHorizontal,
  Settings,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button, CountryFlag, StatusBadge } from '../../components/atoms';
import { EventShareQr } from '../../components/molecules/EventShareQr';
import { OrisBadge } from '../../components/molecules/OrisBadge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { config } from '../../config';
import { useAuth } from '../../hooks/useAuth';
import { useEvent } from '../../hooks/useEvent';
import {
  formatDateWithDay,
  formatStoredUtcTimeForTimezone,
  getLocaleKey,
} from '../../lib/date';
import { buildBoardEventUrl } from '../../lib/paths/externalLinks';
import PATHNAMES from '../../lib/paths/pathnames';
import { MainPageLayout } from '../../templates/MainPageLayout';
import { EventDetailTabs } from './EventDetailTabs';
import {
  EventFavoritesAction,
  EventFavoritesDialog,
} from './EventFavoritesDialog';
import {
  EventFavoritesProvider,
  useEventFavorites,
} from './EventFavoritesProvider';
import type { Event } from '@/types/event';
import { NotificationControlPanel } from './NotificationControlPanel';

interface EventPageProps {
  eventId: string;
  tab?: string | undefined;
  showFavorites?: boolean;
}

export const EventPage = ({
  eventId,
  tab,
  showFavorites = false,
}: EventPageProps) => {
  const { t } = useTranslation();
  const { event, loading, error } = useEvent(eventId);
  const navigate = useNavigate();

  useEffect(() => {
    if (event && event.id !== eventId) {
      navigate({
        to: '/events/$eventId',
        params: { eventId: event.id },
        search: previous => previous,
        replace: true,
      });
    }
  }, [event, eventId, navigate]);

  if (loading) {
    return (
      <MainPageLayout t={t} pageName={t('Templates.Routes.Events')}>
        <div className="min-h-screen flex items-center justify-center">
          <div role="status" className="flex flex-col items-center gap-4">
            <Loader2
              aria-hidden="true"
              className="h-8 w-8 animate-spin text-ink-muted"
            />
            <p className="text-ink-muted">{t('Pages.Event.Detail.Loading')}</p>
          </div>
        </div>
      </MainPageLayout>
    );
  }

  if (error) {
    console.error('Error fetching event:', error);
    return (
      <MainPageLayout t={t} pageName={t('Templates.Routes.Events')}>
        <div className="min-h-screen flex items-center justify-center">
          <div role="alert" className="text-center">
            <h2 className="text-xl font-semibold text-error mb-2">
              {t('Pages.Event.Detail.ErrorTitle')}
            </h2>
            <p className="text-ink-muted">
              {error.message || t('Pages.Event.Detail.ErrorDescription')}
            </p>
          </div>
        </div>
      </MainPageLayout>
    );
  }

  // Handle not found
  if (!event) {
    throw notFound();
  }

  return (
    <EventFavoritesProvider key={event.id} eventId={event.id}>
      <EventPageContent event={event} tab={tab} showFavorites={showFavorites} />
    </EventFavoritesProvider>
  );
};

/** Public share URL, built the same way as the settings link card. */
function buildEventShareUrl(event: Event): string {
  return new URL(
    config.PUBLIC_URL + PATHNAMES.eventDetail(event.slug || event.id).url,
    config.PUBLIC_URL
  ).toString();
}

function getStartTime(event: Event): string {
  if (!event.date) return '';
  const parsed = new Date(event.date);
  if (Number.isNaN(parsed.getTime())) return '';
  return formatStoredUtcTimeForTimezone(
    parsed.toISOString().slice(11, 19),
    event.date,
    event.timezone || 'UTC'
  ).slice(0, 5);
}

const actionButtonClass = 'h-9 px-3 text-[13px]';

function EventPageContent({
  event,
  tab,
  showFavorites,
}: Omit<EventPageProps, 'eventId'> & { event: Event }) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const favorites = useEventFavorites();
  const hasFavorites = !!favorites?.ids.size;
  const returnFocus = useRef<HTMLButtonElement>(null);
  const eventMenu = useRef<HTMLButtonElement>(null);
  const favoritesButton = useRef<HTMLButtonElement>(null);

  const { user, isAuthenticated, isAdmin } = useAuth();
  const hasEventOwnerAccess =
    isAuthenticated && user && (user.id === event.authorId || isAdmin());

  const handleSettingsClick = () => {
    navigate(PATHNAMES.eventSettings(event.id));
  };
  const handleReportClick = () => {
    navigate(PATHNAMES.eventReport(event.id));
  };
  const handleInsightsClick = () => {
    navigate(PATHNAMES.eventInsights(event.id));
  };
  const handleEntriesClick = () => {
    navigate(PATHNAMES.eventEntries(event.id));
  };
  const boardEventUrl = buildBoardEventUrl(event.id);
  const handleBoardClick = () => {
    if (!boardEventUrl) {
      return;
    }

    window.open(boardEventUrl, '_blank', 'noopener,noreferrer');
  };

  const handleFavoritesChange = (open: boolean) => {
    void navigate({
      to: window.location.pathname.startsWith('/e/')
        ? '/e/$eventId'
        : '/events/$eventId',
      params: { eventId: event.id },
      search: previous => ({
        ...previous,
        tab: tab === 'favorites' ? 'info' : (tab ?? 'info'),
        view: open ? 'favorites' : undefined,
      }),
      replace: true,
      resetScroll: false,
    });
  };

  const localeKey = getLocaleKey(i18n.language);
  const startTime = getStartTime(event);
  const disciplineLabel = event.discipline
    ? t(`Pages.Event.Form.DisciplineOptions.${event.discipline}`, {
        defaultValue: event.discipline,
      })
    : '';
  const locationLabel = [event.location, event.country?.countryName]
    .filter(Boolean)
    .join(', ');
  const subtitle = [
    locationLabel,
    disciplineLabel,
    event.organizer
      ? t('Pages.Event.Detail.OrganizedByName', { organizer: event.organizer })
      : '',
  ].filter(Boolean);
  const primaryStatus = event.statusSummary?.primary ?? 'DRAFT';

  return (
    <MainPageLayout t={t} pageName={event.name}>
      <EventFavoritesDialog
        open={!!showFavorites || tab === 'favorites'}
        onOpenChange={handleFavoritesChange}
        onCloseAutoFocus={event => {
          const target = returnFocus.current;
          if (!target?.isConnected) return;
          event.preventDefault();
          target.focus();
        }}
      />
      <section
        aria-labelledby="event-title"
        data-event-header
        className="container mx-auto px-4 pt-3 pb-3 sm:pt-7 sm:pb-5"
      >
        <div className="flex items-start gap-2 sm:items-end sm:gap-6">
          <Link
            to="/"
            aria-label={t('Back', { ns: 'common' })}
            className="-ml-2 inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
          >
            <ArrowLeft aria-hidden="true" className="size-5" />
          </Link>
          <div className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-2">
            <div className="order-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 sm:order-1">
              <StatusBadge
                status={primaryStatus}
                label={t(`Pages.Event.Detail.Status.Primary.${primaryStatus}`)}
              />
              <span className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted tabular-nums sm:text-sm">
                <CountryFlag
                  countryCode={event.country.countryCode}
                  className="h-3 w-4 shrink-0 rounded-[2px]"
                />
                <span className="first-letter:uppercase">
                  {formatDateWithDay(event.date, localeKey)}
                </span>
                {startTime && (
                  <span>
                    {'· '}
                    {t('Pages.Event.Detail.StartAt', { time: startTime })}
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2">
                <EventShareQr
                  url={buildEventShareUrl(event)}
                  fileName={`ofeed-${event.slug || event.id}-qr`}
                />
                {event.externalSource === 'ORIS' && (
                  <OrisBadge externalEventId={event.externalEventId} />
                )}
              </span>
            </div>
            <h1
              id="event-title"
              className="order-1 text-lg leading-tight font-bold tracking-tight text-ink sm:order-2 sm:text-4xl"
            >
              {event.name}
            </h1>
            {subtitle.length > 0 && (
              <p className="order-3 text-xs text-ink-muted sm:text-base">
                {subtitle.join(' · ')}
              </p>
            )}
          </div>
          <div
            role="group"
            aria-label={t('Pages.Event.Detail.Actions')}
            className="hidden max-w-[62%] flex-wrap items-center justify-end gap-2 sm:flex"
          >
            <NotificationControlPanel />
            <EventFavoritesAction
              buttonRef={favoritesButton}
              className={actionButtonClass}
              onOpen={() => {
                returnFocus.current = favoritesButton.current;
                handleFavoritesChange(true);
              }}
            />
            {boardEventUrl && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleBoardClick}
                className={actionButtonClass}
              >
                <MonitorUp aria-hidden="true" />
                {t('Pages.Event.Detail.OpenBoard')}
              </Button>
            )}
            {hasEventOwnerAccess && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleReportClick}
                  className={actionButtonClass}
                >
                  <FileText aria-hidden="true" />
                  {t('Pages.Event.Detail.Report')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleInsightsClick}
                  className={actionButtonClass}
                >
                  <ChartNoAxesCombined aria-hidden="true" />
                  {t('Pages.Insights.Title')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleEntriesClick}
                  className={actionButtonClass}
                >
                  <ClipboardList aria-hidden="true" />
                  {t('Pages.Event.Detail.EntriesManage')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleSettingsClick}
                  className={actionButtonClass}
                >
                  <Settings aria-hidden="true" />
                  {t('Settings', { ns: 'common' })}
                </Button>
              </>
            )}
          </div>
          <div className="inline-flex shrink-0 sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  ref={eventMenu}
                  className="-mr-2"
                  aria-label={t('OpenMenu', {
                    ns: 'common',
                    defaultValue: 'Open menu',
                  })}
                >
                  <MoreHorizontal aria-hidden="true" className="size-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="flex px-2 py-1.5">
                  <NotificationControlPanel />
                </div>
                {(hasFavorites || boardEventUrl || hasEventOwnerAccess) && (
                  <DropdownMenuSeparator />
                )}
                <EventFavoritesAction
                  inMenu
                  onOpen={() => {
                    returnFocus.current = eventMenu.current;
                    handleFavoritesChange(true);
                  }}
                />
                {boardEventUrl && (
                  <DropdownMenuItem onSelect={handleBoardClick}>
                    <MonitorUp aria-hidden="true" className="h-4 w-4" />
                    {t('Pages.Event.Detail.OpenBoard')}
                  </DropdownMenuItem>
                )}
                {hasEventOwnerAccess && (
                  <>
                    <DropdownMenuItem onSelect={handleReportClick}>
                      <FileText aria-hidden="true" className="h-4 w-4" />
                      {t('Pages.Event.Detail.Report')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={handleInsightsClick}>
                      <ChartNoAxesCombined
                        aria-hidden="true"
                        className="h-4 w-4"
                      />
                      {t('Pages.Insights.Title')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={handleEntriesClick}>
                      <ClipboardList aria-hidden="true" className="h-4 w-4" />
                      {t('Pages.Event.Detail.EntriesManage')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={handleSettingsClick}>
                      <Settings aria-hidden="true" className="h-4 w-4" />
                      {t('Settings', { ns: 'common' })}
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </section>

      <section className="container mx-auto px-4 pb-8">
        <EventDetailTabs t={t} event={event} defaultTab={tab} />
      </section>
    </MainPageLayout>
  );
}
