import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useQuery } from '@apollo/client/react';
import { useTranslation } from 'react-i18next';
import { ORGANIZER_EVENTS, type OrganizerEventsData } from './organizer.gql';
import {
  ApiErrorAlert,
  OrganizerEventsTable,
  SectionLoading,
} from './OrganizerParts';

export function OrganizationEventsTab({
  organizationId,
}: {
  organizationId: string;
}) {
  const { t } = useTranslation();
  const { data, loading, error } = useQuery<OrganizerEventsData>(
    ORGANIZER_EVENTS,
    { variables: { organizationId } }
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Organizer.Events.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Organizer.Events.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {loading && !data ? (
          <SectionLoading label={t('Pages.Organizer.Loading')} />
        ) : error && !data ? (
          <ApiErrorAlert error={error} />
        ) : (
          <OrganizerEventsTable events={data?.organizerEvents ?? []} />
        )}
      </CardContent>
    </Card>
  );
}
