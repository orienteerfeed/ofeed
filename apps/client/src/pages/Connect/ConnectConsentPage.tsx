import { useMutation, useQuery } from '@apollo/client/react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { groupConnectorScopes } from '@/lib/connector-scopes';
import { AuthPageLayout } from '@/templates';

import {
  APPROVE_CONNECTOR_AUTHORIZATION,
  CONNECTOR_AUTHORIZATION_REQUEST,
  DENY_CONNECTOR_AUTHORIZATION,
  type ConnectorAuthorizationRequestData,
  type ConnectorDecisionData,
} from './connect.graphql';
import { graphQLErrorCode } from './graphql-error';

interface ConnectConsentPageProps {
  requestId: string | null;
  /** OAuth error code the server sent instead of a request (no valid redirect URI). */
  error: string | null;
}

const KNOWN_ERRORS = new Set([
  'invalid_request',
  'invalid_client',
  'invalid_redirect_uri',
  'invalid_scope',
  'unauthorized_client',
  'access_denied',
  'server_error',
  'temporarily_unavailable',
]);

/**
 * OAuth consent for an AI connector. The decision is sent by the signed-in
 * user's own session; the server answers with the client's registered
 * redirect URI, which is the only place this page navigates to.
 */
export function ConnectConsentPage({
  requestId,
  error,
}: ConnectConsentPageProps) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  const [decided, setDecided] = useState(false);
  const {
    data,
    loading,
    error: loadError,
  } = useQuery<ConnectorAuthorizationRequestData, { requestId: string }>(
    CONNECTOR_AUTHORIZATION_REQUEST,
    {
      variables: { requestId: requestId ?? '' },
      skip: !requestId || !!error,
      fetchPolicy: 'network-only',
    }
  );
  const [approve, approveState] = useMutation<ConnectorDecisionData>(
    APPROVE_CONNECTOR_AUTHORIZATION
  );
  const [deny, denyState] = useMutation<ConnectorDecisionData>(
    DENY_CONNECTOR_AUTHORIZATION
  );
  const pending = approveState.loading || denyState.loading || decided;
  const decisionError = approveState.error ?? denyState.error;

  useEffect(() => {
    heading.current?.focus();
  }, [loading, data, error]);

  const request = data?.connectorAuthorizationRequest;

  const decide = async (kind: 'approve' | 'deny') => {
    if (!requestId) return;
    const result =
      kind === 'approve'
        ? await approve({ variables: { requestId } })
        : await deny({ variables: { requestId } });
    const url =
      result.data?.approveConnectorAuthorization?.redirectUrl ??
      result.data?.denyConnectorAuthorization?.redirectUrl;
    if (url) {
      setDecided(true);
      window.location.assign(url);
    }
  };

  const failure =
    error ??
    (!requestId ? 'invalid_request' : null) ??
    (loadError ? (graphQLErrorCode(loadError) ?? 'server_error') : null);

  return (
    <AuthPageLayout t={t} pageName={t('Connector.Consent.PageTitle')}>
      <div className="space-y-6">
        {loading && (
          <p role="status" className="text-ink-muted">
            {t('Connector.Common.Loading')}
          </p>
        )}

        {failure && !loading && (
          <div className="space-y-3" role="alert">
            <h1
              ref={heading}
              tabIndex={-1}
              className="text-2xl font-bold tracking-tight text-ink outline-none"
            >
              {t('Connector.Consent.ErrorTitle')}
            </h1>
            <p className="text-ink-muted">
              {t(
                `Connector.Consent.Errors.${KNOWN_ERRORS.has(failure) ? failure : failure.startsWith('CONSENT_') ? failure : 'server_error'}`,
                { defaultValue: t('Connector.Consent.Errors.server_error') }
              )}
            </p>
            <p className="text-sm text-ink-muted">
              {t('Connector.Consent.ErrorHint')}
            </p>
          </div>
        )}

        {request && !failure && (
          <>
            <div className="space-y-2">
              <h1
                ref={heading}
                tabIndex={-1}
                className="text-2xl font-bold tracking-tight text-ink outline-none"
              >
                {t('Connector.Consent.Title', { client: request.client.name })}
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                <span>
                  {t('Connector.Consent.RedirectHost', {
                    host: request.client.redirectHost,
                  })}
                </span>
                {request.client.verified ? (
                  <Badge variant="default">
                    <ShieldCheck aria-hidden className="mr-1 size-3.5" />
                    {t('Connector.Common.Verified')}
                  </Badge>
                ) : (
                  <Badge variant="secondary">
                    {t('Connector.Common.Unverified')}
                  </Badge>
                )}
              </div>
              {!request.client.verified && (
                <p className="flex gap-2 rounded-md border border-line p-3 text-sm text-ink">
                  <AlertTriangle
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0"
                  />
                  {t('Connector.Consent.UnverifiedWarning')}
                </p>
              )}
            </div>

            <section aria-labelledby="consent-scopes" className="space-y-4">
              <h2 id="consent-scopes" className="font-semibold text-ink">
                {t('Connector.Consent.WillBeAbleTo')}
              </h2>
              {groupConnectorScopes(request.scopes).map(({ group, scopes }) => (
                <div key={group} className="space-y-2">
                  <h3 className="text-sm font-semibold uppercase tracking-wide text-ink-muted">
                    {t(`Connector.Groups.${group}`)}
                  </h3>
                  <ul className="divide-y rounded-md border border-line">
                    {scopes.map(scope => (
                      <li key={scope.scope} className="space-y-1 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">
                            {t(scope.titleKey)}
                          </span>
                          {scope.write && (
                            <Badge variant="outline">
                              {t('Connector.Common.CanChange')}
                            </Badge>
                          )}
                          {scope.financial && (
                            <Badge variant="outline">
                              {t('Connector.Common.NeedsApproval')}
                            </Badge>
                          )}
                          {!request.previouslyGrantedScopes.includes(
                            scope.scope
                          ) &&
                            request.previouslyGrantedScopes.length > 0 && (
                              <Badge variant="secondary">
                                {t('Connector.Consent.New')}
                              </Badge>
                            )}
                        </div>
                        <p className="text-sm text-ink-muted">
                          {t(scope.descriptionKey)}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>

            <ul className="list-disc space-y-1 pl-5 text-sm text-ink-muted">
              <li>{t('Connector.Consent.Guarantee.Unpublished')}</li>
              <li>{t('Connector.Consent.Guarantee.Approval')}</li>
              <li>{t('Connector.Consent.Guarantee.Revoke')}</li>
            </ul>

            {decisionError && (
              <p role="alert" className="text-sm text-destructive">
                {t(
                  `Connector.Consent.Errors.${graphQLErrorCode(decisionError) ?? 'server_error'}`,
                  { defaultValue: t('Connector.Consent.Errors.server_error') }
                )}
              </p>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                disabled={pending}
                onClick={() => void decide('deny').catch(() => {})}
              >
                {t('Connector.Consent.Deny')}
              </Button>
              <Button
                disabled={pending}
                onClick={() => void decide('approve').catch(() => {})}
              >
                {t('Connector.Consent.Allow', { client: request.client.name })}
              </Button>
            </div>
          </>
        )}
      </div>
    </AuthPageLayout>
  );
}
