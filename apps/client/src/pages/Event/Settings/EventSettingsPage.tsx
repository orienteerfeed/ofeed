import { EventDeviceSettingsPanel } from '../Insights/EventDeviceInsightPage';
import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { canPublishLiveResults } from '@repo/event-core';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tabs } from '../../../components/molecules';
import { useAuth } from '../../../hooks/useAuth';
import { useEventAccess } from '../../../hooks/useEventAccess';
import { NotAuthorizedPage } from '../../../pages';
import { EventManageLayout } from '@/templates/EventManageLayout';
import { Event, EventFormData, StartMode } from '../../../types';
import { ClassesSettingsTab } from './ClassesSettingsTab';
import { CoursesSettingsTab } from './CoursesSettingsTab';
import { EventCashdeskCard } from './EventCashdeskCard';
import { EventDataSourceCard } from './EventDataSourceCard';
import { EventIntegrationsTab } from './EventIntegrationsTab';
import { EventIofExportCard } from './EventIofExportCard';
import { EventStaffSettingsTab } from './EventStaffSettingsTab';
import { EventTimingPrecisionCard } from './EventTimingPrecisionCard';
import { ExternalSyncTab } from './ExternalSyncTab';
import { EventVisibilityCard } from './EventVisibilityCard';
import { FilesSettingsTab } from './FilesSettingsTab';
import { GeneralSettingsTab } from './GeneralSettingsTab';
import { ServicesSettingsTab } from './ServicesSettingsTab';

interface EventData {
  event: Event;
}

// GraphQL query
export const GET_EVENT = gql`
  query Event($eventId: String!) {
    event(id: $eventId) {
      id
      slug
      name
      featuredImage
      organizer
      location
      latitude
      longitude
      country {
        countryCode
        countryName
      }
      sportId
      date
      timezone
      discipline
      externalSource
      externalEventId
      dataSource
      entriesOpenAt
      entriesCloseAt
      splitPublicationMode
      splitPublicationAt
      resultsOfficialAt
      resultsOfficialManuallySetAt
      ranking
      coefRanking
      eventFormat
      defaultStartMode
      currency
      relay
      published
      authorId
      classes {
        id
        name
      }
      eventPassword {
        password
        expiresAt
      }
      meosEventBindings {
        id
      }
    }
  }
`;

