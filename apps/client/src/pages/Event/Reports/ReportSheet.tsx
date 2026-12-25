import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';

import { BrandLogo } from '@/components/atoms/BrandLogo';
import { formatDateTime, formatDateWithDay, getLocaleKey } from '@/lib/date';
import { cn } from '@/lib/utils';
import type { Event } from '@/types/event';

import type {
  ReportCell,
  ReportColumn,
  ReportDocument,
  ReportGroup,
  ReportRow,
} from './report-document';
import { measureSheet, planSmartBreaks } from './report-layout';
import type { ReportBreak } from './report-search';
import './report-sheet.css';

/** Columns next to the repeated ones that fit A4 landscape. */
export const MAX_WIDE_COLUMNS = 14;

export interface ReportSheetProps {
  document: ReportDocument;
  event: Pick<Event, 'name' | 'date' | 'location' | 'organizer'> | undefined;
  generatedAt: string | number;
  /** Columns the groups flow through (1 is the plain list). */
  columns?: number;
  /** Where the next group starts: right after the previous, in a new column or page. */
  breaks?: ReportBreak;
}

/** The report as paper: what is on the screen is what prints. */
export function ReportSheet({
  document,
  event,
  generatedAt,
  columns = 1,
  breaks = 'none',
}: ReportSheetProps) {
  const { t, i18n } = useTranslation();
  const localeKey = getLocaleKey(i18n.language);
  const article = useRef<HTMLElement>(null);
  const keeps = useWholeGroups(article, document, columns, breaks);
  const meta = event
    ? [
        formatDateWithDay(event.date, localeKey),
        event.location,
        event.organizer
          ? t('Pages.Event.Detail.OrganizedByName', {
              organizer: event.organizer,
            })
          : '',
      ].filter(Boolean)
    : [];
  return (
    <article
      ref={article}
      aria-label={document.title}
      className={cn(
        'report-sheet',
        document.landscape && 'report-sheet--landscape',
        columns > 1 && 'report-sheet--columns',
        document.dense && 'report-sheet--dense',
        `report-sheet--break-${breaks}`
      )}
    >
      {/* The paper orientation follows the shown report. */}
      <style>
        {`@page { size: A4 ${document.landscape ? 'landscape' : 'portrait'}; margin: 12mm; }`}
      </style>
      <header className="report-sheet__header">
        <div className="report-sheet__brand">
          <BrandLogo size="sm" />
          <span>
            {t('Pages.Reports.GeneratedAt', {
              date: formatDateTime(generatedAt, localeKey),
            })}
          </span>
        </div>
        <h2 className="report-sheet__title">{document.title}</h2>
        <p className="report-sheet__meta">
          {[event?.name, ...meta].filter(Boolean).join(' · ')}
        </p>
        {document.notes.map(note => (
          <p key={note} className="report-sheet__note">
            {note}
          </p>
        ))}
        {document.internal && (
          <p className="report-sheet__internal">
            {t('Pages.Reports.Internal')}
          </p>
        )}
      </header>
      {/* A page break needs a flow of its own: browsers differ in honouring
          page breaks inside columns. Without it every group shares one flow
          that runs through the columns. */}
      {(breaks === 'page'
        ? document.groups.map(group => [group])
        : [document.groups]
      ).map(flow => (
        <div
          key={flow[0]?.id ?? 'empty'}
          className="report-sheet__flow"
          style={columns > 1 ? { columnCount: columns } : undefined}
        >
          {flow.map(group => (
            <SheetGroup
              key={group.id}
              group={group}
              whole={keeps.has(group.id)}
            />
          ))}
        </div>
      ))}
    </article>
  );
}

/** Column indexes of each table; wide groups repeat their first columns. */
export function tableColumns(group: ReportGroup): number[][] {
  const all = group.columns.flatMap((column, index) =>
    group.sections && column.inSection ? [] : [index]
  );
  const fixed = group.fixedColumns;
  if (fixed === undefined || all.length - fixed <= MAX_WIDE_COLUMNS) {
    return [all];
  }
  const tables: number[][] = [];
  for (let start = fixed; start < all.length; start += MAX_WIDE_COLUMNS) {
    tables.push([
      ...all.slice(0, fixed),
      ...all.slice(start, start + MAX_WIDE_COLUMNS),
    ]);
  }
  return tables;
}

