import { useQuery } from '@apollo/client/react';
import { useTranslation } from 'react-i18next';

import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';

import {
  EVENT_INTEGRATIONS,
  type EventIntegrationsData,
} from './event-integrations.gql';
import { OResultsCard } from './OResultsCard';

/** The server uploads on its own, so the shown state has to be read again. */
const POLL_MS = 10_000;

/** Services that publish the results of the event elsewhere (ADR 0030). */
export function EventIntegrationsTab({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const { data, error, refetch } = useQuery<EventIntegrationsData>(
    EVENT_INTEGRATIONS,
    {
      variables: { eventId },
      fetchPolicy: 'cache-and-network',
      pollInterval: POLL_MS,
    }
  );

  if (!data) {
    return error ? (
      <ApiErrorAlert error={error} />
    ) : (
      <SectionLoading label={t('Pages.Organizer.Loading')} />
    );
  }
  return (
    <div className="max-w-2xl space-y-6">
      {data.eventIntegrations.map(integration => (
        <OResultsCard
          key={integration.provider}
          integration={integration}
          onChanged={refetch}
        />
      ))}
    </div>
  );
}
