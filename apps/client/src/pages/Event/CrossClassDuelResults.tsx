import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CrossClassDuel, CrossClassLeg } from '@repo/shared';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatSecondsToTime } from '@/lib/date';
import { cn } from '@/lib/utils';
import { CrossClassDuelChart } from './CrossClassDuelChart';
import { competitorName, formatDifference } from './cross-class-duel.utils';

type Mode = 'reference' | 'all';
type Baseline = 'reference' | 'fastest';

function Toggle<Value extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: Value;
  options: ReadonlyArray<readonly [Value, string]>;
  onChange: (value: Value) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1">
      <span className="self-center text-xs text-muted-foreground">{label}</span>
      {options.map(([key, text]) => (
        <Button
          key={key}
          size="sm"
          variant={value === key ? 'secondary' : 'ghost'}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}

export function CrossClassDuelResults({ duel }: { duel: CrossClassDuel }) {
  const { t, i18n } = useTranslation();
  const [mode, setMode] = useState<Mode>('reference');
  const [baseline, setBaseline] = useState<Baseline>('reference');
  const percent = useMemo(
    () =>
      new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent',
        maximumFractionDigits: 2,
        signDisplay: 'exceptZero',
      }),
    [i18n.resolvedLanguage]
  );
  const byId = new Map(duel.competitors.map(row => [row.id, row]));
  const nameOf = (id: number) => {
    const competitor = byId.get(id);
    return competitor ? competitorName(competitor) : '';
  };
  const point = (code: string, kind: CrossClassLeg['fromKind']) =>
    kind === 'START'
      ? t('Pages.Event.Splits.Start')
      : kind === 'FINISH'
        ? t('Pages.Event.Splits.Finish')
        : code;
  const legLabel = (leg: CrossClassLeg) =>
    `${point(leg.from, leg.fromKind)} → ${point(leg.to, leg.toKind)}`;
  const legs =
    mode === 'all' ? duel.legs.filter(leg => leg.sharedByAll) : duel.legs;
  const problems = duel.competitors.flatMap(row =>
    row.issue === null ? [] : [{ ...row, issue: row.issue }]
  );

  const difference = (seconds: number | null, ratio: number | null) =>
    seconds === null ? null : (
      <span className="whitespace-nowrap">
        {formatDifference(seconds)}
        {ratio !== null && ` (${percent.format(ratio)})`}
      </span>
    );

  return (
    <div className="min-w-0 space-y-4">
      {(problems.length > 0 || duel.excluded.length > 0) && (
        <ul
          role="status"
          className="space-y-1 rounded-lg border bg-surface p-3 text-sm"
        >
          {problems.map(row => (
            <li key={row.id}>
              <span className="font-medium">{competitorName(row)}</span>
              {': '}
              {t(`Pages.Event.Splits.CrossClass.Issue.${row.issue}`)}
            </li>
          ))}
          {duel.excluded.length > 0 && (
            <li>
              {t('Pages.Event.Splits.CrossClass.Excluded', {
                count: duel.excluded.length,
              })}
            </li>
          )}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <Toggle
          label={t('Pages.Event.Splits.CrossClass.Legs')}
          value={mode}
          onChange={setMode}
          options={[
            [
              'reference',
              t('Pages.Event.Splits.CrossClass.SharedWithReference'),
            ],
            ['all', t('Pages.Event.Splits.CrossClass.SharedByAll')],
          ]}
        />
        <Toggle
          label={t('Pages.Event.Splits.CompareTo')}
          value={baseline}
          onChange={setBaseline}
          options={[
            ['reference', t('Pages.Event.Splits.CrossClass.Reference')],
            ['fastest', t('Pages.Event.Splits.CompareToFastest')],
          ]}
        />
      </div>

      {legs.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {mode === 'all' && duel.legs.length > 0
            ? t('Pages.Event.Splits.CrossClass.NoCommonLegs')
            : t('Pages.Event.Splits.CrossClass.NoSharedLegs')}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border bg-card">
          <Table aria-label={t('Pages.Event.Splits.CrossClass.Title')}>
            <TableHeader className="bg-surface">
              <TableRow>
                <TableHead
                  scope="col"
                  className="sticky left-0 z-10 bg-surface"
                >
                  {t('Pages.Event.Splits.Duel.Leg')}
                </TableHead>
                {duel.competitors.map(competitor => (
                  <TableHead
                    key={competitor.id}
                    scope="col"
                    className="min-w-28 whitespace-normal py-2 text-center text-foreground"
                  >
                    {competitorName(competitor)}
                    <span className="block text-xs font-normal text-muted-foreground">
                      {competitor.className}
                      {competitor.id === duel.referenceCompetitorId &&
                        ` · ${t('Pages.Event.Splits.CrossClass.Reference')}`}
                    </span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {legs.map(leg => (
                <TableRow key={`${leg.number}:${leg.from}:${leg.to}`}>
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-card px-2 text-left text-xs font-medium whitespace-nowrap"
                  >
                    <span className="mr-1.5 text-muted-foreground">
                      {leg.number}
                    </span>
                    {legLabel(leg)}
                  </th>
                  {leg.cells.map(cell => (
                    <TableCell
                      key={cell.competitorId}
                      className="text-center tabular-nums"
                    >
                      {cell.duration === null ? (
                        <span
                          title={
                            cell.reason
                              ? t(
                                  `Pages.Event.Splits.CrossClass.Reason.${cell.reason}`
                                )
                              : undefined
                          }
                        >
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">
                            {t(
                              `Pages.Event.Splits.CrossClass.Reason.${cell.reason ?? 'NO_TIME'}`
                            )}
                          </span>
                        </span>
                      ) : (
                        <>
                          <div className="flex items-baseline justify-center gap-1.5">
                            <span
                              data-state={
                                cell.largestLoss
                                  ? 'largest-loss'
                                  : cell.rank === 1
                                    ? 'fastest'
                                    : undefined
                              }
                              className={cn(
                                'font-medium',
                                cell.rank === 1 && 'font-semibold text-success',
                                cell.largestLoss && 'text-error'
                              )}
                            >
                              {formatSecondsToTime(cell.duration)}
                            </span>
                            {cell.rank !== null && (
                              <span className="text-xs text-muted-foreground">
                                ({cell.rank})
                              </span>
                            )}
                            {cell.rank === 1 && (
                              <span className="sr-only">
                                {t('Pages.Event.Splits.LegendFastestLegTime')}
                              </span>
                            )}
                            {cell.largestLoss && (
                              <span className="sr-only">
                                {t('Pages.Event.Splits.Duel.LargestLoss')}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {baseline === 'reference'
                              ? cell.competitorId !==
                                  duel.referenceCompetitorId &&
                                difference(
                                  cell.diffToReference,
                                  cell.ratioToReference
                                )
                              : cell.diffToFastest !== 0 &&
                                difference(
                                  cell.diffToFastest,
                                  cell.ratioToFastest
                                )}
                          </div>
                        </>
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="flex flex-wrap gap-x-4 gap-y-1 border-t px-3 py-2 text-xs text-muted-foreground">
            <span className="font-semibold text-success">
              {t('Pages.Event.Splits.LegendFastestLegTime')}
            </span>
            <span className="font-medium text-error">
              {t('Pages.Event.Splits.Duel.LargestLoss')}
            </span>
            <span>{t('Pages.Event.Splits.CrossClass.SignNote')}</span>
          </p>
        </div>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">
          {t('Pages.Event.Splits.CrossClass.Summary')}
        </h3>
        <p className="text-xs text-muted-foreground">
          {t('Pages.Event.Splits.CrossClass.Coverage', {
            timed: duel.coverage.referenceTimedLegs,
            total: duel.coverage.referenceLegs,
          })}{' '}
          {duel.coverage.ambiguousLegs > 0 &&
            t('Pages.Event.Splits.CrossClass.Ambiguous', {
              count: duel.coverage.ambiguousLegs,
            })}{' '}
          {t('Pages.Event.Splits.CrossClass.NotOfficial')}
        </p>
        {duel.group ? (
          <div className="overflow-hidden rounded-lg border bg-card">
            <p className="border-b px-3 py-2 text-xs font-medium">
              {t('Pages.Event.Splits.CrossClass.GroupTitle', {
                count: duel.group.legCount,
              })}
            </p>
            <Table aria-label={t('Pages.Event.Splits.CrossClass.GroupLabel')}>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">
                    {t('Pages.Event.Splits.Competitor')}
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    {t('Pages.Event.Splits.CrossClass.Total')}
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    {t('Pages.Event.Splits.CrossClass.Difference')}
                  </TableHead>
                  <TableHead scope="col" className="text-right">
                    {t('Pages.Event.Splits.CrossClass.FastestLegs')}
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {duel.group.totals.map(total => (
                  <TableRow key={total.competitorId}>
                    <th scope="row" className="px-2 text-left font-medium">
                      {nameOf(total.competitorId)}
                    </th>
                    <TableCell className="text-right tabular-nums">
                      {formatSecondsToTime(total.totalSeconds)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {total.competitorId === duel.referenceCompetitorId
                        ? t('Pages.Event.Splits.CrossClass.Reference')
                        : difference(total.diffSeconds, total.diffRatio)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {total.fastestLegs}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Event.Splits.CrossClass.NoCommonLegs')}
          </p>
        )}
        {duel.pairwise.length > 0 && (
          <ul className="grid gap-2 sm:grid-cols-2">
            {duel.pairwise.map(pair => (
              <li
                key={pair.competitorId}
                className="rounded-lg border bg-card p-3 text-sm"
              >
                <p className="font-medium">{nameOf(pair.competitorId)}</p>
                {pair.legCount === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {t('Pages.Event.Splits.CrossClass.NoSharedLegs')}
                  </p>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">
                      {t('Pages.Event.Splits.CrossClass.PairBasis', {
                        count: pair.legCount,
                      })}
                    </p>
                    <p className="tabular-nums">
                      {formatSecondsToTime(pair.competitorSeconds)}
                      {' / '}
                      {formatSecondsToTime(pair.referenceSeconds)}{' '}
                      {difference(pair.diffSeconds, pair.diffRatio)}
                    </p>
                    <p className="text-xs">
                      {t('Pages.Event.Splits.CrossClass.Record', {
                        won: pair.won,
                        lost: pair.lost,
                        tied: pair.tied,
                      })}
                    </p>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <CrossClassDuelChart
        competitors={duel.competitors}
        legs={duel.legs}
        legLabel={legLabel}
      />
    </div>
  );
}
