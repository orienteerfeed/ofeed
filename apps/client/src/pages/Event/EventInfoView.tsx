import { EventorIcon } from '@/assets/icons';
import { EventCover } from '@/components/atoms/EventCover';
import { StatusBadge } from '@/components/atoms/StatusBadge';
import { OrisLogo } from '@/components/molecules/OrisBadge';
import { Button } from '@/components/ui/button';
import { useEntriesPhase } from '@/hooks/useEntriesPhase';
import {
  formatDate,
  formatStoredUtcTimeForTimezone,
  getLocaleKey,
} from '@/lib/date';
import {
  hasDisplayableCourseClimb,
  hasDisplayableCourseLength,
} from '@/lib/course-info';
import { resolveFeaturedImageUrl } from '@/lib/images';
import {
  buildExternalEventUrl,
  externalEventSystems,
  type ExternalEventSystemProvider,
} from '@/lib/paths/externalLinks';
import { cn } from '@/lib/utils';
import { Event } from '@/types/event';
import { Link, useLocation } from '@tanstack/react-router';
import {
  ArrowUpRight,
  Calendar,
  CircleCheck,
  CircleDashed,
  Hourglass,
  Clock,
  Info,
  MapPin,
  Trophy,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { CountryFlag } from '../../components/atoms';
import { Alert } from '../../components/organisms';
import { EventEntriesView } from './Entries';

interface EventInfoViewProps {
  event: Event;
}

function InfoSection({
  icon: Icon,
  title,
  children,
  className,
  id,
  sectionRef,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
  className?: string;
  id?: string;
  sectionRef?: React.Ref<HTMLElement>;
}) {
  const headingId = React.useId();
  return (
    <section
      id={id}
      ref={sectionRef}
      aria-labelledby={headingId}
      className={cn(
        'rounded-xl border border-line bg-raised p-4 sm:p-6',
        className
      )}
    >
      <h2
        id={headingId}
        className="mb-4 flex items-center gap-2 text-base font-bold text-ink sm:text-lg"
      >
        <Icon aria-hidden="true" className="size-4 text-ink-muted" />
        {title}
      </h2>
      {children}
    </section>
  );
}

function Fact({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon aria-hidden="true" className="mt-0.5 size-4 text-ink-muted" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold tracking-[0.04em] text-ink-muted uppercase">
          {label}
        </div>
        <div className="mt-0.5 text-ink">{children}</div>
      </div>
    </div>
  );
}

const pillClass =
  'inline-flex h-6 items-center gap-1.5 rounded-md border px-2 text-xs font-semibold';

export function EventInfoView({ event }: EventInfoViewProps) {
  const { t, i18n } = useTranslation();
  const localeKey = getLocaleKey(i18n.language);

  // Entries are shown only for non-relay events with configured entries.
  const entriesEnabled =
    !event.relay && Boolean(event.statusSummary?.entriesConfigured);
  const hash = useLocation({ select: location => location.hash });
  const entriesRef = React.useRef<HTMLElement>(null);

  React.useEffect(() => {
    if (!entriesEnabled || hash !== 'entries') return;

    // The event is loaded outside the route loader, so the anchor may mount
    // after the router has already committed navigation.
    const frame = requestAnimationFrame(() => {
      entriesRef.current?.scrollIntoView({ block: 'start' });
    });
    return () => cancelAnimationFrame(frame);
  }, [entriesEnabled, event.id, hash]);

  const sortedClasses = React.useMemo(() => {
    if (!event.classes) return [];
    return [...event.classes].sort((a, b) => a.name.localeCompare(b.name));
  }, [event.classes]);

  const externalProvider: ExternalEventSystemProvider =
    event.externalSource === 'EVENTOR' ? 'EVENTOR' : 'ORIS';
  const externalEventUrl = buildExternalEventUrl(
    event.externalSource,
    event.externalEventId
  );
  const externalProviderLabel = externalEventSystems[externalProvider].label;

  const getPrimaryStatusText = (status: typeof event.statusSummary.primary) => {
    switch (status) {
      case 'DONE':
        return t('Pages.Event.Detail.StatusText.Primary.DONE');
      case 'LIVE':
        return t('Pages.Event.Detail.StatusText.Primary.LIVE');
      case 'UPCOMING':
        return t('Pages.Event.Detail.StatusText.Primary.UPCOMING');
      default:
        return t('Pages.Event.Detail.StatusText.Primary.DRAFT');
    }
  };

  const getStatusText = () => {
    if (
      event.statusSummary.results === 'UNOFFICIAL' ||
      event.statusSummary.results === 'OFFICIAL'
    ) {
      return t(
        `Pages.Event.Detail.Status.Results.${event.statusSummary.results}`,
        event.statusSummary.results === 'OFFICIAL'
          ? 'Final results'
          : 'Unofficial results'
      );
    }

    return getPrimaryStatusText(event.statusSummary.primary);
  };

  const primaryStatus = event.statusSummary.primary ?? 'DRAFT';
  const officialResultsProvider =
    event.statusSummary.officialResultsSource === 'EVENTOR'
      ? 'EVENTOR'
      : event.statusSummary.officialResultsSource === 'ORIS'
        ? 'ORIS'
        : null;
  const showResultsBadge = event.statusSummary.results === 'LIVE';
  const entriesPhase = useEntriesPhase(
    event.statusSummary.entries,
    event.entriesCloseAt
  );

  return (
    <div className="space-y-4 sm:space-y-6">
      <InfoSection icon={Info} title={t('Pages.Event.Detail.EventInformation')}>
        <div className="flex flex-col gap-5 md:flex-row">
          <EventCover
            eventId={event.id}
            imageUrl={resolveFeaturedImageUrl(event.featuredImage)}
            alt={event.name}
            className="aspect-[5/2] w-full shrink-0 rounded-xl border border-line md:aspect-[16/9] md:w-64"
          />
          <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-3">
            <Fact icon={Calendar} label={t('Pages.Event.Detail.Date')}>
              <div className="font-semibold tabular-nums">
                {formatDate(event.date, localeKey)}
              </div>
              {event.date && (
                <div className="mt-1 text-sm text-ink-muted tabular-nums">
                  {t('Pages.Event.Detail.ZeroTime')}:{' '}
                  {formatStoredUtcTimeForTimezone(
                    new Date(event.date).toISOString().slice(11, 19),
                    event.date,
                    event.timezone || 'UTC'
                  )}
                </div>
              )}
            </Fact>

            <Fact icon={MapPin} label={t('Pages.Event.Detail.Location')}>
              <div className="font-semibold">{event.location}</div>
              <div className="mt-1 flex items-center gap-2">
                <CountryFlag
                  countryCode={event.country.countryCode}
                  className="h-4 w-6"
                />
                <span className="text-sm text-ink-muted">
                  {event.country.countryName}
                </span>
              </div>
            </Fact>

            {event.organizer && (
              <Fact icon={Users} label={t('Pages.Event.Detail.Organizer')}>
                <div className="font-semibold">{event.organizer}</div>
              </Fact>
            )}
          </div>
        </div>

        <div className="mt-6 border-t border-line pt-5">
          <div className="text-xs font-semibold tracking-[0.04em] text-ink-muted uppercase">
            {t('Pages.Event.Detail.Classes')}
          </div>
          <ul className="mt-3 flex flex-wrap gap-2">
            {sortedClasses.map(cls => {
              const showLength = hasDisplayableCourseLength(cls.length);
              const showClimb = hasDisplayableCourseClimb(cls);

              return (
                <li key={cls.id}>
                  <Link
                    to="/events/$eventId"
                    params={{ eventId: event.id }}
                    search={{ tab: 'results', class: cls.name }}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-sm font-semibold text-ink transition-colors hover:border-line-strong hover:bg-sunk focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {cls.name}
                    {(showLength || showClimb) && (
                      <span className="hidden text-xs font-normal text-ink-muted tabular-nums sm:inline">
                        {showLength && ` · ${cls.length ?? 0} m`}
                        {showClimb && ` · ${cls.climb ?? 0} m`}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
          {(externalEventUrl || event.statusSummary.officialResultsUrl) && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {externalEventUrl && (
                <Button asChild variant="outline" className="h-9 px-3">
                  <a
                    href={externalEventUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('Pages.Event.Detail.OpenInExternalSystem', {
                      provider: externalProviderLabel,
                    })}
                  >
                    {externalProvider === 'EVENTOR' ? (
                      <EventorIcon
                        aria-hidden="true"
                        className="!h-4 !w-auto"
                      />
                    ) : (
                      <OrisLogo className="h-4" />
                    )}
                    <ArrowUpRight aria-hidden="true" />
                  </a>
                </Button>
              )}

              {event.statusSummary.officialResultsUrl &&
                officialResultsProvider && (
                  <Button asChild variant="outline" className="h-9 px-3">
                    <a
                      href={event.statusSummary.officialResultsUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t(
                        'Pages.Event.Detail.OfficialResultsLink',
                        'Official results'
                      )}
                      <ArrowUpRight aria-hidden="true" />
                    </a>
                  </Button>
                )}
            </div>
          )}
        </div>

        {(event.relay || event.ranking) && (
          <div className="mt-6 grid gap-5 border-t border-line pt-5 sm:grid-cols-2">
            {event.relay && (
              <Fact icon={Trophy} label={t('Pages.Event.Detail.Format')}>
                <span className={cn(pillClass, 'border-line bg-surface')}>
                  {t('Pages.Event.Detail.RelayRace')}
                </span>
              </Fact>
            )}
            {event.ranking && (
              <Fact icon={Trophy} label={t('Pages.Event.Detail.Ranking')}>
                <div className="font-semibold">{event.ranking}</div>
                {event.coefRanking && (
                  <div className="text-sm text-ink-muted tabular-nums">
                    {t('Pages.Event.Detail.Coefficient')}: {event.coefRanking}
                  </div>
                )}
              </Fact>
            )}
          </div>
        )}
      </InfoSection>

      {entriesEnabled && (
        <InfoSection
          id="entries"
          sectionRef={entriesRef}
          icon={UserPlus}
          title={t('Pages.Event.Tabs.Entries')}
          className="scroll-mt-24"
        >
          <EventEntriesView event={event} />
        </InfoSection>
      )}

      <InfoSection icon={Clock} title={t('Pages.Event.Detail.EventStatus')}>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            status={primaryStatus}
            label={t(`Pages.Event.Detail.Status.Primary.${primaryStatus}`)}
          />
          {showResultsBadge && (
            <span className={cn(pillClass, 'border-live/40 text-live')}>
              <span
                aria-hidden="true"
                className="size-1.5 rounded-full bg-live animate-live-pulse"
              />
              {t(
                `Pages.Event.Detail.Status.Results.${event.statusSummary.results}`
              )}
            </span>
          )}
          {event.statusSummary.entriesConfigured && (
            <span
              className={cn(
                pillClass,
                entriesPhase === 'OPEN' && 'border-success/40 text-success',
                entriesPhase === 'CLOSING_SOON' &&
                  'border-closing/50 bg-closing/10 text-closing',
                entriesPhase === 'CLOSED' && 'border-line text-ink-muted'
              )}
            >
              {entriesPhase === 'OPEN' ? (
                <CircleCheck aria-hidden="true" className="size-3.5" />
              ) : entriesPhase === 'CLOSING_SOON' ? (
                <Hourglass aria-hidden="true" className="size-3.5" />
              ) : (
                <CircleDashed aria-hidden="true" className="size-3.5" />
              )}
              {t(`Pages.Event.Detail.Status.Entries.${entriesPhase}`)}
            </span>
          )}
        </div>

        <p className="mt-3 text-sm text-ink-muted">{getStatusText()}</p>

        {!event.published && (
          <Alert
            className="mt-3"
            severity="warning"
            variant="outlined"
            title={t('Pages.Event.Detail.Alert.UnpublishedTitle')}
          >
            {t('Pages.Event.Detail.Alert.UnpublishedDescription')}
          </Alert>
        )}
      </InfoSection>

      <InfoSection
        icon={MapPin}
        title={t('Pages.Event.Detail.AdditionalDetails')}
      >
        <dl className="grid grid-cols-1 gap-4 text-sm md:grid-cols-2">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-ink-muted">{t('Pages.Event.Detail.Sport')}:</dt>
            <dd className="font-semibold text-ink capitalize">
              {event.sport.name}
            </dd>
          </div>
          <div className="flex min-w-0 flex-wrap gap-x-2">
            <dt className="text-ink-muted">
              {t('Pages.Event.Detail.EventId')}:
            </dt>
            <dd className="min-w-0 font-semibold break-all text-ink tabular-nums">
              {event.id}
            </dd>
          </div>
          {event.authorId && (
            <div className="flex flex-wrap gap-x-2">
              <dt className="text-ink-muted">
                {t('Pages.Event.Detail.Author')}:
              </dt>
              <dd className="font-semibold text-ink">
                {event.user?.firstname} {event.user?.lastname}
              </dd>
            </div>
          )}
        </dl>
      </InfoSection>
    </div>
  );
}
