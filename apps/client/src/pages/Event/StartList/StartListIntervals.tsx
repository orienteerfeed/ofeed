import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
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
  ClashWarning,
  OverviewSummaryBar,
  OverviewToolbar,
  useControlLabel,
  Warning,
} from './OverviewParts';
import {
  hasWarning,
  type IntervalGroup,
  type IntervalRow,
  type OverviewSummary,
} from './start-list.overview';
import { clock } from './start-list.utils';

const O = 'Pages.StartList.Overview';
const VISIBLE_ROWS = 300;
const VISIBLE_NAMES = 12;

export interface StartListIntervalsProps {
  groups: IntervalGroup[];
  summary: OverviewSummary;
  timezone: string;
  onPrint: () => void;
}

/**
 * Starts by corridor and start interval: how many competitors start together,
 * and where that is more than the corridor allows or to the same first control.
 */
export function StartListIntervals({
  groups,
  summary,
  timezone,
  onPrint,
}: StartListIntervalsProps) {
  const { t } = useTranslation();
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const [all, setAll] = useState(false);
  const label = useControlLabel();
  const shownGroups = groups.map(group => ({
    ...group,
    rows: onlyWarnings ? group.rows.filter(hasWarning) : group.rows,
  }));
  const total = shownGroups.reduce((sum, group) => sum + group.rows.length, 0);
  let budget = all ? Number.POSITIVE_INFINITY : VISIBLE_ROWS;

  return (
    <section aria-labelledby="start-list-intervals" className="space-y-4">
      <h2 id="start-list-intervals" className="text-base font-bold text-ink">
        {t(`${O}.Intervals.Title`)}
      </h2>
      <OverviewSummaryBar summary={summary} />
      <OverviewToolbar
        id="intervals-only-warnings"
        onlyWarnings={onlyWarnings}
        onOnlyWarnings={setOnlyWarnings}
        onPrint={onPrint}
      />
      {total === 0 && (
        <p role="status" className="text-sm text-ink-muted">
          {t(`${O}.Intervals.${onlyWarnings ? 'NoMatch' : 'Empty'}`)}
        </p>
      )}
      {shownGroups.map(group => {
        const rows = group.rows.slice(0, Math.max(0, budget));
        budget -= rows.length;
        if (group.rows.length === 0) return null;
        return (
          <div key={group.startId} className="space-y-2">
            {groups.length > 1 && (
              <h3 className="text-sm font-semibold text-ink">
                {t(`${O}.Intervals.Start`, {
                  name: group.startName || t(`${O}.Intervals.Unnamed`),
                })}
              </h3>
            )}
            <ul className="space-y-0.5 text-xs text-ink-muted">
              {group.busiest.map(item => (
                <li key={item.corridorName}>
                  {t(`${O}.Intervals.Busiest`, {
                    corridor: item.corridorName,
                    count: item.count,
                    time: clock(item.timeMs, timezone),
                  })}
                </li>
              ))}
            </ul>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-right">
                      {t(`${O}.Intervals.Time`)}
                    </TableHead>
                    <TableHead>{t(`${O}.Intervals.Corridor`)}</TableHead>
                    <TableHead className="text-right">
                      {t(`${O}.Intervals.Count`)}
                    </TableHead>
                    <TableHead>{t(`${O}.Intervals.Competitors`)}</TableHead>
                    <TableHead>{t(`${O}.Intervals.FirstControl`)}</TableHead>
                    <TableHead>{t(`${O}.Warning.Label`)}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map(row => (
                    <IntervalLine
                      key={row.key}
                      row={row}
                      timezone={timezone}
                      label={label}
                    />
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        );
      })}
      {!all && total > VISIBLE_ROWS && (
        <Button variant="outline" size="sm" onClick={() => setAll(true)}>
          {t('Pages.StartList.Table.ShowAll', { count: total })}
        </Button>
      )}
    </section>
  );
}

function IntervalLine({
  row,
  timezone,
  label,
}: {
  row: IntervalRow;
  timezone: string;
  label: (control: string | null) => string;
}) {
  const { t } = useTranslation();
  const warned = hasWarning(row);
  const controls = [...new Set(row.items.map(item => label(item.control)))];
  return (
    <TableRow
      className={cn(warned && 'border-l-2 border-l-warning bg-warning/10')}
    >
      <TableCell className="text-right font-semibold tabular-nums">
        {clock(row.timeMs, timezone)}
      </TableCell>
      <TableCell>{row.corridorName}</TableCell>
      <TableCell
        className={cn(
          'text-right tabular-nums',
          row.overloaded && 'font-bold text-ink'
        )}
      >
        {row.limit === null ? row.count : `${row.count} / ${row.limit}`}
      </TableCell>
      <TableCell className="max-w-[28rem]">
        {row.items.slice(0, VISIBLE_NAMES).map((item, index) => (
          <span key={index} className="mr-2 inline-block">
            {item.name ?? (
              <span className="text-ink-muted">
                {t(`${O}.Intervals.Vacant`)}
              </span>
            )}{' '}
            <span className="text-xs text-ink-muted">{item.className}</span>
          </span>
        ))}
        {row.items.length > VISIBLE_NAMES && (
          <span className="text-xs text-ink-muted">
            +{row.items.length - VISIBLE_NAMES}
          </span>
        )}
      </TableCell>
      <TableCell className="tabular-nums">{controls.join(', ')}</TableCell>
      <TableCell className="space-y-0.5">
        {row.overloaded && (
          <Warning>
            {t(`${O}.Warning.Overloaded`, {
              count: row.count,
              limit: row.limit,
            })}
          </Warning>
        )}
        {row.clashes.map(clash => (
          <ClashWarning key={clash.control} clash={clash} />
        ))}
      </TableCell>
    </TableRow>
  );
}
