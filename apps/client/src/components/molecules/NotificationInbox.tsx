import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import type { NotificationPage, UserNotification } from '@repo/shared';
import { useMarkAllAsRead, useMarkAsRead } from '@/hooks/useNotifications';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatSecondsToTime } from '@/lib/date';
import { formatCompetitorStatus } from '@/lib/competitor-status';
import {
  Banknote,
  Flag,
  Nfc,
  Play,
  Radio,
  RefreshCw,
  UserPlus,
  type LucideIcon,
} from 'lucide-react';

const notificationTitleKeys = {
  ENTRY_ORDER_RECEIVED: 'Notifications.NewOrder',
  ENTRY_PAYMENT_RECEIVED: 'Notifications.NewPayment',
  COMPETITOR_STARTED: 'Favorites.Started',
  COMPETITOR_RADIO: 'Favorites.Radio',
  COMPETITOR_FINISHED: 'Favorites.Finished',
  COMPETITOR_READOUT: 'Favorites.Readout',
  COMPETITOR_RESULT_CHANGED: 'Favorites.Changed',
} as const;

const notificationIcons: Record<UserNotification['kind'], LucideIcon> = {
  ENTRY_ORDER_RECEIVED: UserPlus,
  ENTRY_PAYMENT_RECEIVED: Banknote,
  COMPETITOR_STARTED: Play,
  COMPETITOR_RADIO: Radio,
  COMPETITOR_FINISHED: Flag,
  COMPETITOR_READOUT: Nfc,
  COMPETITOR_RESULT_CHANGED: RefreshCw,
};

