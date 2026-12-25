import { Button } from '@/components/ui/button';
import { toast } from '@/utils/toast';
import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { ConnectionField } from './ConnectionField';
import { DATA_SOURCE_I18N } from './EventDataSourceExplanation';
import { connectionUrls, quickEventCredentialsLink } from './connection-urls';

const K = `${DATA_SOURCE_I18N}.Connection`;

export interface ConnectionPanelProps {
  eventId: string;
  /** Null when the viewer may not read it (owner/admin only) or it is unset. */
  password: string | null;
}

/** The values QuickEvent needs to send start lists and results to OFeed. */
export function QuickEventConnectionPanel({
  eventId,
  password,
}: ConnectionPanelProps) {
  const { t } = useTranslation();
  const urls = connectionUrls();

  const copyLink = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(
        quickEventCredentialsLink(eventId, password)
      );
      toast({
        title: t('Operations.CopiedToClipboard', { ns: 'common' }),
        variant: 'success',
      });
    } catch (error: unknown) {
      toast({
        title: t('Operations.Error', { ns: 'common' }),
        description: error instanceof Error ? error.message : String(error),
        variant: 'error',
      });
    }
  };

  return (
    <div className="space-y-3">
      <ol className="list-decimal space-y-1 pl-5 text-sm text-ink-muted">
        <li>{t(`${K}.QUICKEVENT.Step1`)}</li>
        <li>{t(`${K}.QUICKEVENT.Step2`)}</li>
        <li>{t(`${K}.QUICKEVENT.Step3`)}</li>
      </ol>
      <ConnectionField
        label={t('Pages.Event.Integration.Card.ApiBaseUrl')}
        value={urls.apiBase}
      />
      <ConnectionField
        label={t('Pages.Event.Integration.Card.EventId')}
        value={eventId}
      />
      {password ? (
        <>
          <ConnectionField
            label={t('Pages.Event.Integration.Card.EventPassword')}
            value={password}
            secret
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => void copyLink()}
          >
            <Copy aria-hidden className="size-4" />
            {t('Pages.Event.Integration.Card.Tabs.QuickEvent.CopyLink')}
          </Button>
        </>
      ) : null}
    </div>
  );
}
