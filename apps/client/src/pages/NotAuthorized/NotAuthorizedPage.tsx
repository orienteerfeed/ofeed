import type { ForbiddenArea } from '@/lib/guards';
import { useTranslation } from 'react-i18next';
import { ErrorStateView } from '../NotFound/ErrorStateView';

export interface NotAuthorizedPageProps {
  /**
   * `event`: organizer-only event pages ("event area", control flag).
   * `admin` (default): administration and any other 403 (out-of-bounds,
   * ISOM purple stripes).
   */
  area?: ForbiddenArea;
}

export const NotAuthorizedPage = ({
  area = 'admin',
}: NotAuthorizedPageProps) => {
  const { t } = useTranslation();
  const isEvent = area === 'event';
  const variant = isEvent ? 'EventArea' : 'OutOfBounds';
  return (
    <ErrorStateView
      code="403"
      art={isEvent ? 'flag' : 'stripes'}
      seed={isEvent ? 'ofeed-403-event' : 'ofeed-403-out-of-bounds'}
      title={t(`Pages.ErrorPages.${variant}.Title`)}
      description={t(`Pages.ErrorPages.${variant}.Description`)}
    />
  );
};