/** "2 min ago" within a day, otherwise a short date and time. */
export function formatNotificationTime(
  createdAt: string,
  language: string | undefined,
  now: number = Date.now()
): string {
  const date = new Date(createdAt);
  const diffMinutes = Math.round((date.getTime() - now) / 60_000);
  if (diffMinutes <= 0 && diffMinutes > -60) {
    return new Intl.RelativeTimeFormat(language, {
      numeric: 'auto',
      style: 'short',
    }).format(diffMinutes, 'minute');
  }
  if (diffMinutes <= 0 && diffMinutes > -24 * 60) {
    return new Intl.RelativeTimeFormat(language, {
      numeric: 'auto',
      style: 'short',
    }).format(Math.round(diffMinutes / 60), 'hour');
  }
  return date.toLocaleString(language, {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function NotificationInbox({
  data,
  loading,
  failed,
  retry,
  onSelect,
  variant = 'popover',
}: {
  data: NotificationPage | undefined;
  loading: boolean;
  failed: boolean;
  retry: () => void;
  onSelect?: () => void;
  /** `page` renders the page title (h1) and the unread summary. */
  variant?: 'popover' | 'page';
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [markRead, readState] = useMarkAsRead();
  const [markAll, allState] = useMarkAllAsRead();
  const [actionFailed, setActionFailed] = useState(false);
  const select = async (notification: UserNotification) => {
    setActionFailed(false);
    try {
      if (!notification.readAt)
        await markRead({ variables: { id: notification.id } });
      onSelect?.();
      if (notification.competitorId) {
        await navigate({
          to: '/events/$eventId',
          params: { eventId: notification.eventId },
          search: { tab: 'results', view: 'favorites' },
        });
      } else if (notification.entryId)
        await navigate({
          to: '/events/$eventId/entries/$entryId',
          params: {
            eventId: notification.eventId,
            entryId: notification.entryId,
          },
        });
    } catch {
      setActionFailed(true);
    }
  };
  return (
    <div aria-busy={loading}>
      <div
        className={cn(
          'flex items-center justify-between gap-3',
          variant === 'page'
            ? 'items-end px-4 pb-4 md:px-0'
            : 'border-b border-line p-3'
        )}
      >
        {variant === 'page' ? (
          <div>
            <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] text-ink md:text-[34px]">
              {t('Notifications.Title')}
            </h1>
            <p className="text-[13px] text-ink-muted" aria-live="polite">
              {t('Notifications.UnreadCount', {
                count: data?.unreadCount ?? 0,
              })}
            </p>
          </div>
        ) : (
          <h2 className="font-semibold text-ink">
            {t('Notifications.Title')}{' '}
            <span aria-live="polite">({data?.unreadCount ?? 0})</span>
          </h2>
        )}
        {!!data?.unreadCount && (
          <Button
            size="sm"
            variant="ghost"
            className="px-2 font-semibold"
            disabled={allState.loading}
            onClick={() => {
              setActionFailed(false);
              void markAll().catch(() => setActionFailed(true));
            }}
          >
            {t('Notifications.MarkAllRead')}
          </Button>
        )}
      </div>
      {loading && !data && (
        <p className="p-4" role="status">
          {t('Notifications.Loading')}
        </p>
      )}
      {failed && (
        <div className="p-4" role="alert">
          <p>{t('Notifications.LoadError')}</p>
          <Button variant="outline" onClick={retry}>
            {t('Notifications.Retry')}
          </Button>
        </div>
      )}
      {actionFailed && (
        <p className="p-4 text-error" role="alert">
          {t('Notifications.ActionError')}
        </p>
      )}
      {!loading && !failed && !data?.notifications.length && (
        <p className="p-4 text-sm text-ink-muted">{t('Notifications.Empty')}</p>
      )}
      <ul
        className={cn(
          'divide-y divide-line',
          variant === 'page' && 'border-y border-line'
        )}
      >
        {data?.notifications.map(notification => {
          const Icon = notificationIcons[notification.kind] ?? Radio;
          const unread = !notification.readAt;
          return (
            <li key={notification.id}>
              <button
                type="button"
                data-unread={unread || undefined}
                className={cn(
                  'flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-sunk focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
                  unread && 'bg-surface'
                )}
                disabled={readState.loading}
                onClick={() => {
                  void select(notification);
                }}
              >
                <span
                  aria-hidden
                  className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-raised text-ink"
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {t(notificationTitleKeys[notification.kind])}
                    </span>
                    <time
                      className="shrink-0 text-xs tabular-nums text-ink-muted"
                      dateTime={notification.createdAt}
                      title={new Date(notification.createdAt).toLocaleString(
                        i18n.resolvedLanguage
                      )}
                    >
                      {formatNotificationTime(
                        notification.createdAt,
                        i18n.resolvedLanguage
                      )}
                    </time>
                  </span>
                  <span className="block break-words text-sm text-ink">
                    {notification.kind === 'ENTRY_ORDER_RECEIVED'
                      ? t('Notifications.OrderDetails', {
                          count: notification.itemCount ?? 0,
                        })
                      : notification.kind !== 'ENTRY_PAYMENT_RECEIVED'
                        ? notification.kind === 'COMPETITOR_STARTED'
                          ? notification.competitorName
                          : notification.kind === 'COMPETITOR_RADIO'
                            ? t('Favorites.RadioDetails', {
                                name: notification.competitorName ?? '',
                                code: notification.controlCode ?? '—',
                                time:
                                  notification.splitTime == null
                                    ? '—'
                                    : formatSecondsToTime(
                                        notification.splitTime
                                      ),
                              })
                            : t('Favorites.CompetitorDetails', {
                                name: notification.competitorName ?? '',
                                status: formatCompetitorStatus(
                                  notification.status,
                                  t
                                ),
                                time:
                                  notification.raceTime == null
                                    ? '—'
                                    : formatSecondsToTime(
                                        notification.raceTime
                                      ),
                              })
                        : t('Notifications.PaymentDetails', {
                            amount: new Intl.NumberFormat(
                              i18n.resolvedLanguage,
                              {
                                style: 'currency',
                                currency: notification.currency ?? 'CZK',
                              }
                            ).format(Number(notification.amount)),
                            method:
                              notification.method === 'CASH'
                                ? t('Notifications.Cash')
                                : t('Notifications.Qr'),
                          })}
                  </span>
                  <span className="block break-words text-[13px] text-ink-muted">
                    {notification.eventName}
                  </span>
                </span>
                {unread && (
                  <span
                    role="img"
                    className="mt-2 size-2 shrink-0 rounded-full bg-info"
                    aria-label={t('Notifications.Unread')}
                  />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
