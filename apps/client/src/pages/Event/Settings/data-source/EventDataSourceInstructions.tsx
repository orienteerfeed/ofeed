import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import PATHNAMES from '@/lib/paths/pathnames';
import type { EventDataSourceValue } from '@repo/shared';
import { Link } from '@tanstack/react-router';
import { AlertTriangle, KeyRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { ConnectionField } from './ConnectionField';
import { DATA_SOURCE_I18N } from './EventDataSourceExplanation';
import { MeosConnectionPanel } from './MeosConnectionPanel';
import { QuickEventConnectionPanel } from './QuickEventConnectionPanel';
import { connectionUrls } from './connection-urls';

const K = `${DATA_SOURCE_I18N}.Connection`;
/** Warn this long before the event password stops working. */
const EXPIRY_WARNING_MS = 2 * 24 * 60 * 60 * 1000;

export interface EventDataSourceInstructionsProps {
  eventId: string;
  source: EventDataSourceValue | null;
  /** Owner or admin: may read and set the event password. */
  canSeePassword: boolean;
  password: string | null;
  passwordExpiresAt: string | null | undefined;
  meosBindings: readonly { id: number }[];
  onChanged: () => Promise<unknown> | void;
  /** Password form, shown when the owner has not set the password yet. */
  passwordForm?: ReactNode;
  now?: Date;
}

/** How the chosen system sends its data to OFeed, step by step. */
export function EventDataSourceInstructions({
  eventId,
  source,
  canSeePassword,
  password,
  passwordExpiresAt,
  meosBindings,
  onChanged,
  passwordForm,
  now = new Date(),
}: EventDataSourceInstructionsProps) {
  const { t } = useTranslation();
  if (!source) return null;
  const settings = (tab: string) => ({
    ...PATHNAMES.eventSettings(eventId),
    search: { tab },
  });

  if (source === 'OFEED' || source === 'ORIS') {
    return (
      <section aria-labelledby="source-instructions" className="space-y-2">
        <h3 id="source-instructions" className="text-base font-semibold">
          {t(`${K}.Title`)}
        </h3>
        <p className="text-sm text-ink-muted">{t(`${K}.${source}.Body`)}</p>
        <Link
          to={settings(source === 'ORIS' ? 'sync' : 'classes').to}
          params={settings('classes').params}
          search={settings(source === 'ORIS' ? 'sync' : 'classes').search}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {t(`${K}.${source}.Action`)}
        </Link>
      </section>
    );
  }

  const usable = password && password.length > 0 ? password : null;
  const expiresAt = passwordExpiresAt ? new Date(passwordExpiresAt) : null;
  const expired = expiresAt !== null && expiresAt <= now;
  const expiringSoon =
    expiresAt !== null &&
    !expired &&
    expiresAt.getTime() - now.getTime() < EXPIRY_WARNING_MS;

  return (
    <section aria-labelledby="source-instructions" className="space-y-4">
      <h3 id="source-instructions" className="text-base font-semibold">
        {t(`${K}.Title`)}
      </h3>

      {!canSeePassword ? (
        <Alert role="note">
          <KeyRound aria-hidden />
          <AlertTitle>{t(`${K}.PasswordOwnerOnly.Title`)}</AlertTitle>
          <AlertDescription>
            {t(`${K}.PasswordOwnerOnly.Body`)}
          </AlertDescription>
        </Alert>
      ) : !usable || expired ? (
        <div className="space-y-3">
          <Alert role="note">
            <KeyRound aria-hidden />
            <AlertTitle>{t(`${K}.PasswordMissing.Title`)}</AlertTitle>
            <AlertDescription>
              {t(`${K}.PasswordMissing.Body`)}
            </AlertDescription>
          </Alert>
          {passwordForm}
        </div>
      ) : expiringSoon ? (
        <Alert role="note">
          <AlertTriangle aria-hidden />
          <AlertTitle>{t(`${K}.PasswordExpiring.Title`)}</AlertTitle>
          <AlertDescription>{t(`${K}.PasswordExpiring.Body`)}</AlertDescription>
        </Alert>
      ) : null}

      {source === 'QUICKEVENT' ? (
        <QuickEventConnectionPanel eventId={eventId} password={usable} />
      ) : source === 'MEOS' ? (
        <MeosConnectionPanel
          eventId={eventId}
          password={usable}
          bindings={meosBindings}
          canManage={canSeePassword}
          onChanged={onChanged}
        />
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink-muted">{t(`${K}.IOF_XML.Body`)}</p>
          <ConnectionField
            label={t('Pages.Event.Integration.Card.ApiBaseUrl')}
            value={connectionUrls().apiBase}
          />
          <ConnectionField
            label={t('Pages.Event.Integration.Card.EventId')}
            value={eventId}
          />
          {usable ? (
            <ConnectionField
              label={t('Pages.Event.Integration.Card.EventPassword')}
              value={usable}
              secret
            />
          ) : null}
          <Link
            to={settings('files').to}
            params={settings('files').params}
            search={settings('files').search}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t(`${K}.IOF_XML.Action`)}
          </Link>
        </div>
      )}
    </section>
  );
}
