import { useMutation } from '@apollo/client/react';
import { integrationApiKeySchema } from '@repo/shared';
import { Loader2, Send, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ToggleSwitch } from '@/components/atoms';
import { ConfirmDialog } from '@/components/molecules';
import { Alert } from '@/components/organisms';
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
import { formatDateTimeSeconds } from '@/lib/date';
import { ApiErrorAlert } from '@/pages/Organizer/OrganizerParts';
import { toast } from '@/utils/toast';

import {
  REMOVE_EVENT_INTEGRATION,
  REQUEST_EVENT_INTEGRATION_UPLOAD,
  SAVE_EVENT_INTEGRATION,
  type EventIntegration,
} from './event-integrations.gql';

const K = 'Pages.Event.Settings.Integrations.OResults';
const DOCS_URL = 'https://docs.oresults.eu/';

interface OResultsCardProps {
  integration: EventIntegration;
  onChanged: () => Promise<unknown>;
}

export function OResultsCard({ integration, onChanged }: OResultsCardProps) {
  const { t } = useTranslation();
  const { eventId, provider, hasApiKey } = integration;
  const [apiKey, setApiKey] = useState('');
  // Null follows the stored value; a new integration starts turned on.
  const [choice, setChoice] = useState<boolean | null>(null);
  const [keyError, setKeyError] = useState<'KeyRequired' | 'KeyInvalid' | null>(
    null
  );
  const [failure, setFailure] = useState<unknown>(null);
  const [removing, setRemoving] = useState(false);

  const [save, saveState] = useMutation(SAVE_EVENT_INTEGRATION);
  const [remove, removeState] = useMutation(REMOVE_EVENT_INTEGRATION);
  const [request, requestState] = useMutation(REQUEST_EVENT_INTEGRATION_UPLOAD);
  const busy = saveState.loading || removeState.loading || requestState.loading;
  const enabled = choice ?? (hasApiKey ? integration.enabled : true);
  const changed =
    apiKey.trim() !== '' || (hasApiKey && enabled !== integration.enabled);

  const run = async (
    operation: () => Promise<unknown>,
    message: 'Saved' | 'Removed' | 'Requested'
  ): Promise<void> => {
    setFailure(null);
    try {
      await operation();
      await onChanged();
      toast({ title: t(`${K}.${message}`), variant: 'success' });
    } catch (error: unknown) {
      setFailure(error);
    }
  };

  const submit = async () => {
    const entered = apiKey.trim();
    if (!entered && !hasApiKey) {
      setKeyError('KeyRequired');
      return;
    }
    if (entered && !integrationApiKeySchema.safeParse(entered).success) {
      setKeyError('KeyInvalid');
      return;
    }
    setKeyError(null);
    await run(async () => {
      await save({
        variables: {
          eventId,
          provider,
          enabled,
          ...(entered ? { apiKey: entered } : {}),
        },
      });
      setApiKey('');
      setChoice(null);
    }, 'Saved');
  };

  const sent = (value: string | null) =>
    value ? formatDateTimeSeconds(value) : t(`${K}.NotSent`);
  const status = !hasApiKey
    ? 'NotConnected'
    : !integration.enabled
      ? 'Off'
      : integration.lastErrorCode
        ? 'Failing'
        : 'On';

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>OResults</CardTitle>
          <Badge
            variant="outline"
            className={
              status === 'Failing'
                ? 'border-destructive text-destructive'
                : undefined
            }
          >
            {t(`${K}.Status.${status}`)}
          </Badge>
        </div>
        <CardDescription>{t(`${K}.Description`)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {integration.lastErrorCode ? (
          <Alert
            severity="error"
            title={t(`${K}.Error.${integration.lastErrorCode}`)}
          >
            {integration.lastErrorDetail}
          </Alert>
        ) : null}

        <form
          className="space-y-4"
          noValidate
          onSubmit={event => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="oresults-api-key">{t(`${K}.ApiKey`)}</Label>
            <Input
              id="oresults-api-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={256}
              value={apiKey}
              disabled={busy}
              placeholder={
                hasApiKey
                  ? `••••••••${integration.apiKeyHint ?? ''}`
                  : undefined
              }
              aria-invalid={keyError !== null || undefined}
              aria-describedby="oresults-api-key-hint"
              onChange={event => {
                setApiKey(event.target.value);
                setKeyError(null);
              }}
            />
            {keyError ? (
              <p role="alert" className="text-sm text-destructive">
                {t(`${K}.${keyError}`)}
              </p>
            ) : null}
            <p id="oresults-api-key-hint" className="text-xs text-ink-muted">
              {t(`${K}.${hasApiKey ? 'KeyStored' : 'KeyHint'}`)}{' '}
              <a
                href={DOCS_URL}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-4"
              >
                {t(`${K}.Docs`)}
              </a>
            </p>
          </div>

          <div className="flex items-center gap-3">
            <ToggleSwitch
              id="oresults-enabled"
              checked={enabled}
              disabled={busy}
              onCheckedChange={setChoice}
            />
            <Label htmlFor="oresults-enabled">{t(`${K}.Enabled`)}</Label>
          </div>

          <p className="text-xs text-ink-muted">{t(`${K}.PrivacyHint`)}</p>

          {failure ? (
            <ApiErrorAlert error={failure} title={t(`${K}.Failed`)} />
          ) : null}

          <Button type="submit" disabled={busy || !changed}>
            {saveState.loading ? (
              <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
            ) : null}
            {t('Pages.Organizer.Common.Save')}
          </Button>
        </form>

        {hasApiKey ? (
          <div className="space-y-4 border-t border-line pt-4">
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[max-content_1fr]">
              <dt className="text-ink-muted">{t(`${K}.StartListSent`)}</dt>
              <dd className="tabular-nums">
                {sent(integration.startListUploadedAt)}
              </dd>
              <dt className="text-ink-muted">{t(`${K}.ResultsSent`)}</dt>
              <dd className="tabular-nums">
                {sent(integration.resultsUploadedAt)}
              </dd>
            </dl>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={busy || !integration.enabled}
                onClick={() =>
                  void run(
                    () => request({ variables: { eventId, provider } }),
                    'Requested'
                  )
                }
              >
                <Send aria-hidden className="h-4 w-4" />
                {t(`${K}.SendNow`)}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setRemoving(true)}
              >
                <Trash2 aria-hidden className="h-4 w-4" />
                {t(`${K}.Remove`)}
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t(`${K}.RemoveTitle`)}
        description={t(`${K}.RemoveText`)}
        confirmText={t(`${K}.Remove`)}
        cancelText={t('Operations.Cancel', { ns: 'common' })}
        variant="destructive"
        onConfirm={() => {
          setRemoving(false);
          setChoice(null);
          void run(
            () => remove({ variables: { eventId, provider } }),
            'Removed'
          );
        }}
      />
    </Card>
  );
}
