import { EventDeviceSettingsPanel } from '../Insights/EventDeviceInsightPage';
import { gql } from '@apollo/client';
import { useQuery } from '@apollo/client/react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { AlertCircle, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BackLink, Tabs } from '../../../components/molecules';
import { useAuth } from '../../../hooks/useAuth';
import { NotAuthorizedPage } from '../../../pages';
import { MainPageLayout } from '../../../templates/MainPageLayout';
import { Event, EventFormData, StartMode } from '../../../types';
import { ClassesSettingsTab } from './ClassesSettingsTab';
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
      hundredthPrecision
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
  const { eventId } = useParams({ from: '/events/$eventId/settings' });
  const { user, isAdmin } = useAuth();
  const navigate = useNavigate();
  const search = useSearch({ strict: false }) as { tab?: string };
  const activeTab =
    search.tab === 'classes'
      ? 'classes'
      : search.tab === 'devices'
        ? 'devices'
        : search.tab === 'services'
          ? 'services'
          : search.tab === 'files'
            ? 'files'
            : 'general';

  const [password, setPassword] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<string | undefined>(undefined);

  const { loading, error, data, refetch } = useQuery<EventData>(GET_EVENT, {
    variables: { eventId },
  });

  const handleTabChange = (tabValue: string) => {
    if (tabValue === activeTab) {
      return;
    }

    navigate({
      to: `/events/${eventId}/settings`,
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
        hundredthPrecision: data.event.hundredthPrecision || false,
        published: data.event.published || false,
        ...(data.event.externalSource
          ? { externalSource: data.event.externalSource }
          : {}),
        ...(data.event.externalEventId
          ? { externalEventId: data.event.externalEventId }
          : {}),
      }
    : null;

  if (loading && !data) {
    return (
      <MainPageLayout t={t}>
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
      </MainPageLayout>
    );
  }

  if (error) {
    return (
      <MainPageLayout t={t}>
        <div className="container mx-auto px-4 py-8">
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
      </MainPageLayout>
    );
  }

  const hasEventOwnerAccess =
    !!data?.event && (user?.id === data.event.authorId || isAdmin());

  if (!data?.event || !hasEventOwnerAccess) {
    return <NotAuthorizedPage area="event" />;
  }

  return (
    <MainPageLayout t={t}>
      <div className="container mx-auto px-4 py-6 lg:py-8">
        <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:gap-8">
          <BackLink to={`/events/${eventId}`} />
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0">
              <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                {t('Pages.Event.Settings.Title')}
              </h1>
              <p className="mt-1 truncate text-sm text-ink-muted sm:text-base">
                {data.event.name}
              </p>
            </div>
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
          </div>

          <Tabs
            tabs={[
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
              {
                value: 'devices',
                label: t('Pages.Event.Settings.Tabs.Devices'),
              },
              {
                value: 'services',
                label: t('Pages.Event.Settings.Tabs.Services'),
              },
            ]}
            value={activeTab}
            onValueChange={handleTabChange}
            className="min-w-0 max-w-full space-y-6"
            listClassName="grid w-full grid-cols-5 max-w-2xl"
            triggerClassName="min-w-0 px-1 text-xs sm:px-3 sm:text-sm"
            contentClassName="min-w-0 max-w-full"
          >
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
            />
            <FilesSettingsTab key="files" t={t} eventId={eventId} />
            <ClassesSettingsTab
              key="classes"
              t={t}
              eventId={eventId}
              isRelay={data.event.relay ?? false}
              timezone={data.event.timezone || 'UTC'}
              externalSource={data.event.externalSource ?? null}
              externalEventId={data.event.externalEventId ?? null}
            />
            <EventDeviceSettingsPanel key="devices" eventId={eventId} />
            <ServicesSettingsTab
              key="services"
              t={t}
              eventId={eventId}
              event={data.event}
              onUpdated={async () => {
                await refetch();
              }}
            />
          </Tabs>
        </div>
      </div>
    </MainPageLayout>
  );
};
