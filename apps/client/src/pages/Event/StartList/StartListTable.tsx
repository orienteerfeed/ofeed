import { GripVertical, Pin } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';

import { RuleMark } from './RuleMark';
import type { StartListRevision } from './start-list.gql';
import { competitorRules, toneOf } from './start-list.rules';
import type { EditTarget } from './StartListEditDialog';
import { clock, nameOf } from './start-list.utils';
import { DRAG_ROW_CLASS, useRowDrag, type DropSlot } from './use-row-drag';

/** Rows rendered before the reader asks for all of them. */
export const VISIBLE_ROWS = 200;

type Row =
  | { kind: 'start'; key: string; at: number; target: EditTarget; text: string }
  | {
      kind: 'unassigned';
      key: string;
      at: number;
      target: EditTarget;
      text: string;
    }
  | {
      kind: 'vacancy';
      key: string;
      at: number;
      classId: number;
      corridorId: string;
      text: string;
    };

export interface StartListTableProps {
  revision: StartListRevision;
  timezone: string;
  selectedClass: number | null;
  onSelectClass: (classId: number | null) => void;
  /** Absent when the revision cannot be edited. */
  onEdit?: ((target: EditTarget) => void) | undefined;
  /** Dropping a start on another one of its class swaps their times. */
  onSwap?: ((from: number, to: number) => void) | undefined;
  /** Dropping a start on a vacant slot of its class moves it there. */
  onMove?: ((from: number, slot: DropSlot) => void) | undefined;
}

