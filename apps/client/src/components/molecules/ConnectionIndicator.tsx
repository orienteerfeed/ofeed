import type {
  ConnectionIndicator as Indicator,
  ConnectionState,
} from '@repo/event-core';
import {
  CircleCheck,
  CloudOff,
  OctagonAlert,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const STATE_KEYS = {
  ONLINE_SYNCED: 'Synced',
  PENDING: 'Pending',
  SYNCHRONIZING: 'Synchronizing',
  SYNC_FAILED: 'SyncFailed',
  OFFLINE: 'Offline',
  CLOUD_UNAVAILABLE: 'CloudUnavailable',
  DEGRADED: 'Degraded',
  EDGE_CONNECTED: 'EdgeConnected',
  CONFLICTS: 'Conflicts',
  AUTH_EXPIRED: 'AuthExpired',
  STORAGE_FAILURE: 'StorageFailure',
} as const satisfies Record<ConnectionState, string>;

const SEVERITY_STYLES: Record<Indicator['severity'], string> = {
  ok: 'border-emerald-600/40 text-emerald-700 dark:text-emerald-400',
  info: 'border-sky-600/40 text-sky-700 dark:text-sky-400',
  warning: 'border-amber-600/50 text-amber-700 dark:text-amber-400',
  critical: 'border-destructive text-destructive',
};

function StateIcon({ state }: { state: ConnectionState }) {
  const className = 'size-4 shrink-0';
  switch (state) {
    case 'ONLINE_SYNCED':
      return <CircleCheck className={className} aria-hidden />;
    case 'PENDING':
    case 'SYNCHRONIZING':
    case 'EDGE_CONNECTED':
      return (
        <RefreshCw
          className={cn(className, state === 'SYNCHRONIZING' && 'animate-spin')}
          aria-hidden
        />
      );
    case 'OFFLINE':
    case 'CLOUD_UNAVAILABLE':
      return <CloudOff className={className} aria-hidden />;
    case 'AUTH_EXPIRED':
    case 'STORAGE_FAILURE':
      return <OctagonAlert className={className} aria-hidden />;
    default:
      return <TriangleAlert className={className} aria-hidden />;
  }
}

export interface ConnectionIndicatorProps {
  indicator: Indicator;
  onRetry?: () => void;
  className?: string;
}

/**
 * Shows whether this device's changes reached OFeed. "Synchronized" is shown
 * only when nothing is pending, conflicting or rejected and the server was
 * reached — never from `navigator.onLine` alone.
 */
export function ConnectionIndicator({
  indicator,
  onRetry,
  className,
}: ConnectionIndicatorProps) {
  const { t } = useTranslation('common');
  const { pending, conflicts, rejected } = indicator.values;
  const canRetry =
    onRetry !== undefined &&
    pending > 0 &&
    indicator.state !== 'SYNCHRONIZING' &&
    indicator.state !== 'AUTH_EXPIRED';
  return (
    <div
      role="status"
      aria-live="polite"
      data-state={indicator.state}
      className={cn(
        'inline-flex items-center gap-2 rounded-md border px-2.5 py-1 text-sm',
        SEVERITY_STYLES[indicator.severity],
        className
      )}
    >
      <StateIcon state={indicator.state} />
      <span className="font-medium">
        {t(`Connectivity.${STATE_KEYS[indicator.state]}`)}
      </span>
      {pending > 0 && (
        <span className="text-muted-foreground">
          {t('Connectivity.PendingCount', { count: pending })}
        </span>
      )}
      {conflicts > 0 && (
        <span>{t('Connectivity.ConflictCount', { count: conflicts })}</span>
      )}
      {rejected > 0 && (
        <span>{t('Connectivity.RejectedCount', { count: rejected })}</span>
      )}
      {canRetry && (
        <Button
          size="sm"
          variant="ghost"
          className="h-7 px-2"
          onClick={onRetry}
        >
          {t('Connectivity.RetryNow')}
        </Button>
      )}
    </div>
  );
}
