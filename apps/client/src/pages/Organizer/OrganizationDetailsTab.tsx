import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { toast } from '@/utils/toast';
import { useMutation } from '@apollo/client/react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  changedOrganizationInput,
  organizationToFormValues,
  validateOrganizationForm,
} from './organization-form';
import {
  MY_ORGANIZER_ORGANIZATIONS,
  UPDATE_ORGANIZER_ORGANIZATION,
  type OrganizerOrganization,
  type OrganizerOrganizationInput,
  type UpdateOrganizerOrganizationData,
} from './organizer.gql';
import { OrganizationDangerZone } from './OrganizationDangerZone';
import { OrganizationForm } from './OrganizationForm';
import { OrganizationRegistryCard } from './OrganizationRegistryCard';

export interface OrganizationDetailsTabProps {
  organization: OrganizerOrganization;
  canUpdate: boolean;
  canArchive?: boolean;
}

export function OrganizationDetailsTab({
  organization,
  canUpdate,
  canArchive = false,
}: OrganizationDetailsTabProps) {
  const { t } = useTranslation();
  const initialValues = useMemo(
    () => organizationToFormValues(organization),
    [organization]
  );
  const previousInput = useMemo<OrganizerOrganizationInput>(() => {
    const result = validateOrganizationForm(initialValues, 'edit');
    return result.ok ? result.input : {};
  }, [initialValues]);

  const [updateOrganization] = useMutation<UpdateOrganizerOrganizationData>(
    UPDATE_ORGANIZER_ORGANIZATION,
    { refetchQueries: [{ query: MY_ORGANIZER_ORGANIZATIONS }] }
  );

  const submit = async (input: OrganizerOrganizationInput) => {
    const changed = changedOrganizationInput(input, previousInput);
    if (Object.keys(changed).length === 0) {
      toast({ title: t('Pages.Organizer.Organization.NoChanges') });
      return;
    }
    await updateOrganization({
      variables: { organizationId: organization.id, input: changed },
    });
    toast({
      title: t('Pages.Organizer.Organization.Saved'),
      variant: 'success',
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <Card>
        <CardHeader>
          <CardTitle>
            {t('Pages.Organizer.Organization.DetailsTitle')}
          </CardTitle>
          <CardDescription>
            {canUpdate
              ? t('Pages.Organizer.Organization.DetailsDescription')
              : t('Pages.Organizer.Organization.ReadOnly')}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <OrganizationForm
            // Re-mount after a save so the form shows the stored values.
            key={organization.registryVerifiedAt ?? 'unverified'}
            mode="edit"
            initialValues={initialValues}
            onSubmit={submit}
            submitLabel={t('Pages.Organizer.Organization.Save')}
            readOnly={!canUpdate}
          />
        </CardContent>
      </Card>
      <div className="flex flex-col gap-6">
        <OrganizationRegistryCard
          organization={organization}
          canUpdate={canUpdate}
        />
        {canArchive ? (
          <OrganizationDangerZone organization={organization} />
        ) : null}
      </div>
    </div>
  );
}