export function StartListTable({
  revision,
  timezone,
  selectedClass,
  onSelectClass,
  onEdit,
  onSwap,
  onMove,
}: StartListTableProps) {
  const { t } = useTranslation();
  const dragProps = useRowDrag({ onSwap, onMove });
  const [query, setQuery] = useState('');
  const [all, setAll] = useState(false);
  const classNames = useMemo(
    () =>
      new Map(
        revision.classes.map(item => [
          item.classId,
          item.className ?? `#${item.classId}`,
        ])
      ),
    [revision]
  );
  const corridorNames = useMemo(
    () => new Map(revision.corridors.map(item => [item.id, item.name])),
    [revision]
  );
  const rows = useMemo(() => {
    const text = (...parts: (string | number | null)[]) =>
      parts.filter(Boolean).join(' ').toLocaleLowerCase();
    const list: Row[] = [
      ...revision.unassigned.map((item): Row => ({
        kind: 'unassigned',
        key: `c${item.competitorId}`,
        // First, so nobody without a start is overlooked.
        at: Number.NEGATIVE_INFINITY,
        target: { ...item, start: null },
        text: text(item.lastname, item.firstname, item.organisation),
      })),
      ...revision.starts.map((item): Row => ({
        kind: 'start',
        key: `c${item.competitorId}`,
        at: Date.parse(item.startTime),
        target: { ...item, start: item },
        text: text(
          item.lastname,
          item.firstname,
          item.organisation,
          item.bibNumber
        ),
      })),
      ...revision.vacancies.map((item): Row => ({
        kind: 'vacancy',
        key: `v${item.classId}-${item.startTime}`,
        at: Date.parse(item.startTime),
        classId: item.classId,
        corridorId: item.corridorId,
        text: '',
      })),
    ];
    return list.sort((a, b) =>
      a.at === b.at ? a.key.localeCompare(b.key) : a.at - b.at
    );
  }, [revision]);

  const needle = query.trim().toLocaleLowerCase();
  const matching = rows.filter(row => {
    const classId = row.kind === 'vacancy' ? row.classId : row.target.classId;
    return (
      (selectedClass === null || classId === selectedClass) &&
      (needle === '' || row.text.includes(needle))
    );
  });
  const shown = all ? matching : matching.slice(0, VISIBLE_ROWS);

  // With a class selected, rows that break a rule are coloured by the rule.
  const marks = useMemo(() => competitorRules(revision), [revision]);
  const rulesOf = (competitorId: number) =>
    selectedClass === null ? [] : (marks.get(competitorId) ?? []);
  const legend = useMemo(() => {
    if (selectedClass === null) return [];
    const found = new Map<string, boolean>();
    for (const row of rows) {
      if (row.kind === 'vacancy' || row.target.classId !== selectedClass) {
        continue;
      }
      for (const rule of marks.get(row.target.competitorId) ?? []) {
        found.set(rule.code, (found.get(rule.code) ?? false) || rule.blocking);
      }
    }
    return [...found].map(([code, blocking]) => ({ code, blocking }));
  }, [marks, rows, selectedClass]);
  const showRules = legend.length > 0;

  return (
    <section aria-labelledby="start-list-table" className="space-y-3">
      <h2 id="start-list-table" className="text-base font-bold text-ink">
        {t('Pages.StartList.Table.Title')}
      </h2>
      <div className="flex flex-wrap gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="start-list-class">
            {t('Pages.StartList.Columns.Class')}
          </Label>
          <NativeSelect
            id="start-list-class"
            value={selectedClass ?? ''}
            onChange={event =>
              onSelectClass(Number(event.target.value) || null)
            }
          >
            <option value="">{t('Pages.StartList.Table.AllClasses')}</option>
            {revision.classes.map(item => (
              <option key={item.classId} value={item.classId}>
                {classNames.get(item.classId)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="start-list-search">
            {t('Pages.StartList.Table.Search')}
          </Label>
          <Input
            id="start-list-search"
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
        </div>
      </div>
      {(onSwap || onMove) && (
        <p className="text-sm text-ink-muted">
          {t('Pages.StartList.Table.DragHint')}
        </p>
      )}
      {showRules && (
        <ul
          aria-label={t('Pages.StartList.Table.Legend')}
          className="flex flex-wrap gap-x-4 gap-y-1.5"
        >
          {legend.map(item => (
            <li key={item.code}>
              <RuleMark code={item.code} blocking={item.blocking} label />
            </li>
          ))}
        </ul>
      )}
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-right">
                {t('Pages.StartList.Columns.Start')}
              </TableHead>
              <TableHead className="text-right">
                {t('Pages.StartList.Columns.Bib')}
              </TableHead>
              <TableHead>{t('Pages.StartList.Columns.Name')}</TableHead>
              <TableHead>{t('Pages.StartList.Columns.Club')}</TableHead>
              <TableHead>{t('Pages.StartList.Columns.Class')}</TableHead>
              <TableHead>{t('Pages.StartList.Columns.Corridor')}</TableHead>
              {showRules && (
                <TableHead>{t('Pages.StartList.Columns.Findings')}</TableHead>
              )}
              {onEdit && (
                <TableHead>
                  <span className="sr-only">
                    {t('Pages.StartList.Columns.Actions')}
                  </span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map(row => {
              if (row.kind === 'vacancy') {
                return (
                  <TableRow
                    key={row.key}
                    className={cn('text-ink-muted', DRAG_ROW_CLASS)}
                    {...dragProps({
                      competitorId: null,
                      classId: row.classId,
                      vacantAt: row.at,
                    })}
                  >
                    <TableCell className="text-right tabular-nums">
                      {clock(row.at, timezone)}
                    </TableCell>
                    <TableCell />
                    <TableCell colSpan={2}>
                      {t('Pages.StartList.Table.Vacant')}
                    </TableCell>
                    <TableCell>{classNames.get(row.classId)}</TableCell>
                    <TableCell>{corridorNames.get(row.corridorId)}</TableCell>
                    {showRules && <TableCell />}
                    {onEdit && <TableCell />}
                  </TableRow>
                );
              }
              const { target } = row;
              const name = nameOf(target, t('Pages.StartList.Table.Unknown'));
              const broken = rulesOf(target.competitorId);
              const first = broken[0];
              const swapping = target.start
                ? dragProps({
                    competitorId: target.competitorId,
                    classId: target.classId,
                  })
                : {};
              return (
                <TableRow
                  key={row.key}
                  className={cn(
                    first && toneOf(first.code, first.blocking).row,
                    swapping.draggable && ['cursor-grab', DRAG_ROW_CLASS]
                  )}
                  {...swapping}
                >
                  <TableCell className="text-right font-semibold tabular-nums">
                    {target.start ? (
                      <span className="inline-flex items-center gap-1">
                        {swapping.draggable && (
                          <GripVertical
                            className="size-3.5 text-ink-muted"
                            aria-hidden="true"
                          />
                        )}
                        {target.start.pinned && (
                          <Pin
                            className="size-3.5"
                            aria-label={t('Pages.StartList.Table.Pinned')}
                          />
                        )}
                        {clock(target.start.startTime, timezone)}
                      </span>
                    ) : (
                      <span className="text-error">
                        {t('Pages.StartList.Table.NoStart')}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {target.start?.bibNumber}
                  </TableCell>
                  <TableCell className="font-medium">{name}</TableCell>
                  <TableCell>{target.organisation}</TableCell>
                  <TableCell>{classNames.get(target.classId)}</TableCell>
                  <TableCell>
                    {target.start && corridorNames.get(target.start.corridorId)}
                  </TableCell>
                  {showRules && (
                    <TableCell>
                      <span className="flex flex-wrap gap-1.5">
                        {broken.map(rule => (
                          <RuleMark
                            key={rule.code}
                            code={rule.code}
                            blocking={rule.blocking}
                          />
                        ))}
                      </span>
                    </TableCell>
                  )}
                  {onEdit && (
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => onEdit(target)}
                        aria-label={t('Pages.StartList.Table.EditName', {
                          name,
                        })}
                      >
                        {t('Pages.StartList.Table.Edit')}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {matching.length === 0 && (
        <p role="status" className="text-sm text-ink-muted">
          {t('Pages.StartList.Table.NoMatch')}
        </p>
      )}
      {shown.length < matching.length && (
        <Button variant="outline" size="sm" onClick={() => setAll(true)}>
          {t('Pages.StartList.Table.ShowAll', { count: matching.length })}
        </Button>
      )}
    </section>
  );
}
