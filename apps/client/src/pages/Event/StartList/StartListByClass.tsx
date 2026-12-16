import { GripVertical } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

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
  classRowHasWarning,
  type ClassBlock,
  type ClassRow,
  type OverviewSummary,
} from './start-list.overview';
import { clock, formatInterval } from './start-list.utils';
import { DRAG_ROW_CLASS, useRowDrag, type DropSlot } from './use-row-drag';

const O = 'Pages.StartList.Overview';

export interface StartListByClassProps {
  blocks: ClassBlock[];
  summary: OverviewSummary;
  timezone: string;
  onPrint: () => void;
  /** Dropping a start on another one of its class swaps their times. */
  onSwap?: ((from: number, to: number) => void) | undefined;
  /** Dropping a start on a vacant slot of its class moves it there. */
  onMove?: ((from: number, slot: DropSlot) => void) | undefined;
}

/**
 * Starts of every class in order, with gaps in the start grid, clubmates in
 * consecutive intervals and the other warnings marked on the rows.
 */
export function StartListByClass({
  blocks,
  summary,
  timezone,
  onPrint,
  onSwap,
  onMove,
}: StartListByClassProps) {
  const { t } = useTranslation();
  const dragProps = useRowDrag({ onSwap, onMove });
  const swapping = (row: ClassRow, classId: number) =>
    dragProps({
      competitorId: row.item?.competitorId ?? null,
      classId,
      ...(row.kind === 'vacancy' ? { vacantAt: row.timeMs } : {}),
    });
  const [onlyWarnings, setOnlyWarnings] = useState(false);
  const label = useControlLabel();
  const shown = onlyWarnings
    ? blocks.filter(item => item.warnings > 0)
    : blocks;
  return (
    <section aria-labelledby="start-list-by-class" className="space-y-4">
      <h2 id="start-list-by-class" className="text-base font-bold text-ink">
        {t(`${O}.Classes.Title`)}
      </h2>
      <OverviewSummaryBar summary={summary} />
      <OverviewToolbar
        id="classes-only-warnings"
        onlyWarnings={onlyWarnings}
        onOnlyWarnings={setOnlyWarnings}
        onPrint={onPrint}
      />
      {(onSwap || onMove) && (
        <p className="text-sm text-ink-muted">{t(`${O}.Classes.DragHint`)}</p>
      )}
      {shown.length === 0 && (
        <p role="status" className="text-sm text-ink-muted">
          {t(`${O}.Classes.${onlyWarnings ? 'NoMatch' : 'Empty'}`)}
        </p>
      )}
      {shown.map(block => (
        <div key={block.classId} className="space-y-1">
          <h3 className="flex flex-wrap items-baseline gap-x-3 text-sm font-semibold text-ink">
            {block.className}
            <span className="text-xs font-normal text-ink-muted">
              {[
                t(`${O}.Classes.Starts`, { count: block.starts }),
                t(`${O}.Classes.Interval`, {
                  value: formatInterval(block.intervalSeconds),
                }),
                `${t(`${O}.Classes.Control`)} ${label(block.firstControl)}`,
              ].join(' · ')}
            </span>
          </h3>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-right">
                    {t(`${O}.Classes.Time`)}
                  </TableHead>
                  <TableHead>{t(`${O}.Classes.Name`)}</TableHead>
                  <TableHead>{t(`${O}.Classes.Club`)}</TableHead>
                  <TableHead>{t(`${O}.Classes.Corridor`)}</TableHead>
                  <TableHead>{t(`${O}.Warning.Label`)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {block.rows.map(row =>
                  row.kind === 'gap' ? (
                    <TableRow
                      key={row.key}
                      className="border-l-2 border-l-warning bg-warning/10"
                    >
                      <TableCell colSpan={5}>
                        <Warning>
                          {t(`${O}.Classes.GapRow`, { count: row.missing })}
                        </Warning>
                      </TableCell>
                    </TableRow>
                  ) : (
                    <TableRow
                      key={row.key}
                      className={cn(
                        row.kind === 'vacancy' && 'text-ink-muted',
                        classRowHasWarning(row) &&
                          'border-l-2 border-l-warning bg-warning/10',
                        DRAG_ROW_CLASS,
                        swapping(row, block.classId).draggable && 'cursor-grab'
                      )}
                      {...swapping(row, block.classId)}
                    >
                      <TableCell className="text-right font-semibold tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          {swapping(row, block.classId).draggable && (
                            <GripVertical
                              className="size-3.5 text-ink-muted"
                              aria-hidden="true"
                            />
                          )}
                          {clock(row.timeMs, timezone)}
                        </span>
                      </TableCell>
                      <TableCell className="font-medium">
                        {row.item?.name ?? t(`${O}.Classes.Vacant`)}
                      </TableCell>
                      <TableCell>{row.item?.club}</TableCell>
                      <TableCell>{row.corridorName}</TableCell>
                      <TableCell className="space-y-0.5">
                        {row.club && (
                          <Warning>{t(`${O}.Warning.Club`)}</Warning>
                        )}
                        {row.overload && (
                          <Warning>
                            {t(`${O}.Warning.Overloaded`, row.overload)}
                          </Warning>
                        )}
                        {row.clash && <ClashWarning clash={row.clash} />}
                      </TableCell>
                    </TableRow>
                  )
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      ))}
    </section>
  );
}
