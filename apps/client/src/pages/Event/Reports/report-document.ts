import type { TFunction } from 'i18next';
import { formatInTimeZone } from 'date-fns-tz';

import type en from '@/i18n/locales/en/translation.json';
import { formatSecondsToTime, secondsToHms } from '@/lib/date';
import { formatMinor } from '@/lib/office/money';

import { insightCsv } from '../Insights/payment-insight.utils';
import type { CashdeskSessionSummary } from '../Office/useOfficeData';
import type { ReportGrouping, ReportTimeFormat } from './report-search';
import type {
  EventReportData,
  OnCourseReason,
  ReportClass,
  ReportCompetitor,
  ReportVacancy,
} from './reports.gql';

/**
 * One printable report. The preview, the printout and the CSV all come from
 * this model, so they always contain the same rows.
 */
export interface ReportDocument {
  title: string;
  /** Contains data that must not be posted at the event. */
  internal: boolean;
  landscape: boolean;
  /** Small type and tight rows, to use as little paper as possible. */
  dense?: boolean;
  notes: string[];
  groups: ReportGroup[];
}

export interface ReportColumn {
  label: string;
  numeric?: boolean;
  strong?: boolean;
  /** Short codes (registration, card): never broken, narrow columns wrap the rest. */
  nowrap?: boolean;
  /** The line of the section says it, so the sheet leaves the column out. */
  inSection?: boolean;
  /** Second line of the cells; a column of its own in the CSV. */
  subLabel?: string;
}

/** `best` marks the fastest leg. */
export interface SplitCell {
  main: string;
  sub: string;
  best?: boolean;
}
export type ReportCell = string | SplitCell;

export interface ReportRow {
  id: string;
  cells: ReportCell[];
  muted?: boolean;
}

/**
 * Part of a group under its own line, for example one start interval. Only on
 * the sheet; the CSV has the same rows without it.
 */
export interface ReportSection {
  title: string;
  facts: string[];
  /** Number of the following rows of the group that belong to it. */
  rows: number;
}

export interface ReportGroup {
  id: string;
  title: string;
  facts: string[];
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Parts of `rows` in their order; together they cover all rows. */
  sections?: ReportSection[];
  /** Columns repeated when the rest does not fit the page width. */
  fixedColumns?: number;
  signature?: boolean;
}

export interface ReportContext {
  t: TFunction;
  locale: string;
}

const K = 'Pages.Reports';
const fullName = (person: { firstname: string; lastname: string }) =>
  `${person.lastname} ${person.firstname}`.trim();

const byName = (locale: string) => {
  const collator = new Intl.Collator(locale, { numeric: true });
  return (a: ReportCompetitor, b: ReportCompetitor) =>
    collator.compare(fullName(a), fullName(b)) || a.id - b.id;
};

const startValue = (value: ReportCompetitor) =>
  value.startTime ? Date.parse(value.startTime) : Number.POSITIVE_INFINITY;

function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id);
    if (group) group.push(item);
    else groups.set(id, [item]);
  }
  return groups;
}

export function formatClock(value: string | null, timezone: string): string {
  return value ? formatInTimeZone(value, timezone, 'HH:mm:ss') : '';
}

/**
 * Start time as the time of day, or as minutes and seconds after start 00
 * ("12:30", "125:00", "-1:00" before it).
 */
export function formatStartTime(
  value: string | null,
  timezone: string,
  format: ReportTimeFormat,
  zeroTime: string
): string {
  if (!value) return '';
  if (format === 'clock') return formatClock(value, timezone);
  const seconds = Math.round((Date.parse(value) - Date.parse(zeroTime)) / 1000);
  const rest = Math.abs(seconds) % 60;
  return `${seconds < 0 ? '-' : ''}${Math.floor(Math.abs(seconds) / 60)}:${String(rest).padStart(2, '0')}`;
}

const statusLabel = ({ t }: ReportContext, status: string) =>
  t(`Pages.Readout.Receipt.Status.${status}`, { defaultValue: status });

type ReportTexts = (typeof en)['Pages']['Reports'];
type ColumnKey = keyof ReportTexts['Columns'];

const col = (
  { t }: ReportContext,
  key: ColumnKey,
  options: Omit<ReportColumn, 'label'> = {}
): ReportColumn => ({ label: t(`${K}.Columns.${key}`), ...options });

