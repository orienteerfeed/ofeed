import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { InvitationLinkNotice } from '@/components/molecules/InvitationLinkNotice';
import { RoleCheckboxGroup } from '@/components/molecules/RoleCheckboxGroup';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useAuth } from '@/hooks/useAuth';
import { toast } from '@/utils/toast';
import { useMutation, useQuery } from '@apollo/client/react';
import {
  organizerInvitationInputSchema,
  type OrganizerRole,
} from '@repo/shared';
import { AlertCircle, Loader2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  INVITE_ORGANIZER_MEMBER,
  ORGANIZER_MEMBERS,
  REMOVE_ORGANIZER_MEMBER,
  SET_ORGANIZER_MEMBER_ROLES,
  type InviteOrganizerMemberData,
  type OrganizerMember,
  type OrganizerMembersData,
  type RemoveOrganizerMemberData,
  type SetOrganizerMemberRolesData,
  type StaffInvitation,
} from './organizer.gql';
import {
  describeApiError,
  invitationAcceptUrl,
  isLastOwnerError,
  isSoleOwner,
  ORGANIZER_ROLES,
  sortRoles,
  type OrganizationCapabilities,
} from './organizer.utils';
import { ApiErrorAlert, SectionLoading } from './OrganizerParts';
import { useOrganizerLabels } from './useOrganizerLabels';

export interface OrganizationMembersTabProps {
  organizationId: string;
  capabilities: OrganizationCapabilities;
}

type ActionError = { kind: 'lastOwner' } | { kind: 'api'; error: unknown };

