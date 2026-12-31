import { Link } from '@tanstack/react-router';
import { FileChartColumn } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import PATHNAMES from '@/lib/paths/pathnames';
import { useIsAuthenticated } from '@/stores/auth';
import { useMyRaceCompetitorId } from './useMyRaceCompetitorId';

/** Anonymous visitors never trigger the identity query. */
export function MyRaceButton({ eventId }: { eventId: string }) {
  return useIsAuthenticated() ? <MyRaceLink eventId={eventId} /> : null;
}

function MyRaceLink({ eventId }: { eventId: string }) {
  const { t } = useTranslation();
  const competitorId = useMyRaceCompetitorId(eventId);
  if (competitorId === null) return null;
  const report = PATHNAMES.eventRaceReport(eventId, competitorId);
  return (
    <div className="container mx-auto px-4 pb-3">
      <Button asChild className="w-full sm:w-auto">
        <Link to={report.to} params={report.params}>
          <FileChartColumn aria-hidden="true" />
          {t('Pages.Event.PerformanceReport.MyPerformance')}
        </Link>
      </Button>
    </div>
  );
}
