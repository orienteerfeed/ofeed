import { PERSONAL_WORKSPACE } from '@/components/molecules/WorkspaceSwitcher';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { MainPageLayout } from '@/templates/MainPageLayout';
import { useQuery } from '@apollo/client/react';
import { Link } from '@tanstack/react-router';
import { Building2, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  MY_ORGANIZER_ORGANIZATIONS,
  ORGANIZER_EVENTS,
  type MyOrganizerOrganizationsData,
  type OrganizerEventsData,
} from './organizer.gql';
import { ORGANIZER_ROLES, sortRoles } from './organizer.utils';
import {
  ApiErrorAlert,
  OrganizerEventsTable,
  SectionLoading,
} from './OrganizerParts';
import { OrganizerWorkspaceHeader } from './OrganizerWorkspaceHeader';
import { useOrganizerLabels } from './useOrganizerLabels';
import { VerifiedClubBadge } from './VerifiedClubBadge';

/** Personal workspace: own events and the organizations of the user. */
export const OrganizerWorkspacePage = () => {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const organizations = useQuery<MyOrganizerOrganizationsData>(
    MY_ORGANIZER_ORGANIZATIONS
  );
  const events = useQuery<OrganizerEventsData>(ORGANIZER_EVENTS, {
    variables: { organizationId: null },
  });

  return (
    <MainPageLayout t={t}>
      <div className="container mx-auto flex flex-col gap-8 px-4 py-6 lg:py-8">
        <OrganizerWorkspaceHeader
          workspace={PERSONAL_WORKSPACE}
          title={t('Pages.Organizer.Workspace.PersonalTitle')}
          subtitle={t('Pages.Organizer.Workspace.PersonalDescription')}
          actions={
            <Button asChild>
              <Link to="/organizer/organizations/new">
                <Plus aria-hidden className="h-4 w-4" />
                {t('Pages.Organizer.Organization.Create')}
              </Link>
            </Button>
          }
        />

        <section
          aria-labelledby="organizer-organizations"
          className="space-y-3"
        >
          <h2 id="organizer-organizations" className="text-lg font-semibold">
            {t('Pages.Organizer.Workspace.Organizations')}
          </h2>
          {organizations.loading && !organizations.data ? (
            <SectionLoading label={t('Pages.Organizer.Loading')} />
          ) : organizations.error ? (
            <ApiErrorAlert error={organizations.error} />
          ) : (organizations.data?.myOrganizerOrganizations.length ?? 0) ===
            0 ? (
            <p className="text-sm text-ink-muted">
              {t('Pages.Organizer.Workspace.NoOrganizations')}
            </p>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {organizations.data?.myOrganizerOrganizations.map(
                organization => (
                  <li key={organization.id}>
                    <Card className="h-full">
                      <CardHeader>
                        <CardTitle className="flex items-center gap-2">
                          <Building2 aria-hidden className="h-5 w-5" />
                          <Link
                            to="/organizer/organizations/$organizationId"
                            params={{ organizationId: organization.id }}
                            className="hover:underline"
                          >
                            {organization.displayName}
                          </Link>
                        </CardTitle>
                        <CardDescription>
                          {labels.kind(organization.kind)}
                        </CardDescription>
                      </CardHeader>
                      <CardContent className="flex flex-wrap gap-1.5">
                        {organization.clubVerifiedAt ? (
                          <VerifiedClubBadge />
                        ) : null}
                        {sortRoles(organization.myRoles, ORGANIZER_ROLES).map(
                          role => (
                            <Badge key={role} variant="secondary">
                              {labels.organizationRole(role)}
                            </Badge>
                          )
                        )}
                      </CardContent>
                    </Card>
                  </li>
                )
              )}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="organizer-personal-events"
          className="space-y-3"
        >
          <h2 id="organizer-personal-events" className="text-lg font-semibold">
            {t('Pages.Organizer.Workspace.PersonalEvents')}
          </h2>
          {events.loading && !events.data ? (
            <SectionLoading label={t('Pages.Organizer.Loading')} />
          ) : events.error ? (
            <ApiErrorAlert error={events.error} />
          ) : (
            <OrganizerEventsTable events={events.data?.organizerEvents ?? []} />
          )}
        </section>
      </div>
    </MainPageLayout>
  );
};
