import { useMutation, useQuery } from '@apollo/client/react';
import { Bot, Unplug } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { config } from '@/config';
import { groupConnectorScopes } from '@/lib/connector-scopes';
import {
  MY_CONNECTED_APPLICATIONS,
  REVOKE_ALL_CONNECTED_APPLICATIONS,
  REVOKE_CONNECTED_APPLICATION,
  type ConnectedApplicationsData,
} from '@/pages/Connect/connect.graphql';

type Pending = { kind: 'one'; id: string; name: string } | { kind: 'all' };

/** The MCP endpoint users paste into their assistant (same origin as the web app). */
export function connectorEndpoint(origin: string = window.location.origin) {
  return `${origin}/mcp`;
}

function UsageMeter({
  label,
  used,
  limit,
}: {
  label: string;
  used: number | null;
  limit: number;
}) {
  const value = used ?? 0;
  const percent = Math.min(100, Math.round((value / Math.max(1, limit)) * 100));
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-sm">
        <span className="text-ink-muted">{label}</span>
        <span className="tabular-nums text-ink">
          {used === null ? '–' : value} / {limit}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={value}
        className="h-2 overflow-hidden rounded-full bg-surface"
      >
        <div className="h-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** Profile section listing AI assistants connected through OAuth, with revoke. */
export function ConnectedApplications() {
  const { t, i18n } = useTranslation();
  const { data, loading, error, refetch } = useQuery<ConnectedApplicationsData>(
    MY_CONNECTED_APPLICATIONS,
    { fetchPolicy: 'network-only' }
  );
  const options = {
    refetchQueries: ['MyConnectedApplications'],
    awaitRefetchQueries: true,
  };
  const [revokeOne, oneState] = useMutation(
    REVOKE_CONNECTED_APPLICATION,
    options
  );
  const [revokeAll, allState] = useMutation(
    REVOKE_ALL_CONNECTED_APPLICATIONS,
    options
  );
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [failed, setFailed] = useState(false);
  const busy = oneState.loading || allState.loading;
  const apps = data?.myConnectedApplications ?? [];
  const usage = data?.myConnectorUsage ?? null;
  const date = (value: string | null) =>
    value
      ? new Date(value).toLocaleString(i18n.language)
      : t('Connector.Profile.Never');

  const run = async (pending: Pending) => {
    setFailed(false);
    try {
      if (pending.kind === 'one')
        await revokeOne({ variables: { id: pending.id } });
      else await revokeAll();
    } catch {
      setFailed(true);
    } finally {
      setConfirm(null);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('Connector.Profile.Title')}</CardTitle>
          <CardDescription>
            {t('Connector.Profile.Description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading && !data && (
            <p role="status">{t('Connector.Common.Loading')}</p>
          )}
          {error && (
            <div role="alert" className="space-y-2">
              <p>{t('Connector.Profile.LoadError')}</p>
              <Button
                variant="outline"
                onClick={() => void refetch().catch(() => {})}
              >
                {t('Connector.Common.Retry')}
              </Button>
            </div>
          )}
          {failed && (
            <p role="alert" className="text-destructive">
              {t('Connector.Profile.ActionError')}
            </p>
          )}
          {usage?.suspended && (
            <p
              role="status"
              className="rounded-md border border-line p-3 text-sm"
            >
              {t('Connector.Profile.Suspended')}
            </p>
          )}
          {!loading && !error && apps.length === 0 && (
            <p className="rounded-md border border-line p-4 text-ink-muted">
              {t('Connector.Profile.Empty')}
            </p>
          )}
          <ul className="divide-y rounded-md border border-line empty:hidden">
            {apps.map(app => (
              <li key={app.id} className="space-y-3 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                      <Bot aria-hidden className="size-4" />
                      <span className="break-words">{app.clientName}</span>
                      <Badge variant={app.verified ? 'default' : 'secondary'}>
                        {app.verified
                          ? t('Connector.Common.Verified')
                          : t('Connector.Common.Unverified')}
                      </Badge>
                      {app.disabled && (
                        <Badge variant="outline">
                          {t('Connector.Profile.DisabledByAdmin')}
                        </Badge>
                      )}
                    </p>
                    <p className="text-sm text-ink-muted">
                      {t('Connector.Profile.Connected', {
                        date: date(app.createdAt),
                      })}
                      {' · '}
                      {t('Connector.Profile.LastUsed', {
                        date: date(app.lastUsedAt),
                      })}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    disabled={busy}
                    aria-label={t('Connector.Profile.RevokeLabel', {
                      name: app.clientName,
                    })}
                    onClick={() =>
                      setConfirm({
                        kind: 'one',
                        id: app.id,
                        name: app.clientName,
                      })
                    }
                  >
                    <Unplug aria-hidden className="mr-2 size-4" />
                    {t('Connector.Profile.Revoke')}
                  </Button>
                </div>
                <ul
                  className="flex flex-wrap gap-1.5"
                  aria-label={t('Connector.Profile.Permissions')}
                >
                  {groupConnectorScopes(app.scopes).flatMap(group =>
                    group.scopes.map(scope => (
                      <li key={scope.scope}>
                        <Badge variant="outline">{t(scope.titleKey)}</Badge>
                      </li>
                    ))
                  )}
                </ul>
              </li>
            ))}
          </ul>
          {apps.length > 1 && (
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm({ kind: 'all' })}
            >
              {t('Connector.Profile.RevokeAll')}
            </Button>
          )}
        </CardContent>
      </Card>

      {usage && (
        <Card>
          <CardHeader>
            <CardTitle>{t('Connector.Profile.UsageTitle')}</CardTitle>
            <CardDescription>
              {t('Connector.Profile.UsageDescription')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <UsageMeter
              label={t('Connector.Profile.Today')}
              used={usage.dayUnits}
              limit={usage.dayLimit}
            />
            <UsageMeter
              label={t('Connector.Profile.ThisMonth')}
              used={usage.monthUnits}
              limit={usage.monthLimit}
            />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>{t('Connector.Profile.SetupTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-ink">
          <p>{t('Connector.Profile.SetupStep')}</p>
          <code className="block break-all rounded-md bg-surface p-3">
            {connectorEndpoint()}
          </code>
          <ul className="list-disc space-y-1 pl-5 text-ink-muted">
            <li>{t('Connector.Profile.Explain.Reads')}</li>
            <li>{t('Connector.Profile.Explain.Writes')}</li>
            <li>{t('Connector.Profile.Explain.Approvals')}</li>
            <li>{t('Connector.Profile.Explain.Unpublished')}</li>
            <li>{t('Connector.Profile.Explain.Data')}</li>
          </ul>
          {config.DOCS_URL && (
            <a
              className="underline underline-offset-2"
              href={config.DOCS_URL}
              target="_blank"
              rel="noreferrer"
            >
              {t('Connector.Profile.Docs')}
            </a>
          )}
        </CardContent>
      </Card>

      <AlertDialog
        open={!!confirm}
        onOpenChange={open => {
          if (!open && !busy) setConfirm(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirm?.kind === 'all'
                ? t('Connector.Profile.ConfirmAllTitle')
                : t('Connector.Profile.ConfirmTitle', {
                    name: confirm?.kind === 'one' ? confirm.name : '',
                  })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('Connector.Profile.ConfirmDescription')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>
              {t('Connector.Common.Cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={busy}
              onClick={event => {
                event.preventDefault();
                if (confirm) void run(confirm);
              }}
            >
              {t('Connector.Profile.Revoke')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
