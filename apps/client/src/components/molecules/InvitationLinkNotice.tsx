import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDateTime } from '@/lib/date';
import { toast } from '@/utils/toast';
import { Check, Copy, KeyRound } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface InvitationLinkNoticeProps {
  /** Accept link containing the one-time token. */
  url: string;
  expiresAt: string;
  onDismiss: () => void;
}

/**
 * Shows a freshly created invitation link exactly once. The server stores only
 * a hash of the token, so the link cannot be displayed again after dismissal.
 */
export function InvitationLinkNotice({
  url,
  expiresAt,
  onDismiss,
}: InvitationLinkNoticeProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch (error: unknown) {
      toast({
        title: t('Organizer.Invitation.CopyFailed'),
        description: error instanceof Error ? error.message : String(error),
        variant: 'error',
      });
    }
  };

  return (
    <Alert role="status" aria-live="polite" className="space-y-3">
      <KeyRound aria-hidden className="h-4 w-4" />
      <AlertTitle>{t('Organizer.Invitation.CreatedTitle')}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>{t('Organizer.Invitation.ShownOnce')}</p>
        <label htmlFor={inputId} className="sr-only">
          {t('Organizer.Invitation.LinkLabel')}
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={inputId}
            readOnly
            value={url}
            onFocus={event => event.currentTarget.select()}
            className="font-mono text-xs"
          />
          <Button type="button" variant="outline" onClick={() => void copy()}>
            {copied ? (
              <Check aria-hidden className="h-4 w-4" />
            ) : (
              <Copy aria-hidden className="h-4 w-4" />
            )}
            {copied
              ? t('Organizer.Invitation.Copied')
              : t('Organizer.Invitation.Copy')}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          {t('Organizer.Invitation.ExpiresAt', {
            date: formatDateTime(expiresAt),
          })}
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={onDismiss}>
          {t('Organizer.Invitation.Dismiss')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
