import { useQuery } from '@apollo/client/react';
import { CircleCheck, Circle, Clock } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import {
  ApiErrorAlert,
  SectionLoading,
} from '@/pages/Organizer/OrganizerParts';

import { DATA_SOURCE_I18N } from './EventDataSourceExplanation';
import {
  EVENT_SOURCE_CONNECTION,
  type EventSourceConnection,
  type EventSourceConnectionData,
} from './event-source-connection.gql';

const K = `${DATA_SOURCE_I18N}.Status`;

/** True when competition data arrived through the source's channel. */
export function hasReceivedData(connection: EventSourceConnection): boolean {
  if (connection.connection === 'MEOS') return connection.received.length > 0;
  if (connection.connection === 'ORIS') return connection.lastSyncAt !== null;
  return connection.received.some(
    item =>
      item.payloadType === 'StartList' || item.payloadType === 'ResultList'
  );
}

function Row({
  done,
  pending,
  title,
  children,
}: {
  done: boolean;
  pending?: boolean;
  title: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const Icon = done ? CircleCheck : pending ? Clock : Circle;
  return (
    <li className="flex items-start gap-3 py-2">
      <Icon
        role="img"
        aria-label={t(
          `${K}.State.${done ? 'Done' : pending ? 'Waiting' : 'Open'}`
        )}
        className={
          done
            ? 'mt-0.5 size-5 shrink-0 text-success'
            : 'mt-0.5 size-5 shrink-0 text-ink-muted'
        }
      />
      <div className="min-w-0 text-sm">
        <p className="font-medium">{title}</p>
        {children ? <div className="text-ink-muted">{children}</div> : null}
      </div>
    </li>
  );
}

/**
 * What OFeed knows about the connection: credentials prepared, data received.
 * It never claims a live connection; no data yet is a normal state, not an
 * error.
 */
export function EventSourceConnectionStatus({ eventId }: { eventId: string }) {
  const { t, i18n } = useTranslation();
  const { data, loading, error } = useQuery<EventSourceConnectionData>(
    EVENT_SOURCE_CONNECTION,
    { variables: { eventId }, fetchPolicy: 'cache-and-network' }
  );
  const status = data?.eventSourceConnection;
  const format = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(iso));

  if (loading && !status)
    return <SectionLoading label={t('Pages.Organizer.Loading')} />;
  if (error && !status) return <ApiErrorAlert error={error} />;
  if (!status || !status.connection) return null;

  const received = hasReceivedData(status);
  const needsCredentials = status.connection !== 'ORIS';
  const credentialsDone =
    status.credentialsConfigured &&
    (status.connection !== 'MEOS' || status.meosBindingConfigured);

  return (
    <section aria-labelledby="source-connection-status" className="space-y-2">
      <h3 id="source-connection-status" className="text-base font-semibold">
        {t(`${K}.Title`)}
      </h3>
      <ul className="divide-y divide-line">
        <Row done title={t(`${K}.Instructions`)} />
        {needsCredentials ? (
          <Row done={credentialsDone} title={t(`${K}.Credentials`)}>
            {status.credentialsExpireAt
              ? t(`${K}.ExpiresAt`, {
                  date: format(status.credentialsExpireAt),
                })
              : t(`${K}.CredentialsMissing`)}
          </Row>
        ) : null}
        <Row done={received} pending={!received} title={t(`${K}.Received`)}>
          {received ? (
            <>
              {status.lastReceivedAt ? (
                <p>
                  {t(`${K}.LastTransfer`, {
                    date: format(status.lastReceivedAt),
                    type: status.lastPayloadType ?? '',
                  })}
                </p>
              ) : status.lastSyncAt ? (
                <p>{t(`${K}.LastSync`, { date: format(status.lastSyncAt) })}</p>
              ) : null}
              <p className="tabular-nums">
                {t(`${K}.Counts`, {
                  classes: status.classes,
                  competitors: status.competitors,
                  results: status.competitorsWithResult,
                })}
              </p>
            </>
          ) : (
            t(`${K}.Waiting.${status.connection}`)
          )}
        </Row>
      </ul>
    </section>
  );
}