export const EventSettingsPage = () => {
  const { t } = useTranslation();
  const { eventId } = useParams({ from: '/events/$eventId/manage/settings' });
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { tab?: string };
  const access = useEventAccess(eventId);

  const [password, setPassword] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<string | undefined>(undefined);

  // `errorPolicy: 'all'` keeps the event for staff without owner access:
  // `eventPassword` is owner-only and fails as a field error for them.
  const { loading, error, data, refetch } = useQuery<EventData>(GET_EVENT, {
    variables: { eventId },
    errorPolicy: 'all',
  });

  const hasEventOwnerAccess =
    !!data?.event &&
    (user?.id === data.event.authorId ||
      isAdmin() ||
      access.roles.includes('OWNER'));
  const canSeeTeam = access.can('event.members.read');
  const canSeeTiming = access.can('event.read');
  const orisEventId =
    data?.event?.externalSource === 'ORIS'
      ? (data.event.externalEventId ?? null)
      : null;
  // ADR 0022: ORIS synchronization only when ORIS is the chosen data source;
  // a QuickEvent event takes ORIS entries through QuickEvent.
  const canSeeSync =
    orisEventId !== null &&
    data?.event?.dataSource === 'ORIS' &&
    access.can('event.integrations.manage');
  // ADR 0030: timing software publishes its results itself.
  const canSeeIntegrations =
    canPublishLiveResults(data?.event?.dataSource ?? null) &&
    access.can('event.integrations.manage');
  // Other sources own their courses; OFeed lets the organizer edit them.
  const canEditCourses = data?.event?.dataSource === 'OFEED';
  const ownerTabs = [
    'general',
    'files',
    'classes',
    ...(canEditCourses ? ['courses'] : []),
    'devices',
    'services',
  ];
  const availableTabs = [
    ...(hasEventOwnerAccess ? ownerTabs : []),
    ...(canSeeTeam ? ['team'] : []),
    ...(canSeeTiming ? ['timing', 'source'] : []),
    ...(canSeeSync ? ['sync'] : []),
    ...(canSeeIntegrations ? ['integrations'] : []),
  ];
  const activeTab =
    search.tab && availableTabs.includes(search.tab)
      ? search.tab
      : (availableTabs[0] ?? 'general');

  const handleTabChange = (tabValue: string) => {
    if (tabValue === activeTab) {
      return;
    }

    navigate({
      to: `/events/${eventId}/manage/settings`,
      search: { tab: tabValue },
      replace: true,
    });
  };

  useEffect(() => {
    if (data?.event?.eventPassword) {
      setPassword(data.event.eventPassword.password ?? '');
      setExpiresAt(data.event.eventPassword.expiresAt ?? undefined);
    } else {
      setPassword('');
      setExpiresAt(undefined);
    }
  }, [
    data?.event?.eventPassword?.password,
    data?.event?.eventPassword?.expiresAt,
  ]);

  const handleEventDataDeleted = () => {
    setPassword('');
    setExpiresAt(undefined);
  };

  // Create initialData for EventInfoCard
  const initialData: Partial<EventFormData> | null = data?.event
    ? {
        id: data.event.id,
        name: data.event.name,
        featuredImage: data.event.featuredImage,
        sportId: data.event.sportId,
        date: data.event.date ? data.event.date.slice(0, 10) : '',
        timezone: data.event.timezone || 'Europe/Prague',
        organizer: data.event.organizer,
        location: data.event.location,
        latitude: data.event.latitude,
        longitude: data.event.longitude,
        countryCode: data.event.country?.countryCode || '',
        zeroTime: data.event.date
          ? new Date(data.event.date).toISOString().slice(11, 19)
          : '',
        discipline: data.event.discipline,
        defaultStartMode:
          (data.event.defaultStartMode as StartMode | undefined) ?? 'StartList',
        currency: data.event.currency ?? '',
        ranking: data.event.ranking || false,
        coefRanking: data.event.coefRanking,
        relay: data.event.relay || false,
        published: data.event.published || false,
        ...(data.event.externalSource
          ? { externalSource: data.event.externalSource }
          : {}),
        ...(data.event.externalEventId
          ? { externalEventId: data.event.externalEventId }
          : {}),
      }
    : null;

  if ((loading && !data) || (access.loading && !hasEventOwnerAccess)) {
    return (
      <EventManageLayout eventId={eventId} active="settings">
        <div
          role="status"
          className="flex min-h-[60vh] items-center justify-center"
        >
          <div className="flex flex-col items-center gap-4">
            <Loader2
              aria-hidden
              className="h-8 w-8 animate-spin text-ink-muted"
            />
            <p className="text-ink-muted">
              {t('Pages.Event.Settings.Loading')}
            </p>
          </div>
        </div>
      </EventManageLayout>
    );
  }

  if (error && !data?.event) {
    return (
      <EventManageLayout eventId={eventId} active="settings">
        <div>
          <div
            role="alert"
            className="mx-auto flex max-w-xl items-start gap-3 rounded-xl border border-error/50 bg-raised p-4 text-ink"
          >
            <AlertCircle
              aria-hidden
              className="mt-0.5 h-5 w-5 shrink-0 text-error"
            />
            <p>
              {t('Pages.Event.Settings.ErrorLoading', {
                message: error.message,
              })}
            </p>
          </div>
        </div>
      </EventManageLayout>
    );
  }

  if (!data?.event || availableTabs.length === 0) {
    return <NotAuthorizedPage area="event" />;
  }

  return (
    <EventManageLayout eventId={eventId} active="settings">
      <div>
        <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:gap-8">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                {t('Pages.Event.Settings.Title')}
              </h1>
              <p className="mt-1 truncate text-sm text-ink-muted sm:text-base">
                {data.event.name}
              </p>
            </div>
            {hasEventOwnerAccess ? (
              <div className="sm:ml-auto">
                <EventVisibilityCard
                  t={t}
                  eventId={eventId}
                  isPublished={data.event.published}
                  onUpdated={async () => {
                    await refetch();
                  }}
                />
              </div>
            ) : null}
          </div>

          <Tabs
            tabs={[
              ...(hasEventOwnerAccess
                ? [
                    {
                      value: 'general',
                      label: t('Pages.Event.Settings.Tabs.General'),
                    },
                    {
                      value: 'files',
                      label: t('Pages.Event.Settings.Tabs.Files'),
                    },
                    {
                      value: 'classes',
                      label: t('Pages.Event.Settings.Tabs.Classes'),
                    },
                    ...(canEditCourses
                      ? [
                          {
                            value: 'courses',
                            label: t('Pages.Event.Settings.Tabs.Courses'),
                          },
                        ]
                      : []),
                    {
                      value: 'devices',
                      label: t('Pages.Event.Settings.Tabs.Devices'),
                    },
                    {
                      value: 'services',
                      label: t('Pages.Event.Settings.Tabs.Services'),
                    },
                  ]
                : []),
              ...(canSeeTeam
                ? [
                    {
                      value: 'team',
                      label: t('Pages.Event.Settings.Tabs.Team'),
                    },
                  ]
                : []),
              ...(canSeeTiming
                ? [
                    {
                      value: 'timing',
                      label: t('Pages.Event.Settings.Tabs.Timing'),
                    },
                    {
                      value: 'source',
                      label: t('Pages.Event.Settings.Tabs.DataSource'),
                    },
                  ]
                : []),
              ...(canSeeSync
                ? [
                    {
                      value: 'sync',
                      label: t('Pages.Event.Settings.Tabs.Sync'),
                    },
                  ]
                : []),
              ...(canSeeIntegrations
                ? [
                    {
                      value: 'integrations',
                      label: t('Pages.Event.Settings.Tabs.Integrations'),
                    },
                  ]
                : []),
            ]}
            value={activeTab}
            onValueChange={handleTabChange}
            className="min-w-0 max-w-full space-y-6"
            listClassName="flex h-auto w-max max-w-full justify-start overflow-x-auto [scrollbar-width:thin]"
            triggerClassName="shrink-0 px-2 text-xs sm:px-3 sm:text-sm"
            contentClassName="min-w-0 max-w-full"
          >
            {[
              ...(hasEventOwnerAccess
                ? [
                    <GeneralSettingsTab
                      key="general"
                      t={t}
                      eventId={eventId}
                      event={data.event}
                      initialData={initialData}
                      password={password}
                      expiresAt={expiresAt}
                      onPasswordUpdate={setPassword}
                      onEventDataDeleted={handleEventDataDeleted}
                      refetch={refetch}
                    />,
                    <FilesSettingsTab key="files" t={t} eventId={eventId} />,
                    <ClassesSettingsTab
                      key="classes"
                      t={t}
                      eventId={eventId}
                      isRelay={data.event.relay ?? false}
                      timezone={data.event.timezone || 'UTC'}
                      externalSource={data.event.externalSource ?? null}
                      externalEventId={data.event.externalEventId ?? null}
                      dataSource={data.event.dataSource ?? null}
                    />,
                    ...(canEditCourses
                      ? [<CoursesSettingsTab key="courses" eventId={eventId} />]
                      : []),
                    <EventDeviceSettingsPanel
                      key="devices"
                      eventId={eventId}
                    />,
                    <ServicesSettingsTab
                      key="services"
                      t={t}
                      eventId={eventId}
                      event={data.event}
                      onUpdated={async () => {
                        await refetch();
                      }}
                    />,
                  ]
                : []),
              ...(canSeeTeam
                ? [
                    <div key="team" className="space-y-6">
                      <EventStaffSettingsTab
                        eventId={eventId}
                        access={access}
                      />
                      {access.can('payments.read') && (
                        <EventCashdeskCard
                          eventId={eventId}
                          canUpdate={access.can('payments.refund')}
                        />
                      )}
                    </div>,
                  ]
                : []),
              ...(canSeeTiming
                ? [
                    <EventTimingPrecisionCard
                      key="timing"
                      eventId={eventId}
                      canUpdate={access.can('event.update')}
                    />,
                    <div key="source" className="space-y-6">
                      <EventDataSourceCard
                        eventId={eventId}
                        canUpdate={access.can('event.integrations.manage')}
                        onChanged={() => refetch()}
                      />
                      <EventIofExportCard eventId={eventId} can={access.can} />
                    </div>,
                  ]
                : []),
              ...(canSeeSync && orisEventId
                ? [
                    <ExternalSyncTab
                      key="sync"
                      eventId={eventId}
                      externalEventId={orisEventId}
                    />,
                  ]
                : []),
              ...(canSeeIntegrations
                ? [
                    <EventIntegrationsTab
                      key="integrations"
                      eventId={eventId}
                    />,
                  ]
                : []),
            ]}
          </Tabs>
        </div>
      </div>
    </EventManageLayout>
  );
};