function courseFacts(
  { t, locale }: ReportContext,
  item: ReportClass
): string[] {
  const km = (item.length ?? 0) / 1000;
  return [
    item.length
      ? `${km.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`
      : '',
    item.climb ? `${item.climb} m` : '',
    item.controlsCount
      ? t('Pages.Event.Results.ControlsCount', { count: item.controlsCount })
      : '',
  ].filter(Boolean);
}

const runners = ({ t }: ReportContext, count: number) =>
  t('Pages.Event.Results.RunnersCount', { count });

interface BuildOptions {
  by: ReportGrouping;
  classId?: number | undefined;
}

interface StartListOptions extends BuildOptions {
  /** List the vacant start slots among the starts. */
  vacant?: boolean | undefined;
  time?: ReportTimeFormat | undefined;
}

function selected(report: EventReportData, classId: number | undefined) {
  // An unknown class (a stale link) shows everything instead of nothing.
  const classes = report.classes.some(item => item.id === classId)
    ? report.classes.filter(item => item.id === classId)
    : report.classes;
  const ids = new Set(classes.map(item => item.id));
  return {
    classes,
    competitors: report.competitors.filter(item => ids.has(item.classId)),
    vacancies: (report.vacancies ?? []).filter(item => ids.has(item.classId)),
  };
}

// ─── Start list ─────────────────────────────────────────────────────────────

