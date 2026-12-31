import type { RaceReport } from '@repo/shared';
import { useQuery } from '@apollo/client/react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import PATHNAMES from '@/lib/paths/pathnames';
import { MainPageLayout } from '@/templates/MainPageLayout';
import { RACE_REPORT } from './queries';
import { RaceReportView } from './RaceReportView';
import { useMyRaceCompetitorId } from './useMyRaceCompetitorId';

export function RaceReportPage({
  eventId,
  competitorId,
}: {
  eventId: string;
  competitorId: number;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Never cached: a revoked publication must remove the data.
  const { data, loading, error, refetch } = useQuery<{
    raceReport: RaceReport | null;
  }>(RACE_REPORT, {
    variables: { eventId, competitorId },
    fetchPolicy: 'no-cache',
    pollInterval: 30000,
  });
  const report = data?.raceReport;
  const myCompetitorId = useMyRaceCompetitorId(eventId);

  const openCompetitor = (id: number) => {
    const target = PATHNAMES.eventRaceReport(eventId, id);
    void navigate({ to: target.to, params: target.params });
  };

  return (
    <MainPageLayout t={t} pageName={t('Pages.Event.RaceReport.Title')}>
      <div className="container mx-auto space-y-4 px-4 pt-4 pb-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button asChild variant="ghost" size="sm" className="-ml-2">
            <Link
              to="/events/$eventId"
              params={{ eventId }}
              search={{
                tab: 'results',
                ...(report ? { class: report.className } : {}),
              }}
            >
              <ArrowLeft aria-hidden="true" />
              {t('Pages.Event.RaceReport.BackToResults')}
            </Link>
          </Button>
          {report && (
            <div className="flex flex-wrap items-center gap-2">
              {myCompetitorId !== null &&
                myCompetitorId !== report.competitor.id && (
                  <Button
                    size="sm"
                    onClick={() => openCompetitor(myCompetitorId)}
                  >
                    {t('Pages.Event.RaceReport.MyRace')}
                  </Button>
                )}
              <Label htmlFor="race-report-competitor">
                {t('Pages.Event.Splits.Competitor')}
              </Label>
              <Select
                value={String(report.competitor.id)}
                onValueChange={value => openCompetitor(Number(value))}
              >
                <SelectTrigger id="race-report-competitor" className="w-56">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {report.classCompetitors.map(entry => (
                    <SelectItem key={entry.id} value={String(entry.id)}>
                      {entry.lastname} {entry.firstname}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        {loading && !data ? (
          <div role="status" className="flex justify-center gap-2 py-16">
            <Loader2 aria-hidden="true" className="size-6 animate-spin" />
            <span>{t('Pages.Event.RaceReport.Loading')}</span>
          </div>
        ) : error ? (
          <Alert
            severity="error"
            variant="outlined"
            title={t('Pages.Event.RaceReport.ErrorTitle')}
          >
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              {t('Pages.Event.RaceReport.Retry')}
            </Button>
          </Alert>
        ) : !report ? (
          <Alert
            severity="warning"
            variant="outlined"
            title={t('Pages.Event.RaceReport.NotFoundTitle')}
          >
            {t('Pages.Event.RaceReport.NotFound')}
          </Alert>
        ) : (
          <RaceReportView
            report={report}
            isOwnResult={myCompetitorId === report.competitor.id}
          />
        )}
      </div>
    </MainPageLayout>
  );
}