/**
 * Groups of the automatic break that must not be cut. Measured on the laid
 * out sheet, so it follows the real height of the rows.
 */
function useWholeGroups(
  article: RefObject<HTMLElement | null>,
  document: ReportDocument,
  columns: number,
  breaks: ReportBreak
): ReadonlySet<string> {
  const [keeps, setKeeps] = useState<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    if (breaks !== 'auto') {
      setKeeps(previous => (previous.size === 0 ? previous : new Set()));
      return;
    }
    let current = true;
    const plan = () => {
      const sheet = article.current;
      const size = sheet && measureSheet(sheet, columns, document.landscape);
      if (!current || !size) return;
      const whole = planSmartBreaks(size);
      const next = new Set(
        document.groups.filter((_, index) => whole[index]).map(item => item.id)
      );
      setKeeps(previous =>
        previous.size === next.size && [...next].every(id => previous.has(id))
          ? previous
          : next
      );
    };
    plan();
    // Web fonts change the height of the rows once they are loaded.
    void window.document.fonts?.ready.then(plan);
    return () => {
      current = false;
    };
  }, [article, breaks, columns, document]);
  return keeps;
}

function SheetGroup({ group, whole }: { group: ReportGroup; whole: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const tables = tableColumns(group);
  return (
    <section className="report-sheet__group" data-whole={whole || undefined}>
      {tables.map((indexes, part) => (
        <table
          key={part}
          className="report-sheet__table"
          aria-labelledby={`${id}-${part}`}
        >
          {/* In the table head the title repeats on every printed page. */}
          <thead>
            <tr>
              <td colSpan={indexes.length} className="report-sheet__heading">
                <h3 id={`${id}-${part}`}>
                  {group.title}
                  {tables.length > 1 && ` (${part + 1}/${tables.length})`}
                </h3>
                {part === 0 && <p>{group.facts.join(' · ')}</p>}
              </td>
            </tr>
            <tr>
              {indexes.map(index => {
                const column = group.columns[index]!;
                return (
                  <th
                    key={index}
                    scope="col"
                    data-numeric={column.numeric || undefined}
                  >
                    {column.label}
                  </th>
                );
              })}
            </tr>
          </thead>
          {sectionsOf(group).map(({ title, facts, rows }, section) => (
            <tbody
              key={section}
              className={title === null ? undefined : 'report-sheet__section'}
            >
              {title !== null && (
                <tr>
                  <th scope="rowgroup" colSpan={indexes.length}>
                    <strong>{title}</strong> <span>{facts.join(' · ')}</span>
                  </th>
                </tr>
              )}
              {rows.map(row => (
                <tr key={row.id} data-muted={row.muted || undefined}>
                  {indexes.map(index => (
                    <SheetCell
                      key={index}
                      cell={row.cells[index] ?? ''}
                      column={group.columns[index]!}
                    />
                  ))}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      ))}
      {group.signature && (
        <div className="report-sheet__signature">
          <span>{t('Pages.Reports.Cashdesk.Handed')}</span>
          <span>{t('Pages.Reports.Cashdesk.Accepted')}</span>
        </div>
      )}
    </section>
  );
}

interface SheetSection {
  title: string | null;
  facts: string[];
  rows: ReportRow[];
}

/** The rows by section; one untitled section when the group has none. */
function sectionsOf(group: ReportGroup): SheetSection[] {
  if (!group.sections) return [{ title: null, facts: [], rows: group.rows }];
  let from = 0;
  return group.sections.map(({ title, facts, rows }) => {
    const start = from;
    from += rows;
    return { title, facts, rows: group.rows.slice(start, from) };
  });
}

function SheetCell({
  cell,
  column,
}: {
  cell: ReportCell;
  column: ReportColumn;
}) {
  return (
    <td
      data-numeric={column.numeric || undefined}
      data-strong={column.strong || undefined}
      data-nowrap={column.nowrap || undefined}
    >
      {typeof cell === 'string' ? (
        cell
      ) : (
        <>
          {cell.main}
          <span
            className="report-sheet__sub"
            data-best={cell.best || undefined}
          >
            {cell.sub}
          </span>
        </>
      )}
    </td>
  );
}