export function buildStartList(
  report: EventReportData,
  context: ReportContext,
  { by, classId, vacant = false, time = 'clock' }: StartListOptions
): ReportDocument {
  const { t, locale } = context;
  const { classes, competitors, vacancies } = selected(report, classId);
  const classById = new Map(classes.map(item => [item.id, item]));
  const order = byName(locale);
  const teams = competitors.some(item => item.team);
  const nameOf = (item: ReportCompetitor) =>
    item.team
      ? `${fullName(item)} (${item.team} ${item.leg ?? ''})`.replace(' )', ')')
      : fullName(item);
  const startText = (value: string | null) =>
    formatStartTime(value, report.timezone, time, report.zeroTime);
  const cells: Partial<Record<ColumnKey, (item: ReportCompetitor) => string>> =
    {
      Start: item => startText(item.startTime),
      Bib: item => String(item.bibNumber ?? ''),
      Name: nameOf,
      Club: item => item.organisation ?? '',
      Class: item => classById.get(item.classId)?.name ?? '',
      Registration: item => item.registration,
      Card: item => String(item.card ?? ''),
      StartPlace: item => classById.get(item.classId)?.startPlace ?? '',
      Check: () => '☐',
    };
  const bibs = competitors.some(item => item.bibNumber !== null);
  const places = classes.some(item => item.startPlace);
  const keys: ColumnKey[] = [
    ...(by === 'start' ? (['Check'] as const) : []),
    'Start',
    ...(bibs ? (['Bib'] as const) : []),
    'Name',
    ...(by === 'class' ? [] : (['Class'] as const)),
    ...(by === 'club' ? [] : (['Club'] as const)),
    'Registration',
    'Card',
    ...(by === 'club' && places ? (['StartPlace'] as const) : []),
  ];
  const columns = keys.map(key =>
    col(context, key, {
      numeric: ['Start', 'Bib', 'Card'].includes(key),
      strong: ['Start', 'Name'].includes(key),
      nowrap: key === 'Registration',
      ...(key === 'Start' && by === 'start' ? { inSection: true } : {}),
    })
  );
  /** A vacant slot has the time, the class where it is listed, and no person. */
  const vacantRow = (item: ReportVacancy): ReportRow => ({
    id: `v${item.classId}-${item.startTime}`,
    muted: true,
    cells: keys.map(key => {
      if (key === 'Start') return startText(item.startTime);
      if (key === 'Name') return t(`${K}.Layout.VacantRow`);
      if (key === 'Class') return classById.get(item.classId)?.name ?? '';
      if (key === 'StartPlace') {
        return classById.get(item.classId)?.startPlace ?? '';
      }
      return '';
    }),
  });
  const rows = (
    items: ReportCompetitor[],
    free: readonly ReportVacancy[]
  ): ReportRow[] => {
    const entries = [
      ...items.map(item => ({ at: startValue(item), item, free: null })),
      ...free.map(item => ({
        at: Date.parse(item.startTime),
        item: null,
        free: item,
      })),
    ];
    return entries
      .sort((a, b) => {
        if (a.at !== b.at) return a.at - b.at || 0;
        // At one time people come first, then the vacant slot.
        if (a.item && b.item) return order(a.item, b.item);
        return a.item ? -1 : 1;
      })
      .map(entry =>
        entry.item
          ? {
              id: String(entry.item.id),
              cells: keys.map(key => cells[key]?.(entry.item) ?? ''),
            }
          : vacantRow(entry.free)
      );
  };
  const group = (
    id: string,
    title: string,
    items: ReportCompetitor[],
    free: readonly ReportVacancy[],
    facts: string[] = []
  ): ReportGroup => ({
    id,
    title,
    facts: [
      ...facts,
      runners(context, items.length),
      ...(free.length
        ? [t(`${K}.Layout.VacantCount`, { count: free.length })]
        : []),
    ],
    columns,
    rows: rows(items, free),
  });
  /** Start intervals of the starter's list, named by the time after start 00. */
  const intervals = (
    items: readonly ReportCompetitor[],
    free: readonly ReportVacancy[]
  ): ReportSection[] => {
    const people = groupBy(items, startValue);
    const slots = groupBy(free, item => Date.parse(item.startTime));
    const zero = Date.parse(report.zeroTime);
    return [...new Set([...people.keys(), ...slots.keys()])]
      .sort((a, b) => (a === b ? 0 : a - b))
      .map(at => {
        const count = people.get(at)?.length ?? 0;
        const vacantCount = slots.get(at)?.length ?? 0;
        const facts = [
          count ? runners(context, count) : '',
          vacantCount
            ? t(`${K}.Layout.VacantCount`, { count: vacantCount })
            : '',
        ].filter(Boolean);
        const size = count + vacantCount;
        if (!Number.isFinite(at)) {
          return { title: t(`${K}.Interval.NoStart`), facts, rows: size };
        }
        const start = new Date(at).toISOString();
        return {
          title:
            at === zero
              ? t(`${K}.Interval.Zero`)
              : formatStartTime(
                  start,
                  report.timezone,
                  'relative',
                  report.zeroTime
                ).replace('-', '−'),
          facts: [formatClock(start, report.timezone), ...facts],
          rows: size,
        };
      });
  };
  const freeSlots = vacant && by !== 'club' ? vacancies : [];

  let groups: ReportGroup[];
  if (by === 'class') {
    const byClass = groupBy(competitors, item => item.classId);
    const freeByClass = groupBy(freeSlots, item => item.classId);
    groups = classes.flatMap(item => {
      const items = byClass.get(item.id);
      if (!items) return [];
      const facts = courseFacts(context, item);
      if (item.startPlace) facts.push(item.startPlace);
      return [
        group(
          String(item.id),
          item.name,
          items,
          freeByClass.get(item.id) ?? [],
          facts
        ),
      ];
    });
  } else {
    const missing = t(by === 'club' ? `${K}.NoClub` : `${K}.AllStarts`);
    const key = (item: ReportCompetitor) =>
      by === 'club'
        ? (item.organisation ?? '')
        : (classById.get(item.classId)?.startPlace ?? '');
    const freeByPlace = groupBy(
      freeSlots,
      item => classById.get(item.classId)?.startPlace ?? ''
    );
    const collator = new Intl.Collator(locale, { numeric: true });
    groups = [...groupBy(competitors, key)]
      .sort(([a], [b]) =>
        // Without a club or a start: last.
        a === '' || b === '' ? (a === '' ? 1 : -1) : collator.compare(a, b)
      )
      .map(([name, items]) => {
        const free = freeByPlace.get(name) ?? [];
        const list = group(name || '-', name || missing, items, free);
        return by === 'start'
          ? { ...list, sections: intervals(items, free) }
          : list;
      });
  }
  const withoutStart = competitors.filter(item => !item.startTime).length;
  return {
    title: t(`${K}.Kinds.start-list`),
    internal: false,
    landscape: teams && by === 'club',
    dense: by === 'start',
    notes: withoutStart
      ? [t(`${K}.Notes.WithoutStart`, { count: withoutStart })]
      : [],
    groups,
  };
}

// ─── Results and split times ────────────────────────────────────────────────

/** Competitors with a result; those still to come are counted in a note. */
function finished(competitors: readonly ReportCompetitor[]) {
  const done = competitors.filter(
    item => !['Inactive', 'Active', 'Finished'].includes(item.status)
  );
  return { done, pending: competitors.length - done.length };
}

