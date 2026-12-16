import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { MainPageLayout } from '@/templates/MainPageLayout';
import { toast } from '@/utils/toast';
import { useMutation } from '@apollo/client/react';
import { Link, useNavigate } from '@tanstack/react-router';
import { AlertCircle, Loader2, MailCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ACCEPT_EVENT_STAFF_INVITATION,
  ACCEPT_ORGANIZER_INVITATION,
  MY_ORGANIZER_ORGANIZATIONS,
  type AcceptEventStaffInvitationData,
  type AcceptOrganizerInvitationData,
} from './organizer.gql';
import { describeApiError } from './organizer.utils';

export interface AcceptInvitationPageProps {
  kind: 'organization' | 'event';
  token: string;
}

/**
 * Accepts an organization or event staff invitation. Acceptance is an explicit
 * click so link previews or prefetching never consume the one-time token.
 */
export const AcceptInvitationPage = ({
  kind,
  token,
}: AcceptInvitationPageProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [failure, setFailure] = useState<string | null>(null);
  const [acceptOrganization, organizationState] =
    useMutation<AcceptOrganizerInvitationData>(ACCEPT_ORGANIZER_INVITATION, {
      refetchQueries: [{ query: MY_ORGANIZER_ORGANIZATIONS }],
    });
  const [acceptEvent, eventState] = useMutation<AcceptEventStaffInvitationData>(
    ACCEPT_EVENT_STAFF_INVITATION
  );
  const loading = organizationState.loading || eventState.loading;

  const failureMessage = (error: unknown): string => {
    const info = describeApiError(error);
    if (info.status === 410) return t('Pages.Organizer.Accept.Expired');
    if (info.kind === 'notFound') return t('Pages.Organizer.Accept.Invalid');
    if (info.kind === 'forbidden')
      return t('Pages.Organizer.Accept.WrongAccount');
    return info.message;
  };

  const accept = async () => {
    setFailure(null);
    try {
      if (kind === 'organization') {
        const result = await acceptOrganization({ variables: { token } });
        const organizationId = result.data?.acceptOrganizerInvitation;
        if (!organizationId)
          throw new Error(t('Pages.Organizer.Errors.Generic'));
        toast({
          title: t('Pages.Organizer.Accept.Joined'),
          variant: 'success',
        });
        await navigate({
          to: '/organizer/organizations/$organizationId',
          params: { organizationId },
        });
        return;
      }
      const result = await acceptEvent({ variables: { token } });
      const eventId = result.data?.acceptEventStaffInvitation;
      if (!eventId) throw new Error(t('Pages.Organizer.Errors.Generic'));
      toast({ title: t('Pages.Organizer.Accept.Joined'), variant: 'success' });
      await navigate({
        to: '/events/$eventId/manage/settings',
        params: { eventId },
        search: { tab: 'team' },
      });
    } catch (error: unknown) {
      setFailure(failureMessage(error));
    }
  };

  return (
    <MainPageLayout t={t}>
      <div className="container mx-auto flex max-w-xl flex-col gap-6 px-4 py-10">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MailCheck aria-hidden className="h-5 w-5" />
              {kind === 'organization'
                ? t('Pages.Organizer.Accept.OrganizationTitle')
                : t('Pages.Organizer.Accept.EventTitle')}
            </CardTitle>
            <CardDescription>
              {kind === 'organization'
                ? t('Pages.Organizer.Accept.OrganizationDescription')
                : t('Pages.Organizer.Accept.EventDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {failure ? (
              <Alert variant="destructive">
                <AlertCircle aria-hidden />
                <AlertTitle>{t('Pages.Organizer.Accept.Failed')}</AlertTitle>
                <AlertDescription>{failure}</AlertDescription>
              </Alert>
            ) : (
              <p className="text-sm text-ink-muted">
                {t('Pages.Organizer.Accept.Hint')}
              </p>
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap gap-3">
            <Button
              type="button"
              onClick={() => void accept()}
              disabled={loading}
            >
              {loading ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : null}
              {t('Pages.Organizer.Accept.Submit')}
            </Button>
            <Button variant="ghost" asChild>
              <Link to="/organizer">{t('Pages.Organizer.Accept.Later')}</Link>
            </Button>
          </CardFooter>
        </Card>
      </div>
    </MainPageLayout>
  );
};
