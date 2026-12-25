import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { InvitationLinkNotice } from '@/components/molecules/InvitationLinkNotice';
import { RoleCheckboxGroup } from '@/components/molecules/RoleCheckboxGroup';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import type { EventAccessState } from '@/hooks/useEventAccess';
import { useAuth } from '@/hooks/useAuth';
import { MY_EVENT_ACCESS } from '@/lib/event-access';
import {
  ASSIGN_EVENT_TO_ORGANIZATION,
  EVENT_STAFF,
  INVITE_EVENT_STAFF,
  MY_ORGANIZER_ORGANIZATIONS,
  REMOVE_EVENT_STAFF,
  SET_EVENT_STAFF_ROLES,
  TRANSFER_EVENT_OWNERSHIP,
  type AssignEventToOrganizationData,
  type EventStaffData,
  type EventStaffMember,
  type InviteEventStaffData,
  type MyOrganizerOrganizationsData,
  type RemoveEventStaffData,
  type SetEventStaffRolesData,
  type StaffInvitation,
  type TransferEventOwnershipData,
} from '@/pages/Organizer/organizer.gql';
import {
  ASSIGNABLE_EVENT_STAFF_ROLES,
  invitationAcceptUrl,
  organizationCapabilities,
  sortRoles,
} from '@/pages/Organizer/organizer.utils';
import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';
import { useOrganizerLabels } from '@/pages/Organizer/useOrganizerLabels';
import { toast } from '@/utils/toast';
import { useMutation, useQuery } from '@apollo/client/react';
import {
  eventInvitationInputSchema,
  eventStaffRoleSchema,
  type EventStaffRole,
} from '@repo/shared';
import { Loader2, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const ALL_EVENT_ROLES: readonly EventStaffRole[] = eventStaffRoleSchema.options;
const NO_ORGANIZATION = 'personal';

export interface EventStaffSettingsTabProps {
  eventId: string;
  access: EventAccessState;
}

/** Event team: staff roles, invitations, ownership and workspace. */
export function EventStaffSettingsTab({
  eventId,
  access,
}: EventStaffSettingsTabProps) {
  const { t } = useTranslation();
  const canRead = access.can('event.members.read');
  const canManage = access.can('event.members.manage');
  const canTransfer = access.can('event.ownership.transfer');

  const staffQuery = useQuery<EventStaffData>(EVENT_STAFF, {
    variables: { eventId },
    skip: !canRead,
  });
  const staff = staffQuery.data?.eventStaff ?? [];

  if (!canRead) {
    return (
      <p className="text-sm text-ink-muted">
        {t('Pages.Event.Settings.Staff.NoAccess')}
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <StaffListCard
        eventId={eventId}
        staff={staff}
        loading={staffQuery.loading && !staffQuery.data}
        error={staffQuery.data ? undefined : staffQuery.error}
        canManage={canManage}
        onChanged={async () => {
          await staffQuery.refetch();
        }}
      />
      {canManage ? <InviteStaffCard eventId={eventId} /> : null}
      {canTransfer ? (
        <TransferOwnershipCard
          eventId={eventId}
          staff={staff}
          onTransferred={async () => {
            await staffQuery.refetch();
          }}
        />
      ) : null}
      {canTransfer ? (
        <EventWorkspaceCard
          eventId={eventId}
          currentOrganizationId={access.organizationId}
        />
      ) : null}
    </div>
  );
}

function StaffListCard({
  eventId,
  staff,
  loading,
  error,
  canManage,
  onChanged,
}: {
  eventId: string;
  staff: readonly EventStaffMember[];
  loading: boolean;
  error: unknown;
  canManage: boolean;
  onChanged: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const { user } = useAuth();
  const [editing, setEditing] = useState<{
    userId: number;
    roles: EventStaffRole[];
  } | null>(null);
  const [removing, setRemoving] = useState<EventStaffMember | null>(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [setRoles, { loading: saving }] = useMutation<SetEventStaffRolesData>(
    SET_EVENT_STAFF_ROLES
  );
  const [removeStaff] = useMutation<RemoveEventStaffData>(REMOVE_EVENT_STAFF);

  const saveRoles = async () => {
    if (!editing) return;
    setActionError(null);
    if (editing.roles.length === 0) {
      setActionError(new Error(t('Pages.Event.Settings.Staff.RolesRequired')));
      return;
    }
    try {
      await setRoles({
        variables: { eventId, userId: editing.userId, roles: editing.roles },
      });
      setEditing(null);
      await onChanged();
      toast({
        title: t('Pages.Event.Settings.Staff.RolesSaved'),
        variant: 'success',
      });
    } catch (failure: unknown) {
      setActionError(failure);
    }
  };

  const confirmRemove = async () => {
    const member = removing;
    setRemoving(null);
    if (!member) return;
    setActionError(null);
    try {
      await removeStaff({ variables: { eventId, userId: member.userId } });
      await onChanged();
      toast({
        title: t('Pages.Event.Settings.Staff.Removed'),
        variant: 'success',
      });
    } catch (failure: unknown) {
      setActionError(failure);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Event.Settings.Staff.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Staff.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {actionError ? <ApiErrorAlert error={actionError} /> : null}
        {loading ? (
          <SectionLoading label={t('Pages.Organizer.Loading')} />
        ) : error ? (
          <ApiErrorAlert error={error} />
        ) : staff.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {t('Pages.Event.Settings.Staff.Empty')}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t('Pages.Organizer.Members.Name')}</TableHead>
                <TableHead className="hidden md:table-cell">
                  {t('Pages.Organizer.Members.Email')}
                </TableHead>
                <TableHead>{t('Pages.Organizer.Members.Roles')}</TableHead>
                {canManage ? (
                  <TableHead className="text-right">
                    {t('Pages.Organizer.Common.Actions')}
                  </TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {staff.map(member => {
                const name = `${member.firstname} ${member.lastname}`;
                const isOwner = member.roles.includes('OWNER');
                const isEditing = editing?.userId === member.userId;
                return (
                  <TableRow key={member.userId}>
                    <TableCell className="font-medium">
                      {name}
                      {user?.id === member.userId ? (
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
                          roles={ASSIGNABLE_EVENT_STAFF_ROLES}
                          value={editing.roles}
                          getLabel={labels.eventRole}
                          onChange={roles =>
                            setEditing({ userId: member.userId, roles })
                          }
                          disabled={saving}
                        />
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {sortRoles(member.roles, ALL_EVENT_ROLES).map(
                            role => (
                              <Badge
                                key={role}
                                variant={
                                  role === 'OWNER' ? 'default' : 'secondary'
                                }
                              >
                                {labels.eventRole(role)}
                              </Badge>
                            )
                          )}
                        </span>
                      )}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="text-right">
                        {isOwner ? (
                          <span className="text-xs text-ink-muted">
                            {t('Pages.Event.Settings.Staff.OwnerLocked')}
                          </span>
                        ) : isEditing ? (
                          <span className="inline-flex gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => void saveRoles()}
                              disabled={saving}
                            >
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
                              aria-label={t(
                                'Pages.Organizer.Members.EditRolesOf',
                                { name }
                              )}
                              onClick={() => {
                                setActionError(null);
                                setEditing({
                                  userId: member.userId,
                                  roles: member.roles.filter(
                                    role => role !== 'OWNER'
                                  ),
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
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={open => {
          if (!open) setRemoving(null);
        }}
        title={t('Pages.Event.Settings.Staff.RemoveTitle')}
        description={t('Pages.Event.Settings.Staff.RemoveDescription', {
          name: removing ? `${removing.firstname} ${removing.lastname}` : '',
        })}
        confirmText={t('Pages.Organizer.Members.Remove')}
        cancelText={t('Pages.Organizer.Common.Cancel')}
        variant="destructive"
        onConfirm={() => void confirmRemove()}
      />
    </Card>
  );
}

function InviteStaffCard({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const [email, setEmail] = useState('');
  const [roles, setRoles] = useState<EventStaffRole[]>([]);
  const [fieldErrors, setFieldErrors] = useState<{
    email?: string;
    roles?: string;
  }>({});
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [invitation, setInvitation] = useState<StaffInvitation | null>(null);
  const [invite, { loading }] =
    useMutation<InviteEventStaffData>(INVITE_EVENT_STAFF);

  const submit = async () => {
    setSubmitError(null);
    const parsed = eventInvitationInputSchema.safeParse({
      eventId,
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
          ? { roles: t('Pages.Event.Settings.Staff.RolesRequired') }
          : {}),
      });
      return;
    }
    setFieldErrors({});
    try {
      const result = await invite({ variables: parsed.data });
      const created = result.data?.inviteEventStaff;
      if (!created) throw new Error(t('Pages.Organizer.Errors.Generic'));
      setInvitation(created);
      setEmail('');
      setRoles([]);
    } catch (failure: unknown) {
      setSubmitError(failure);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Organizer.Invite.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Organizer.Invite.EventDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {invitation ? (
          <InvitationLinkNotice
            url={invitationAcceptUrl('event', invitation.token)}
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
            <Label htmlFor="event-invite-email">
              {t('Pages.Organizer.Invite.Email')}
            </Label>
            <Input
              id="event-invite-email"
              type="email"
              autoComplete="off"
              value={email}
              aria-invalid={fieldErrors.email ? true : undefined}
              aria-describedby={
                fieldErrors.email ? 'event-invite-email-error' : undefined
              }
              onChange={event => setEmail(event.target.value)}
            />
            {fieldErrors.email ? (
              <p
                id="event-invite-email-error"
                className="text-sm text-destructive"
              >
                {fieldErrors.email}
              </p>
            ) : null}
          </div>
          <RoleCheckboxGroup
            legend={t('Pages.Organizer.Invite.Roles')}
            roles={ASSIGNABLE_EVENT_STAFF_ROLES}
            value={roles}
            onChange={setRoles}
            getLabel={labels.eventRole}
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

function TransferOwnershipCard({
  eventId,
  staff,
  onTransferred,
}: {
  eventId: string;
  staff: readonly EventStaffMember[];
  onTransferred: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const candidates = staff.filter(member => !member.roles.includes('OWNER'));
  const [target, setTarget] = useState<string>('');
  const [keepAsDirector, setKeepAsDirector] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [transfer, { loading }] = useMutation<TransferEventOwnershipData>(
    TRANSFER_EVENT_OWNERSHIP,
    {
      refetchQueries: [{ query: MY_EVENT_ACCESS, variables: { eventId } }],
      awaitRefetchQueries: true,
    }
  );
  const selected = candidates.find(member => String(member.userId) === target);

  const runTransfer = async () => {
    setConfirmOpen(false);
    if (!selected) return;
    setFailure(null);
    try {
      await transfer({
        variables: {
          eventId,
          newOwnerUserId: selected.userId,
          keepPreviousOwnerAsDirector: keepAsDirector,
        },
      });
      setTarget('');
      await onTransferred();
      toast({
        title: t('Pages.Event.Settings.Staff.Transfer.Done'),
        variant: 'success',
      });
    } catch (error: unknown) {
      setFailure(error);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Event.Settings.Staff.Transfer.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Staff.Transfer.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {candidates.length === 0 ? (
          <p className="text-sm text-ink-muted">
            {t('Pages.Event.Settings.Staff.Transfer.NoCandidates')}
          </p>
        ) : (
          <>
            <div className="space-y-1.5">
              <Label id="transfer-owner-label">
                {t('Pages.Event.Settings.Staff.Transfer.NewOwner')}
              </Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger
                  aria-labelledby="transfer-owner-label"
                  className="h-10 max-w-md"
                >
                  <SelectValue
                    placeholder={t(
                      'Pages.Event.Settings.Staff.Transfer.Choose'
                    )}
                  />
                </SelectTrigger>
                <SelectContent>
                  {candidates.map(member => (
                    <SelectItem
                      key={member.userId}
                      value={String(member.userId)}
                    >
                      {member.firstname} {member.lastname}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Checkbox
                id="transfer-keep-director"
                checked={keepAsDirector}
                onCheckedChange={checked => setKeepAsDirector(checked === true)}
              />
              <Label htmlFor="transfer-keep-director" className="font-normal">
                {t('Pages.Event.Settings.Staff.Transfer.KeepAsDirector')}
              </Label>
            </div>
            {failure ? <ApiErrorAlert error={failure} /> : null}
            <Button
              type="button"
              variant="destructive"
              disabled={!selected || loading}
              onClick={() => setConfirmOpen(true)}
            >
              {loading ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : null}
              {t('Pages.Event.Settings.Staff.Transfer.Submit')}
            </Button>
          </>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={t('Pages.Event.Settings.Staff.Transfer.ConfirmTitle')}
        description={t(
          keepAsDirector
            ? 'Pages.Event.Settings.Staff.Transfer.ConfirmKeep'
            : 'Pages.Event.Settings.Staff.Transfer.ConfirmLeave',
          {
            name: selected ? `${selected.firstname} ${selected.lastname}` : '',
          }
        )}
        confirmText={t('Pages.Event.Settings.Staff.Transfer.Submit')}
        cancelText={t('Pages.Organizer.Common.Cancel')}
        variant="destructive"
        onConfirm={() => void runTransfer()}
      />
    </Card>
  );
}

function EventWorkspaceCard({
  eventId,
  currentOrganizationId,
}: {
  eventId: string;
  currentOrganizationId: string | null;
}) {
  const { t } = useTranslation();
  const current = currentOrganizationId ?? NO_ORGANIZATION;
  const [selection, setSelection] = useState<string>(current);
  const [failure, setFailure] = useState<unknown>(null);
  const organizations = useQuery<MyOrganizerOrganizationsData>(
    MY_ORGANIZER_ORGANIZATIONS
  );
  const [assign, { loading }] = useMutation<AssignEventToOrganizationData>(
    ASSIGN_EVENT_TO_ORGANIZATION,
    {
      refetchQueries: [{ query: MY_EVENT_ACCESS, variables: { eventId } }],
      awaitRefetchQueries: true,
    }
  );
  // Events can move only into organizations where the user may create events.
  const targets = (organizations.data?.myOrganizerOrganizations ?? []).filter(
    organization =>
      organization.id === currentOrganizationId ||
      organizationCapabilities(organization.myRoles).createEvents
  );

  const save = async () => {
    setFailure(null);
    try {
      await assign({
        variables: {
          eventId,
          organizationId: selection === NO_ORGANIZATION ? null : selection,
        },
      });
      toast({
        title: t('Pages.Event.Settings.Staff.Workspace.Saved'),
        variant: 'success',
      });
    } catch (error: unknown) {
      setFailure(error);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Event.Settings.Staff.Workspace.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Event.Settings.Staff.Workspace.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <Label id="event-workspace-label">
            {t('Pages.Event.Settings.Staff.Workspace.Label')}
          </Label>
          <Select
            value={selection}
            onValueChange={setSelection}
            disabled={organizations.loading && !organizations.data}
          >
            <SelectTrigger
              aria-labelledby="event-workspace-label"
              className="h-10 max-w-md"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_ORGANIZATION}>
                {t('Pages.Organizer.Workspace.Personal')}
              </SelectItem>
              {targets.map(organization => (
                <SelectItem key={organization.id} value={organization.id}>
                  {organization.displayName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {organizations.error ? (
          <ApiErrorAlert error={organizations.error} />
        ) : null}
        {failure ? <ApiErrorAlert error={failure} /> : null}
        <Button
          type="button"
          onClick={() => void save()}
          disabled={loading || selection === current}
        >
          {loading ? (
            <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          ) : null}
          {t('Pages.Organizer.Common.Save')}
        </Button>
      </CardContent>
    </Card>
  );
}