function resultNotes(
  report: EventReportData,
  { t }: ReportContext,
  classes: readonly ReportClass[],
  pending: number
): string[] {
  const teams = classes.filter(item => item.teams).map(item => item.name);
  return [
    t(`${K}.Notes.${report.resultsOfficialAt ? 'Official' : 'Unofficial'}`),
    pending ? t(`${K}.Notes.Pending`, { count: pending }) : '',
    teams.length ? t(`${K}.Notes.Teams`, { classes: teams.join(', ') }) : '',
  ].filter(Boolean);
}

/** The time, or the status when there is no valid result. */
function resultText(context: ReportContext, item: ReportCompetitor): string {
  return item.status === 'OK' && item.timeSeconds !== null
    ? formatSecondsToTime(item.timeSeconds)
    : statusLabel(context, item.status);
}

const behindText = (item: ReportCompetitor) =>
  item.timeBehindSeconds
    ? `+${formatSecondsToTime(item.timeBehindSeconds)}`
    : '';

export function buildResults(
  report: EventReportData,
  context: ReportContext,
  { by, classId }: BuildOptions
): ReportDocument {
  const { t, locale } = context;
  const { classes, competitors } = selected(report, classId);
  const { done, pending } = finished(competitors);
  const classById = new Map(classes.map(item => [item.id, item]));
  const columns = [
    col(context, 'Place', { numeric: true, strong: true }),
    col(context, 'Name', { strong: true }),
    ...(by === 'class'
      ? [col(context, 'Club'), col(context, 'Registration')]
      : [col(context, 'Class'), col(context, 'Registration')]),
    col(context, 'Time', { numeric: true, strong: true }),
    col(context, 'Behind', { numeric: true }),
  ];
  const row = (item: ReportCompetitor): ReportRow => ({
    id: String(item.id),
    cells: [
      item.rank ? `${item.rank}.` : '',
      fullName(item),
      by === 'class'
        ? (item.organisation ?? '')
        : (classById.get(item.classId)?.name ?? ''),
      item.registration,
      resultText(context, item),
      behindText(item),
    ],
    muted: item.status !== 'OK',
  });
  let groups: ReportGroup[];
  if (by === 'club') {
    const collator = new Intl.Collator(locale, { numeric: true });
    groups = [...groupBy(done, item => item.organisation ?? '')]
      .sort(([a], [b]) =>
        a === '' || b === '' ? (a === '' ? 1 : -1) : collator.compare(a, b)
      )
      .map(([name, items]) => ({
        id: name || '-',
        title: name || t(`${K}.NoClub`),
        facts: [runners(context, items.length)],
        columns,
        // Server order: classes by name, then by place.
        rows: items.map(row),
      }));
  } else {
    const byClass = groupBy(done, item => item.classId);
    groups = classes.flatMap(item => {
      const items = byClass.get(item.id);
      if (!items) return [];
      return [
        {
          id: String(item.id),
          title: item.name,
          facts: [
            ...courseFacts(context, item),
            runners(context, items.length),
          ],
          columns,
          rows: items.map(row),
        },
      ];
    });
  }
  return {
    title: t(`${K}.Kinds.results`),
    internal: false,
    landscape: false,
    notes: resultNotes(report, context, classes, pending),
    groups,
  };
}

interface Leg {
  code: string;
  split: number | null;
  leg: number | null;
}

/** Split and leg time per control; a leg after a missing split is unknown. */
export function legsOf(item: ReportCompetitor): Leg[] {
  let previous: number | null = 0;
  return (item.splits ?? []).map(({ controlCode, timeSeconds }) => {
    const leg =
      timeSeconds !== null && previous !== null && timeSeconds >= previous
        ? timeSeconds - previous
        : null;
    previous = timeSeconds;
    return { code: controlCode, split: timeSeconds, leg };
  });
}

