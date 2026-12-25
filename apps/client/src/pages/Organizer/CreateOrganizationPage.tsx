import { BackLink } from '@/components/molecules/BackLink';
import { PERSONAL_WORKSPACE } from '@/components/molecules/WorkspaceSwitcher';
import { Card, CardContent } from '@/components/ui/card';
import { MainPageLayout } from '@/templates/MainPageLayout';
import { toast } from '@/utils/toast';
import { useMutation } from '@apollo/client/react';
import { useNavigate } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { EMPTY_ORGANIZATION_FORM } from './organization-form';
import {
  CREATE_ORGANIZER_ORGANIZATION,
  MY_ORGANIZER_ORGANIZATIONS,
  type CreateOrganizerOrganizationData,
  type OrganizerOrganizationInput,
} from './organizer.gql';
import { OrganizationForm } from './OrganizationForm';
import { OrganizerWorkspaceHeader } from './OrganizerWorkspaceHeader';

export const CreateOrganizationPage = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [createOrganization] = useMutation<CreateOrganizerOrganizationData>(
    CREATE_ORGANIZER_ORGANIZATION,
    { refetchQueries: [{ query: MY_ORGANIZER_ORGANIZATIONS }] }
  );

  const submit = async (input: OrganizerOrganizationInput) => {
    const result = await createOrganization({ variables: { input } });
    const organization = result.data?.createOrganizerOrganization;
    if (!organization) {
      throw new Error(t('Pages.Organizer.Errors.Generic'));
    }
    toast({
      title: t('Pages.Organizer.Organization.Created'),
      variant: 'success',
    });
    await navigate({
      to: '/organizer/organizations/$organizationId',
      params: { organizationId: organization.id },
    });
  };

  return (
    <MainPageLayout t={t}>
      <div className="container mx-auto flex flex-col gap-6 px-4 py-6 lg:py-8">
        <BackLink to="/organizer" />
        <OrganizerWorkspaceHeader
          workspace={PERSONAL_WORKSPACE}
          title={t('Pages.Organizer.Organization.CreateTitle')}
          subtitle={t('Pages.Organizer.Organization.CreateDescription')}
        />
        <Card>
          <CardContent className="pt-6">
            <OrganizationForm
              mode="create"
              initialValues={EMPTY_ORGANIZATION_FORM}
              onSubmit={submit}
              submitLabel={t('Pages.Organizer.Organization.Create')}
            />
          </CardContent>
        </Card>
      </div>
    </MainPageLayout>
  );
};
