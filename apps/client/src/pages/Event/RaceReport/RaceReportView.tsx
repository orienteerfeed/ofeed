import type { RaceReport } from '@repo/shared';
import { useTranslation } from 'react-i18next';
import { Alert } from '@/components/organisms';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { formatDateTime, getLocaleKey } from '@/lib/date';
import { EMPTY_VALUE, formatLoss, formatTime } from './format';
import { RaceReportAnalysis } from './RaceReportAnalysis';

export function RaceReportView({
  report,
  isOwnResult,
}: {
  report: RaceReport;
  isOwnResult: boolean;
}) {
  const { t, i18n } = useTranslation();
  const { competitor, result, summary, unavailableReason } = report;
  const metrics = [
    { label: 'FinishTime', value: formatTime(result.timeSeconds) },
    {
      label: 'FinalPosition',
      value:
        result.position === null
          ? EMPTY_VALUE
          : `${result.position} / ${result.rankedCount}`,
    },
    {
      label: 'TotalLoss',
      value: formatLoss(summary.totalEstimatedLoss),
      estimate: true,
      reason: unavailableReason ? null : summary.lossReason,
    },
    {
      label: 'AdjustedTime',
      value: formatTime(summary.timeWithoutLosses),
      estimate: true,
      reason: unavailableReason ? null : summary.adjustedTimeReason,
    },
  ] as const;

  return (
    <div className="space-y-4">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {competitor.firstname} {competitor.lastname}
          </h1>
          {isOwnResult && (
            <Badge>{t('Pages.Event.PerformanceReport.YourResult')}</Badge>
          )}
        </div>
        <p className="text-sm text-ink-muted">
          {[competitor.organisation, report.className, report.eventName]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <Badge variant="outline">
          {t(`Favorites.Status.${competitor.status}`, {
            defaultValue: competitor.status,
          })}
        </Badge>
      </header>

      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {metrics.map(metric => (
          <Card key={metric.label}>
            <CardContent className="space-y-1 p-4">
              <dt className="text-xs font-medium text-ink-muted">
                {t(`Pages.Event.PerformanceReport.${metric.label}`)}
                {'estimate' in metric && (
                  <span className="block font-normal">
                    {t('Pages.Event.PerformanceReport.Estimate')}
                  </span>
                )}
              </dt>
              <dd className="text-2xl font-bold tabular-nums text-ink">
                {metric.value}
              </dd>
              {'reason' in metric && metric.reason && (
                <dd className="text-xs text-ink-muted">
                  {t(
                    `Pages.Event.PerformanceReport.MetricReason.${metric.reason}`
                  )}
                </dd>
              )}
            </CardContent>
          </Card>
        ))}
      </dl>

      {unavailableReason ? (
        <Alert
          severity="info"
          variant="outlined"
          title={t('Pages.Event.PerformanceReport.UnavailableTitle')}
        >
          {t(`Pages.Event.PerformanceReport.Reason.${unavailableReason}`)}
          {report.splitsPublishAt &&
            ` (${formatDateTime(new Date(report.splitsPublishAt), getLocaleKey(i18n.language))})`}
        </Alert>
      ) : (
        <RaceReportAnalysis key={competitor.id} report={report} />
      )}

      <details className="rounded-md border border-line bg-surface p-4 text-sm">
        <summary className="cursor-pointer font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {t('Pages.Event.PerformanceReport.Methodology.Title')}
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-ink-muted">
          {(
            [
              'Reference',
              'EstimatedLoss',
              'AdjustedTime',
              'Strongest',
              'Position',
              'Limitations',
            ] as const
          ).map(key => (
            <li key={key}>
              {t(`Pages.Event.PerformanceReport.Methodology.${key}`, {
                count: report.methodology.minReferenceSample,
              })}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