export function buildSplits(
  report: EventReportData,
  context: ReportContext,
  { classId }: Pick<BuildOptions, 'classId'>
): ReportDocument {
  const { t } = context;
  const { classes, competitors } = selected(report, classId);
  const { done, pending } = finished(competitors);
  const byClass = groupBy(done, item => item.classId);
  const legLabel = t(`${K}.Columns.Leg`);
  const groups = classes.flatMap((item): ReportGroup[] => {
    const items = (byClass.get(item.id) ?? []).filter(runner =>
      runner.splits?.some(split => split.timeSeconds !== null)
    );
    if (items.length === 0) return [];
    const common = item.controls.length > 0;
    const legs = new Map(items.map(runner => [runner.id, legsOf(runner)]));
    const width = Math.max(...[...legs.values()].map(list => list.length));
    const finishLeg = (runner: ReportCompetitor) => {
      const last = legs.get(runner.id)?.at(-1)?.split ?? null;
      return runner.status === 'OK' &&
        runner.timeSeconds !== null &&
        last !== null &&
        runner.timeSeconds >= last
        ? runner.timeSeconds - last
        : null;
    };
    const fastest = (values: (number | null)[]) =>
      Math.min(
        ...values.filter(value => value !== null && value > 0).map(Number)
      );
    // Legs are comparable only when everybody runs the same course.
    const best = Array.from({ length: width }, (_, index) =>
      common
        ? fastest(items.map(runner => legs.get(runner.id)![index]?.leg ?? null))
        : Number.NaN
    );
    const bestFinish = common ? fastest(items.map(finishLeg)) : Number.NaN;
    return [
      {
        id: String(item.id),
        title: item.name,
        facts: [...courseFacts(context, item), runners(context, items.length)],
        fixedColumns: 2,
        columns: [
          col(context, 'Place', { numeric: true, strong: true }),
          {
            ...col(context, 'Name', { strong: true }),
            subLabel: t(`${K}.Columns.Club`),
          },
          ...Array.from({ length: width }, (_, index) => ({
            label: common
              ? `${index + 1} (${item.controls[index]})`
              : String(index + 1),
            numeric: true,
            subLabel: legLabel,
          })),
          { ...col(context, 'Finish', { numeric: true }), subLabel: legLabel },
        ],
        rows: items.map(runner => {
          const own = legs.get(runner.id)!;
          const last = finishLeg(runner);
          return {
            id: String(runner.id),
            muted: runner.status !== 'OK',
            cells: [
              runner.rank ? `${runner.rank}.` : '',
              { main: fullName(runner), sub: runner.organisation ?? '' },
              ...Array.from({ length: width }, (_, index): SplitCell => {
                const leg = own[index];
                if (!leg) return { main: '', sub: '' };
                const time =
                  leg.split === null ? '–' : formatSecondsToTime(leg.split);
                return {
                  main: common ? time : `${leg.code}: ${time}`,
                  sub: leg.leg === null ? '' : formatSecondsToTime(leg.leg),
                  best: leg.leg !== null && leg.leg === best[index],
                };
              }),
              {
                main: resultText(context, runner),
                sub: last === null ? '' : formatSecondsToTime(last),
                best: last !== null && last === bestFinish,
              },
            ],
          };
        }),
      },
    ];
  });
  return {
    title: t(`${K}.Kinds.splits`),
    internal: false,
    landscape: true,
    notes: resultNotes(report, context, classes, pending),
    groups,
  };
}

// ─── Possibly on course ─────────────────────────────────────────────────────

const REASONS: readonly OnCourseReason[] = [
  'STARTED',
  'EXPECTED',
  'UNKNOWN_START',
];

export function buildOnCourse(
  report: EventReportData,
  context: ReportContext,
  { classId }: Pick<BuildOptions, 'classId'>
): ReportDocument {
  const { t } = context;
  const { classes, competitors } = selected(report, classId);
  const classById = new Map(classes.map(item => [item.id, item.name]));
  const now = Date.parse(report.generatedAt);
  const columns = [
    col(context, 'Check'),
    col(context, 'Start', { numeric: true }),
    col(context, 'SinceStart', { numeric: true, strong: true }),
    col(context, 'Name', { strong: true }),
    col(context, 'Class'),
    col(context, 'Club'),
    col(context, 'Card', { numeric: true }),
    col(context, 'LastControl', { numeric: true }),
  ];
  const groups = REASONS.flatMap((reason): ReportGroup[] => {
    const items = competitors.filter(item => item.onCourse === reason);
    if (items.length === 0) return [];
    return [
      {
        id: reason,
        title: t(`${K}.OnCourse.${reason}`),
        facts: [runners(context, items.length)],
        columns,
        rows: items.map(item => {
          const since = (now - startValue(item)) / 1000;
          return {
            id: String(item.id),
            cells: [
              '☐',
              formatClock(item.startTime, report.timezone),
              since >= 0 ? secondsToHms(Math.floor(since), 'hms') : '',
              fullName(item),
              classById.get(item.classId) ?? '',
              item.organisation ?? '',
              String(item.card ?? ''),
              item.lastControl ?? '',
            ],
          };
        }),
      },
    ];
  });
  return {
    title: t(`${K}.Kinds.on-course`),
    internal: true,
    landscape: false,
    notes: [t(`${K}.Notes.OnCourse`)],
    groups,
  };
}

