import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { PATHNAMES } from '@/lib/paths/pathnames';
import { toast } from '@/utils/toast';
import { useMutation } from '@apollo/client/react';
import { useNavigate } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ARCHIVE_ORGANIZER_ORGANIZATION,
  MY_ORGANIZER_ORGANIZATIONS,
  type ArchiveOrganizerOrganizationData,
  type OrganizerOrganization,
} from './organizer.gql';
import { ApiErrorAlert } from './OrganizerParts';

export interface OrganizationDangerZoneProps {
  organization: OrganizerOrganization;
}

/** Owner-only archiving; the server enforces the role again. */
export function OrganizationDangerZone({
  organization,
}: OrganizationDangerZoneProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [failure, setFailure] = useState<unknown>(null);
  const [archive, { loading }] = useMutation<ArchiveOrganizerOrganizationData>(
    ARCHIVE_ORGANIZER_ORGANIZATION,
    {
      refetchQueries: [{ query: MY_ORGANIZER_ORGANIZATIONS }],
      awaitRefetchQueries: true,
    }
  );

  const confirmed = confirmation.trim() === organization.slug;

  const onOpenChange = (next: boolean) => {
    if (loading) return;
    setOpen(next);
    if (!next) {
      setConfirmation('');
      setFailure(null);
    }
  };

  const submit = async () => {
    if (!confirmed) return;
    setFailure(null);
    try {
      await archive({ variables: { organizationId: organization.id } });
    } catch (error: unknown) {
      setFailure(error);
      return;
    }
    toast({
      title: t('Pages.Organizer.Organization.Archived'),
      variant: 'success',
    });
    const target = PATHNAMES.organizer();
    await navigate({ to: target.to, params: target.params });
  };

  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle className="text-destructive">
          {t('Pages.Organizer.Organization.DangerTitle')}
        </CardTitle>
        <CardDescription>
          {t('Pages.Organizer.Organization.ArchiveDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="destructive" onClick={() => onOpenChange(true)}>
          {t('Pages.Organizer.Organization.Archive')}
        </Button>
      </CardContent>
      <AlertDialog open={open} onOpenChange={onOpenChange}>
        <AlertDialogContent className="max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('Pages.Organizer.Organization.ArchiveConfirmTitle', {
                name: organization.displayName,
              })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('Pages.Organizer.Organization.ArchiveConfirmDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="archive-organization-confirmation">
              {t('Pages.Organizer.Organization.ArchiveTypeSlug', {
                slug: organization.slug,
              })}
            </Label>
            <Input
              id="archive-organization-confirmation"
              value={confirmation}
              autoComplete="off"
              onChange={event => setConfirmation(event.target.value)}
            />
          </div>
          {failure ? <ApiErrorAlert error={failure} /> : null}
          <AlertDialogFooter className="flex flex-row justify-end gap-2">
            <AlertDialogCancel disabled={loading}>
              {t('Pages.Organizer.Organization.ArchiveCancel')}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={!confirmed || loading}
              onClick={() => void submit()}
            >
              {loading ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              {t('Pages.Organizer.Organization.ArchiveConfirm')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