export function OrganizationMembersTab({
  organizationId,
  capabilities,
}: OrganizationMembersTabProps) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const { user } = useAuth();
  const [editing, setEditing] = useState<{
    userId: number;
    roles: OrganizerRole[];
  } | null>(null);
  const [removing, setRemoving] = useState<OrganizerMember | null>(null);
  const [actionError, setActionError] = useState<ActionError | null>(null);

  const { data, loading, error, refetch } = useQuery<OrganizerMembersData>(
    ORGANIZER_MEMBERS,
    { variables: { organizationId } }
  );
  const [setRoles, { loading: saving }] =
    useMutation<SetOrganizerMemberRolesData>(SET_ORGANIZER_MEMBER_ROLES);
  const [removeMember] = useMutation<RemoveOrganizerMemberData>(
    REMOVE_ORGANIZER_MEMBER
  );

  const members = data?.organizerMembers ?? [];
  // Only owners may add or remove the owner role (server enforces the same).
  const lockedRoles: OrganizerRole[] = capabilities.assignOwner
    ? []
    : ['OWNER'];

  const handleFailure = async (failure: unknown) => {
    const info = describeApiError(failure);
    setActionError(
      isLastOwnerError(info)
        ? { kind: 'lastOwner' }
        : { kind: 'api', error: failure }
    );
    // A conflict means the member list changed meanwhile.
    if (info.kind !== 'conflict') return;
    try {
      await refetch();
    } catch (refetchError: unknown) {
      // Unmounting aborts the refetch; anything else is worth showing.
      if (!(
        refetchError instanceof Error && refetchError.name === 'AbortError'
      )) {
        setActionError({ kind: 'api', error: refetchError });
      }
    }
  };

  const saveRoles = async () => {
    if (!editing) return;
    setActionError(null);
    if (editing.roles.length === 0) {
      setActionError({
        kind: 'api',
        error: new Error(t('Pages.Organizer.Members.RolesRequired')),
      });
      return;
    }
    if (
      isSoleOwner(members, editing.userId) &&
      !editing.roles.includes('OWNER')
    ) {
      setActionError({ kind: 'lastOwner' });
      return;
    }
    try {
      await setRoles({
        variables: {
          organizationId,
          userId: editing.userId,
          roles: editing.roles,
        },
      });
      setEditing(null);
      await refetch();
      toast({
        title: t('Pages.Organizer.Members.RolesSaved'),
        variant: 'success',
      });
    } catch (failure: unknown) {
      await handleFailure(failure);
    }
  };

  const confirmRemove = async () => {
    const member = removing;
    setRemoving(null);
    if (!member) return;
    setActionError(null);
    if (isSoleOwner(members, member.userId)) {
      setActionError({ kind: 'lastOwner' });
      return;
    }
    try {
      await removeMember({
        variables: { organizationId, userId: member.userId },
      });
      await refetch();
      toast({
        title: t('Pages.Organizer.Members.Removed'),
        variant: 'success',
      });
    } catch (failure: unknown) {
      await handleFailure(failure);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('Pages.Organizer.Members.Title')}</CardTitle>
          <CardDescription>
            {t('Pages.Organizer.Members.Description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {actionError?.kind === 'lastOwner' ? (
            <Alert variant="destructive">
              <AlertCircle aria-hidden />
              <AlertTitle>
                {t('Pages.Organizer.Members.LastOwnerTitle')}
              </AlertTitle>
              <AlertDescription>
                {t('Pages.Organizer.Members.LastOwner')}
              </AlertDescription>
            </Alert>
          ) : null}
          {actionError?.kind === 'api' ? (
            <ApiErrorAlert error={actionError.error} />
          ) : null}

          {loading && !data ? (
            <SectionLoading label={t('Pages.Organizer.Loading')} />
          ) : error && !data ? (
            <ApiErrorAlert error={error} />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('Pages.Organizer.Members.Name')}</TableHead>
                  <TableHead className="hidden md:table-cell">
                    {t('Pages.Organizer.Members.Email')}
                  </TableHead>
                  <TableHead>{t('Pages.Organizer.Members.Roles')}</TableHead>
                  {capabilities.manageMembers ? (
                    <TableHead className="text-right">
                      {t('Pages.Organizer.Common.Actions')}
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map(member => {
                  const name = `${member.firstname} ${member.lastname}`;
                  const isEditing = editing?.userId === member.userId;
                  const isSelf = user?.id === member.userId;
                  // Non-owners cannot change or remove an owner.
                  const ownerLocked =
                    member.roles.includes('OWNER') && !capabilities.assignOwner;
                  return (
                    <TableRow key={member.userId}>
                      <TableCell className="font-medium">
                        {name}
                        {isSelf ? (
                          <span className="ml-1 text-xs text-ink-muted">
                            ({t('Pages.Organizer.Members.You')})
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        {member.email}
                      </TableCell>
                      <TableCell>
                        {isEditing && editing ? (
                          <RoleCheckboxGroup
                            legend={t('Pages.Organizer.Members.RolesOf', {
                              name,
                            })}
                            hideLegend
                            roles={ORGANIZER_ROLES}
                            value={editing.roles}
                            lockedRoles={lockedRoles}
                            getLabel={labels.organizationRole}
                            onChange={roles =>
                              setEditing({ userId: member.userId, roles })
                            }
                            disabled={saving}
                          />
                        ) : (
                          <span className="flex flex-wrap gap-1">
                            {sortRoles(member.roles, ORGANIZER_ROLES).map(
                              role => (
                                <Badge key={role} variant="secondary">
                                  {labels.organizationRole(role)}
                                </Badge>
                              )
                            )}
                          </span>
                        )}
                      </TableCell>
                      {capabilities.manageMembers ? (
                        <TableCell className="text-right">
                          {isEditing ? (
                            <span className="inline-flex gap-2">
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => void saveRoles()}
                                disabled={saving}
                              >
                                {saving ? (
                                  <Loader2
                                    aria-hidden
                                    className="h-4 w-4 animate-spin"
                                  />
                                ) : null}
                                {t('Pages.Organizer.Common.Save')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setEditing(null)}
                              >
                                {t('Pages.Organizer.Common.Cancel')}
                              </Button>
                            </span>
                          ) : (
                            <span className="inline-flex gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={ownerLocked}
                                aria-label={t(
                                  'Pages.Organizer.Members.EditRolesOf',
                                  { name }
                                )}
                                onClick={() => {
                                  setActionError(null);
                                  setEditing({
                                    userId: member.userId,
                                    roles: [...member.roles],
                                  });
                                }}
                              >
                                {t('Pages.Organizer.Members.EditRoles')}
                              </Button>
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-destructive"
                                disabled={ownerLocked}
                                aria-label={t(
                                  'Pages.Organizer.Members.RemoveMember',
                                  { name }
                                )}
                                onClick={() => setRemoving(member)}
                              >
                                {t('Pages.Organizer.Members.Remove')}
                              </Button>
                            </span>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {capabilities.manageMembers ? (
        <OrganizationInviteCard
          organizationId={organizationId}
          lockedRoles={lockedRoles}
        />
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={open => {
          if (!open) setRemoving(null);
        }}
        title={t('Pages.Organizer.Members.RemoveTitle')}
        description={t('Pages.Organizer.Members.RemoveDescription', {
          name: removing ? `${removing.firstname} ${removing.lastname}` : '',
        })}
        confirmText={t('Pages.Organizer.Members.Remove')}
        cancelText={t('Pages.Organizer.Common.Cancel')}
        variant="destructive"
        onConfirm={() => void confirmRemove()}
      />
    </div>
  );
}

function OrganizationInviteCard({
  organizationId,
  lockedRoles,
}: {
  organizationId: string;
  lockedRoles: OrganizerRole[];
}) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<OrganizerRole[]>(['MEMBER']);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    roles?: string;
  }>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [invitation, setInvitation] = useState<StaffInvitation | null>(null);
  const [invite, { loading }] = useMutation<InviteOrganizerMemberData>(
    INVITE_ORGANIZER_MEMBER
  );

  const submit = async () => {
    setSubmitError(null);
    const parsed = organizerInvitationInputSchema.safeParse({
      organizationId,
      email,
      roles,
    });
    if (!parsed.success) {
      const paths = new Set(parsed.error.issues.map(issue => issue.path[0]));
      setFieldErrors({
        ...(paths.has('email')
          ? { email: t('Pages.Organizer.Validation.Email') }
          : {}),
        ...(paths.has('roles')
          ? { roles: t('Pages.Organizer.Members.RolesRequired') }
          : {}),
      });
      return;
    }
    setFieldErrors({});
    try {
      const result = await invite({ variables: parsed.data });
      const created = result.data?.inviteOrganizerMember;
      if (!created) throw new Error(t('Pages.Organizer.Errors.Generic'));
      setInvitation(created);
      setEmail('');
      setRoles(['MEMBER']);
    } catch (failure: unknown) {
      setSubmitError(failure);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Organizer.Invite.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Organizer.Invite.OrganizationDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {invitation ? (
          <InvitationLinkNotice
            url={invitationAcceptUrl('organization', invitation.token)}
            expiresAt={invitation.expiresAt}
            onDismiss={() => setInvitation(null)}
          />
        ) : null}
        <form
          noValidate
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="organization-invite-email">
              {t('Pages.Organizer.Invite.Email')}
            </Label>
            <Input
              id="organization-invite-email"
              type="email"
              autoComplete="off"
              value={email}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={
                fieldErrors.email
                  ? 'organization-invite-email-error'
                  : undefined
              }
              onChange={event => setEmail(event.target.value)}
            />
            {fieldErrors.email ? (
              <p
                id="organization-invite-email-error"
                className="text-sm text-destructive"
              >
                {fieldErrors.email}
              </p>
            ) : null}
          </div>
          <RoleCheckboxGroup
            legend={t('Pages.Organizer.Invite.Roles')}
            roles={ORGANIZER_ROLES}
            value={roles}
            lockedRoles={lockedRoles}
            onChange={setRoles}
            getLabel={labels.organizationRole}
            error={fieldErrors.roles}
          />
          {submitError ? <ApiErrorAlert error={submitError} /> : null}
          <Button type="submit" disabled={loading}>
            {loading ? (
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus aria-hidden className="h-4 w-4" />
            )}
            {t('Pages.Organizer.Invite.Submit')}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