// ─── Money ──────────────────────────────────────────────────────────────────

export function buildPayments(
  report: EventReportData,
  context: ReportContext
): ReportDocument {
  const { t, locale } = context;
  const byCurrency = groupBy(report.payments, item => item.currency);
  return {
    title: t(`${K}.Kinds.payments`),
    internal: true,
    landscape: false,
    notes: [],
    groups: [...byCurrency].map(([currency, items]) => {
      const money = (minor: number) => formatMinor(minor, currency, locale);
      const total = items.reduce((sum, item) => sum + item.outstandingMinor, 0);
      return {
        id: currency,
        title: t(`${K}.Payments.Title`, { currency }),
        facts: [
          t(`${K}.Payments.Orders`, { count: items.length }),
          t(`${K}.Payments.Total`, { amount: money(total) }),
        ],
        columns: [
          col(context, 'Reference'),
          col(context, 'Contact', { strong: true }),
          col(context, 'Competitors'),
          col(context, 'Total', { numeric: true }),
          col(context, 'Received', { numeric: true }),
          col(context, 'Outstanding', { numeric: true, strong: true }),
        ],
        rows: items.map(item => ({
          id: item.entryId,
          cells: [
            item.paymentReference,
            `${item.contactLastname} ${item.contactFirstname}`,
            item.competitors.join(', '),
            money(item.totalMinor),
            money(item.receivedMinor),
            money(item.outstandingMinor),
          ],
        })),
      };
    }),
  };
}

export function buildCashdesk(
  sessions: readonly CashdeskSessionSummary[],
  timezone: string,
  context: ReportContext
): ReportDocument {
  const { t, locale } = context;
  const at = (value: string) =>
    formatInTimeZone(value, timezone, 'd. M. yyyy HH:mm');
  return {
    title: t(`${K}.Kinds.cashdesk`),
    internal: true,
    landscape: false,
    notes: sessions.some(item => !item.closedAt)
      ? [t(`${K}.Notes.OpenSession`)]
      : [],
    groups: sessions.map(item => {
      const money = (minor: number | null) =>
        minor === null ? '–' : formatMinor(minor, item.currency, locale);
      const expected = item.expectedMinor ?? item.openingMinor + item.cashMinor;
      const rows: [keyof ReportTexts['Cashdesk'], string][] = [
        ['Opened', at(item.openedAt)],
        ['Closed', item.closedAt ? at(item.closedAt) : t(`${K}.Cashdesk.Open`)],
        ['Opening', money(item.openingMinor)],
        ['Cash', money(item.cashMinor)],
        ['Other', money(item.otherMinor)],
        ['Receipts', String(item.receiptCount)],
        ['Expected', money(expected)],
        ['Counted', money(item.closingMinor)],
        ['Difference', money(item.differenceMinor)],
      ];
      return {
        id: item.clientId,
        title: t(`${K}.Cashdesk.Session`, { date: at(item.openedAt) }),
        facts: [item.currency],
        columns: [
          col(context, 'Item'),
          col(context, 'Value', { numeric: true, strong: true }),
        ],
        rows: rows.map(([key, value]) => ({
          id: key,
          cells: [t(`${K}.Cashdesk.${key}`), value],
        })),
        signature: true,
      };
    }),
  };
}

// ─── CSV ────────────────────────────────────────────────────────────────────

/** "+1:40" is a time here, not a formula; the sign would only be escaped. */
const csvText = (value: string) => value.replace(/^\+(?=\d)/, '');

/** One table: the group title is the first column of every row. */
export function reportCsv(
  document: ReportDocument,
  groupLabel: string
): string {
  const rows: string[][] = [];
  let header = '';
  for (const group of document.groups) {
    const labels = group.columns.flatMap(column =>
      column.subLabel
        ? [column.label, `${column.label} – ${column.subLabel}`]
        : [column.label]
    );
    const next = [groupLabel, ...labels];
    // Split times have other controls in every class: repeat the header.
    if (next.join('\n') !== header) {
      if (header) rows.push([]);
      rows.push(next);
      header = next.join('\n');
    }
    for (const row of group.rows) {
      rows.push([
        group.title,
        ...row.cells.flatMap(cell =>
          typeof cell === 'string'
            ? [cell === '☐' ? '' : csvText(cell)]
            : [csvText(cell.main), csvText(cell.sub)]
        ),
      ]);
    }
  }
  return insightCsv(rows);
}
