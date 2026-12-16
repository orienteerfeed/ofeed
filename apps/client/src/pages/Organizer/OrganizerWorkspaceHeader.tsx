import {
  PERSONAL_WORKSPACE,
  WorkspaceSwitcher,
  type WorkspaceOption,
} from '@/components/molecules/WorkspaceSwitcher';
import { useQuery } from '@apollo/client/react';
import { useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  MY_ORGANIZER_ORGANIZATIONS,
  type MyOrganizerOrganizationsData,
} from './organizer.gql';
import { sortRoles, ORGANIZER_ROLES } from './organizer.utils';
import { useOrganizerLabels } from './useOrganizerLabels';

export interface OrganizerWorkspaceHeaderProps {
  /** Organization id or `PERSONAL_WORKSPACE`. */
  workspace: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}

/** Title row of every organizer page with the workspace switcher. */
export function OrganizerWorkspaceHeader({
  workspace,
  title,
  subtitle,
  actions,
}: OrganizerWorkspaceHeaderProps) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const navigate = useNavigate();
  const { data, loading } = useQuery<MyOrganizerOrganizationsData>(
    MY_ORGANIZER_ORGANIZATIONS
  );

  const options: WorkspaceOption[] = useMemo(
    () =>
      (data?.myOrganizerOrganizations ?? []).map(organization => ({
        id: organization.id,
        name: organization.displayName,
        roleLabels: sortRoles(organization.myRoles, ORGANIZER_ROLES).map(
          labels.organizationRole
        ),
      })),
    [data, labels]
  );

  const onValueChange = (value: string) => {
    if (value === workspace) return;
    if (value === PERSONAL_WORKSPACE) {
      void navigate({ to: '/organizer' });
      return;
    }
    void navigate({
      to: '/organizer/organizations/$organizationId',
      params: { organizationId: value },
    });
  };

  return (
    <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('Pages.Organizer.Eyebrow')}
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {title}
        </h1>
        {subtitle ? (
          <div className="mt-1 text-sm text-ink-muted sm:text-base">
            {subtitle}
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <WorkspaceSwitcher
          label={t('Pages.Organizer.Workspace.Label')}
          personalLabel={t('Pages.Organizer.Workspace.Personal')}
          organizationsLabel={t('Pages.Organizer.Workspace.Organizations')}
          organizations={options}
          value={workspace}
          onValueChange={onValueChange}
          disabled={loading && !data}
        />
        {actions}
      </div>
    </div>
  );
}
