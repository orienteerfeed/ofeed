import { BackLink } from '@/components/molecules/BackLink';
import { Tabs } from '@/components/molecules/Tabs';
import { Badge } from '@/components/ui/badge';
import { MainPageLayout } from '@/templates/MainPageLayout';
import { useQuery } from '@apollo/client/react';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NotAuthorizedPage } from '../NotAuthorized/NotAuthorizedPage';
import { NotFoundPage } from '../NotFound/NotFoundPage';
import {
  ORGANIZER_ORGANIZATION,
  type OrganizerOrganizationData,
} from './organizer.gql';
import {
  describeApiError,
  ORGANIZER_ROLES,
  organizationCapabilities,
  sortRoles,
  type OrganizationTab,
} from './organizer.utils';
import { OrganizationBankAccountsTab } from './OrganizationBankAccountsTab';
import { OrganizationDetailsTab } from './OrganizationDetailsTab';
import { OrganizationEventsTab } from './OrganizationEventsTab';
import { OrganizationMembersTab } from './OrganizationMembersTab';
import { ApiErrorAlert, SectionLoading } from './OrganizerParts';
import { OrganizerWorkspaceHeader } from './OrganizerWorkspaceHeader';
import { useOrganizerLabels } from './useOrganizerLabels';
import { VerifiedClubBadge } from './VerifiedClubBadge';

export interface OrganizationDetailPageProps {
  organizationId: string;
  tab: OrganizationTab;
}

export const OrganizationDetailPage = ({
  organizationId,
  tab,
}: OrganizationDetailPageProps) => {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const navigate = useNavigate();
  const { data, loading, error } = useQuery<OrganizerOrganizationData>(
    ORGANIZER_ORGANIZATION,
    { variables: { id: organizationId } }
  );

  if (error && !data) {
    const info = describeApiError(error);
    if (info.kind === 'notFound') return <NotFoundPage />;
    if (info.kind === 'forbidden') return <NotAuthorizedPage area="event" />;
  }

  const organization = data?.organizerOrganization;
  const capabilities = organizationCapabilities(organization?.myRoles ?? []);

  const sections: Array<{
    value: OrganizationTab;
    label: string;
    content: ReactNode;
  }> = organization
    ? [
        {
          value: 'details',
          label: t('Pages.Organizer.Tabs.Details'),
          content: (
            <OrganizationDetailsTab
              organization={organization}
              canUpdate={capabilities.update}
              canArchive={capabilities.archive}
            />
          ),
        },
        ...(capabilities.readMembers
          ? [
              {
                value: 'members' as const,
                label: t('Pages.Organizer.Tabs.Members'),
                content: (
                  <OrganizationMembersTab
                    organizationId={organization.id}
                    capabilities={capabilities}
                  />
                ),
              },
            ]
          : []),
        ...(capabilities.readFinance
          ? [
              {
                value: 'bank-accounts' as const,
                label: t('Pages.Organizer.Tabs.BankAccounts'),
                content: (
                  <OrganizationBankAccountsTab
                    organizationId={organization.id}
                    canManage={capabilities.manageFinance}
                    defaultCurrency={organization.defaultCurrency}
                  />
                ),
              },
            ]
          : []),
        {
          value: 'events',
          label: t('Pages.Organizer.Tabs.Events'),
          content: <OrganizationEventsTab organizationId={organization.id} />,
        },
      ]
    : [];

  const activeTab = sections.some(section => section.value === tab)
    ? tab
    : 'details';

  const onTabChange = (value: string) => {
    if (value === activeTab) return;
    void navigate({
      to: '/organizer/organizations/$organizationId',
      params: { organizationId },
      search: { tab: value as OrganizationTab },
      replace: true,
    });
  };

  return (
    <MainPageLayout t={t}>
      <div className="container mx-auto flex flex-col gap-6 px-4 py-6 lg:py-8">
        <BackLink to="/organizer" />
        <OrganizerWorkspaceHeader
          workspace={organizationId}
          title={
            organization?.displayName ?? t('Pages.Organizer.Organization.Title')
          }
          subtitle={
            organization ? (
              <span className="flex flex-wrap items-center gap-2">
                <span>{labels.kind(organization.kind)}</span>
                {organization.clubVerifiedAt ? <VerifiedClubBadge /> : null}
                {sortRoles(organization.myRoles, ORGANIZER_ROLES).map(role => (
                  <Badge key={role} variant="secondary">
                    {labels.organizationRole(role)}
                  </Badge>
                ))}
              </span>
            ) : undefined
          }
        />
        {loading && !data ? (
          <SectionLoading label={t('Pages.Organizer.Loading')} />
        ) : error && !data ? (
          <ApiErrorAlert error={error} />
        ) : (
          <Tabs
            tabs={sections.map(({ value, label }) => ({ value, label }))}
            value={activeTab}
            onValueChange={onTabChange}
            className="min-w-0 max-w-full space-y-6"
            listClassName="flex h-auto w-full max-w-2xl flex-wrap justify-start"
            triggerClassName="min-w-0 px-3 text-xs sm:text-sm"
            contentClassName="min-w-0 max-w-full"
          >
            {sections.map(section => (
              <div key={section.value}>{section.content}</div>
            ))}
          </Tabs>
        )}
      </div>
    </MainPageLayout>
  );
};
