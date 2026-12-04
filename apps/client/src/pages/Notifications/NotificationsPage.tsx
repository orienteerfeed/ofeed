import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MainPageLayout } from '@/templates';
import { Button } from '@/components/ui/button';
import { NotificationInbox } from '@/components/molecules/NotificationInbox';
import { useNotifications } from '@/hooks/useNotifications';

export function NotificationsPage() {
  const { t } = useTranslation();
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const { data, loading, error, refetch } = useNotifications(
    cursors[cursors.length - 1]
  );
  return (
    <MainPageLayout t={t}>
      <div className="mx-auto max-w-3xl px-0 py-6 md:px-4 md:py-10">
        <NotificationInbox
          variant="page"
          data={data}
          loading={loading}
          failed={!!error}
          retry={() => {
            void refetch().catch(() => {});
          }}
        />
        <nav
          aria-label={t('Notifications.Pagination')}
          className="mt-6 grid grid-cols-2 gap-3 px-4 md:px-0"
        >
          <Button
            variant="outline"
            size="lg"
            disabled={loading || cursors.length === 1}
            onClick={() => setCursors(values => values.slice(0, -1))}
          >
            {t('Notifications.Previous')}
          </Button>
          <Button
            variant="outline"
            size="lg"
            disabled={loading || !data?.hasNextPage}
            onClick={() => {
              if (data?.endCursor)
                setCursors(values => [...values, data.endCursor]);
            }}
          >
            {t('Notifications.Next')}
          </Button>
        </nav>
      </div>
    </MainPageLayout>
  );
}
