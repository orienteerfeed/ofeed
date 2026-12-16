import type { TFunction } from 'i18next';

import type { ReportDocument } from '../Reports/report-document';
import type { ClassRow, IntervalRow, Overview } from './start-list.overview';
import { clock, formatInterval } from './start-list.utils';

/**
 * The two overviews as printable reports. The printed sheet carries the same
 * rows and warnings as the page, as text, so it reads in black and white.
 */

const O = 'Pages.StartList.Overview';

export interface OverviewPrintContext {
  t: TFunction;
  timezone: string;
  revision: number;
  published: boolean;
}

const control = (t: TFunction, value: string | null) =>
  value === null
    ? '–'
    : value.startsWith('course:')
      ? t(`${O}.ControlCourse`)
      : value;

function notes({ t, revision, published }: OverviewPrintContext): string[] {
  return [
    t(`${O}.Sheet.Revision`, { revision }),
    ...(published ? [] : [t(`${O}.Sheet.Draft`)]),
  ];
}

function intervalWarnings(t: TFunction, row: IntervalRow): string {
  return [
    row.overloaded
      ? t(`${O}.Warning.Overloaded`, { count: row.count, limit: row.limit })
      : '',
    ...row.clashes.map(clash =>
      t(`${O}.Warning.SameControl`, {
        control: control(t, clash.control),
        classes: clash.classNames.join(', '),
      })
    ),
  ]
    .filter(Boolean)
    .join('; ');
}

export function intervalsDocument(
  overview: Overview,
  context: OverviewPrintContext
): ReportDocument {
  const { t, timezone } = context;
  return {
    title: t(`${O}.Sheet.Intervals`),
    internal: false,
    landscape: true,
    notes: notes(context),
    groups: overview.intervals
      .filter(group => group.rows.length > 0)
      .map(group => ({
        id: `start-${group.startId || 'main'}`,
        title:
          overview.intervals.length > 1
            ? t(`${O}.Intervals.Start`, {
                name: group.startName || t(`${O}.Intervals.Unnamed`),
              })
            : t(`${O}.Sheet.Intervals`),
        facts: group.busiest.map(item =>
          t(`${O}.Intervals.Busiest`, {
            corridor: item.corridorName,
            count: item.count,
            time: clock(item.timeMs, timezone),
          })
        ),
        columns: [
          { label: t(`${O}.Intervals.Time`), numeric: true, strong: true },
          { label: t(`${O}.Intervals.Corridor`) },
          { label: t(`${O}.Intervals.Count`), numeric: true },
          { label: t(`${O}.Intervals.Competitors`) },
          { label: t(`${O}.Intervals.FirstControl`) },
          { label: t(`${O}.Warning.Label`) },
        ],
        rows: group.rows.map(row => ({
          id: row.key,
          cells: [
            clock(row.timeMs, timezone),
            row.corridorName,
            row.limit === null
              ? String(row.count)
              : `${row.count} / ${row.limit}`,
            row.items
              .map(
                item =>
                  `${item.name ?? t(`${O}.Intervals.Vacant`)} (${item.className})`
              )
              .join(', '),
            [...new Set(row.items.map(item => control(t, item.control)))].join(
              ', '
            ),
            intervalWarnings(t, row),
          ],
        })),
      })),
  };
}

function classWarnings(t: TFunction, row: ClassRow): string {
  return [
    row.club ? t(`${O}.Warning.Club`) : '',
    row.overload ? t(`${O}.Warning.Overloaded`, row.overload) : '',
    row.clash
      ? t(`${O}.Warning.SameControl`, {
          control: control(t, row.clash.control),
          classes: row.clash.classNames.join(', '),
        })
      : '',
  ]
    .filter(Boolean)
    .join('; ');
}

export function classesDocument(
  overview: Overview,
  context: OverviewPrintContext
): ReportDocument {
  const { t, timezone } = context;
  return {
    title: t(`${O}.Sheet.Classes`),
    internal: false,
    landscape: false,
    notes: notes(context),
    groups: overview.classes.map(block => ({
      id: `class-${block.classId}`,
      title: block.className,
      facts: [
        t(`${O}.Classes.Starts`, { count: block.starts }),
        t(`${O}.Classes.Interval`, {
          value: formatInterval(block.intervalSeconds),
        }),
        `${t(`${O}.Classes.Control`)} ${control(t, block.firstControl)}`,
      ],
      columns: [
        { label: t(`${O}.Classes.Time`), numeric: true, strong: true },
        { label: t(`${O}.Classes.Name`) },
        { label: t(`${O}.Classes.Club`) },
        { label: t(`${O}.Classes.Corridor`) },
        { label: t(`${O}.Warning.Label`) },
      ],
      rows: block.rows.map(row =>
        row.kind === 'gap'
          ? {
              id: row.key,
              cells: [
                '',
                t(`${O}.Classes.GapRow`, { count: row.missing }),
                '',
                '',
                t(`${O}.Warning.Gap`, { count: row.missing }),
              ],
            }
          : {
              id: row.key,
              muted: row.kind === 'vacancy',
              cells: [
                clock(row.timeMs, timezone),
                row.item?.name ?? t(`${O}.Classes.Vacant`),
                row.item?.club ?? '',
                row.corridorName,
                classWarnings(t, row),
              ],
            }
      ),
    })),
  };
}
