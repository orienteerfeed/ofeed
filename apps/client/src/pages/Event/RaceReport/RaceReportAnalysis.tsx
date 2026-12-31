import type { RaceReport, RaceReportLeg } from '@repo/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import {
  EMPTY_VALUE,
  controlLabel,
  formatLoss,
  formatTime,
  legLabel,
} from './format';
import { LossChart, ProgressionChart } from './RaceReportCharts';

const selectButtonClass =
  'min-h-6 rounded-sm text-left underline decoration-muted-foreground/60 decoration-dotted underline-offset-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="text-base font-semibold">{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

const rankLabel = (rank: number | null, count: number | null) =>
  rank === null ? EMPTY_VALUE : `${rank} / ${count}`;

export function RaceReportAnalysis({ report }: { report: RaceReport }) {
  const { t } = useTranslation();
  const [selectedLeg, setSelectedLeg] = useState<number | null>(null);
  const { legs, topLossLegs, strongestLegs, insights, summary } = report;
  const legByIndex = new Map(legs.map(leg => [leg.index, leg]));
  const selected =
    selectedLeg === null ? undefined : legByIndex.get(selectedLeg);
  const topLosses = topLossLegs.flatMap(index => legByIndex.get(index) ?? []);
  const strongest = strongestLegs.flatMap(entry => {
    const leg = legByIndex.get(entry.index);
    return leg ? [{ leg, percentFaster: entry.percentFaster }] : [];
  });
  const hasLosses = legs.some(leg => leg.estimatedLoss !== null);
  const hasProgression = legs.filter(leg => leg.position !== null).length >= 2;

  const legButton = (leg: RaceReportLeg) => (
    <button
      type="button"
      aria-pressed={leg.index === selectedLeg}
      onClick={() => setSelectedLeg(leg.index)}
      className={selectButtonClass}
    >
      {legLabel(t, leg)}
    </button>
  );

  return (
    <div className="space-y-4">
      {insights.length > 0 && (
        <Section title={t('Pages.Event.PerformanceReport.Insights')}>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {insights.map(insight => (
              <li key={insight.code}>
                {t(`Pages.Event.PerformanceReport.Insight.${insight.code}`, {
                  percent: insight.percent ?? 0,
                  count: insight.places ?? insight.count ?? 0,
                  control: controlLabel(t, insight.control ?? ''),
                })}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t('Pages.Event.PerformanceReport.LossAnalysis')}>
          {hasLosses ? (
            <>
              <LossChart
                legs={legs}
                topLossLegs={topLossLegs}
                selectedLeg={selectedLeg}
                onSelectLeg={setSelectedLeg}
              />
              {topLosses.length > 0 && (
                <>
                  <h3 className="text-sm font-semibold">
                    {t('Pages.Event.PerformanceReport.LargestLosses')}
                  </h3>
                  <ol className="space-y-1 text-sm">
                    {topLosses.map(leg => (
                      <li
                        key={leg.index}
                        className="flex justify-between gap-3"
                      >
                        {legButton(leg)}
                        <span className="font-semibold tabular-nums">
                          {formatLoss(leg.estimatedLoss)}
                          {leg.lossShare !== null && ` (${leg.lossShare} %)`}
                        </span>
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </>
          ) : (
            <p className="text-sm text-ink-muted">
              {t(
                `Pages.Event.PerformanceReport.MetricReason.${summary.lossReason ?? 'INSUFFICIENT_SAMPLE'}`
              )}
            </p>
          )}
        </Section>

        <Section title={t('Pages.Event.PerformanceReport.StrongestLegs')}>
          {strongest.length > 0 ? (
            <ol className="space-y-1 text-sm">
              {strongest.map(({ leg, percentFaster }) => (
                <li key={leg.index} className="flex justify-between gap-3">
                  {legButton(leg)}
                  <span className="text-right tabular-nums">
                    {formatTime(leg.duration)}
                    {' · '}
                    {t('Pages.Event.PerformanceReport.FasterThanPace', {
                      percent: percentFaster,
                    })}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-sm text-ink-muted">
              {t('Pages.Event.PerformanceReport.NoStrongestLegs')}
            </p>
          )}
        </Section>
      </div>

      <Section title={t('Pages.Event.PerformanceReport.Progression')}>
        {report.progressionReason && (
          <p className="text-sm text-ink-muted">
            {t(
              `Pages.Event.PerformanceReport.MetricReason.${report.progressionReason}`
            )}
          </p>
        )}
        {hasProgression ? (
          <ProgressionChart legs={legs} />
        ) : (
          !report.progressionReason && (
            <p className="text-sm text-ink-muted">
              {t('Pages.Event.PerformanceReport.NoProgression')}
            </p>
          )
        )}
      </Section>

      <Section title={t('Pages.Event.PerformanceReport.LegAnalysis')}>
        {selected && (
          <div
            role="status"
            className="rounded-md border border-line bg-surface p-3 text-sm"
          >
            <p className="font-semibold">
              {selected.index}. {legLabel(t, selected)}
            </p>
            <dl className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-4">
              {(
                [
                  ['LegTime', formatTime(selected.duration)],
                  ['BestTime', formatTime(selected.best)],
                  ['EstimatedLoss', formatLoss(selected.estimatedLoss)],
                  ['ReferenceSample', String(selected.sampleSize)],
                ] as const
              ).map(([key, value]) => (
                <div key={key}>
                  <dt className="text-xs text-ink-muted">
                    {t(`Pages.Event.PerformanceReport.${key}`)}
                  </dt>
                  <dd className="font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        <Table aria-label={t('Pages.Event.PerformanceReport.LegAnalysis')}>
          <TableHeader>
            <TableRow>
              {(
                [
                  'Leg',
                  'Controls',
                  'LegTime',
                  'LegRank',
                  'BestTime',
                  'EstimatedLoss',
                  'CumulativeTime',
                  'Position',
                ] as const
              ).map(key => (
                <TableHead key={key} scope="col" className="whitespace-nowrap">
                  {t(`Pages.Event.PerformanceReport.${key}`)}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {legs.map(leg => {
              const isTopLoss = topLossLegs.includes(leg.index);
              const isStrongest = strongestLegs.some(
                entry => entry.index === leg.index
              );
              return (
                <TableRow
                  key={leg.index}
                  data-state={
                    leg.index === selectedLeg ? 'selected' : undefined
                  }
                  className={cn(isTopLoss && 'bg-signal-soft')}
                >
                  <TableCell className="tabular-nums">{leg.index}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {legButton(leg)}
                    {isTopLoss && (
                      <Badge variant="outline" className="ml-2">
                        {t('Pages.Event.PerformanceReport.LargeLossBadge')}
                      </Badge>
                    )}
                    {isStrongest && (
                      <Badge variant="secondary" className="ml-2">
                        {t('Pages.Event.PerformanceReport.StrongBadge')}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatTime(leg.duration)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {rankLabel(leg.legRank, leg.legRankCount)}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatTime(leg.best)}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatLoss(leg.estimatedLoss)}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatTime(leg.cumulative)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap tabular-nums">
                    {rankLabel(leg.position, leg.positionCount)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Section>
    </div>
  );
}
