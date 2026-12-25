import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import {
  buildCashdesk,
  buildOnCourse,
  buildPayments,
  buildResults,
  buildSplits,
  buildStartList,
  formatStartTime,
  legsOf,
  reportCsv,
  type ReportDocument,
} from '@/pages/Event/Reports/report-document';
import type {
  EventReportData,
  ReportClass,
  ReportCompetitor,
} from '@/pages/Event/Reports/reports.gql';
import { tableColumns } from '@/pages/Event/Reports/ReportSheet';
import { translate } from '../../../utils/translate';

const context = { t: translate as unknown as TFunction, locale: 'en' };

const raceClass = (over: Partial<ReportClass> = {}): ReportClass => ({
  id: 1,
  name: 'D21',
  length: 5200,
  climb: 180,
  controlsCount: 2,
  resultListMode: 'Default',
  startPlace: null,
  teams: false,
  controls: ['31', '32'],
  ...over,
});
const runner = (over: Partial<ReportCompetitor> = {}): ReportCompetitor => ({
  id: 1,
  classId: 1,
  firstname: 'Ada',
  lastname: 'Alpha',
  organisation: 'Club A',
  registration: 'AAA0001',
  card: 100,
  bibNumber: null,
  startTime: '2026-06-01T08:00:00.000Z',
  team: null,
  leg: null,
  status: 'OK',
  timeSeconds: 600,
  rank: 1,
  timeBehindSeconds: 0,
  onCourse: null,
  lastControl: null,
  ...over,
});
const report = (over: Partial<EventReportData> = {}): EventReportData => ({
  type: 'START_LIST',
  generatedAt: '2026-06-01T10:00:00.000Z',
  timezone: 'Europe/Prague',
  zeroTime: '2026-06-01T07:00:00.000Z',
  resultsOfficialAt: null,
  classes: [raceClass()],
  competitors: [runner()],
  vacancies: [],
  payments: [],
  ...over,
});
const mains = (document: ReportDocument, group = 0) =>
  document.groups[group]!.rows.map(row =>
    row.cells.map(cell => (typeof cell === 'string' ? cell : cell.main))
  );

describe('start list report', () => {
  it('lists classes by start time in the event time zone', () => {
    const document = buildStartList(
      report({
        competitors: [
          runner({ id: 1, startTime: null, lastname: 'None' }),
          runner({ id: 2, startTime: '2026-06-01T08:02:00.000Z' }),
          runner({ id: 3, lastname: 'Beta' }),
        ],
      }),
      context,
      { by: 'class' }
    );
    expect(mains(document).map(([start, name]) => [start, name])).toEqual([
      ['10:00:00', 'Beta Ada'],
      ['10:02:00', 'Alpha Ada'],
      ['', 'None Ada'],
    ]);
    expect(document.notes).toEqual(['Without a start time: 1']);
  });

  it('puts competitors without a club last when grouped by club', () => {
    const document = buildStartList(
      report({
        competitors: [
          runner({ id: 1, organisation: null }),
          runner({ id: 2, organisation: 'Zeta' }),
          runner({ id: 3, organisation: 'Club A' }),
        ],
      }),
      context,
      { by: 'club' }
    );
    expect(document.groups.map(group => group.title)).toEqual([
      'Club A',
      'Zeta',
      'No club',
    ]);
  });

  it('gives each start place its own list for the starter', () => {
    const document = buildStartList(
      report({
        classes: [
          raceClass({ id: 1, startPlace: 'Start 2' }),
          raceClass({ id: 2, name: 'H21', startPlace: 'Start 1' }),
        ],
        competitors: [runner({ id: 1 }), runner({ id: 2, classId: 2 })],
      }),
      context,
      { by: 'start' }
    );
    expect(document.groups.map(group => group.title)).toEqual([
      'Start 1',
      'Start 2',
    ]);
    expect(document.groups[0]!.rows[0]!.cells[0]).toBe('☐');
  });

  it('divides the list of the starter by the time after start 00', () => {
    const at = (clock: string) => `2026-06-01T${clock}.000Z`;
    const document = buildStartList(
      report({
        competitors: [
          runner({ id: 1, startTime: at('07:02:00') }),
          runner({ id: 2, startTime: at('07:00:00') }),
          runner({ id: 3, startTime: at('07:02:00') }),
          runner({ id: 4, startTime: at('06:59:00') }),
          runner({ id: 5, startTime: null }),
        ],
        vacancies: [
          { classId: 1, startTime: at('07:02:00') },
          { classId: 1, startTime: at('07:04:00') },
        ],
      }),
      context,
      { by: 'start', vacant: true }
    );
    const [group] = document.groups;
    expect(group!.sections).toEqual([
      {
        title: '−1:00',
        facts: ['08:59:00', '1 competitors'],
        rows: 1,
      },
      { title: 'Start 00', facts: ['09:00:00', '1 competitors'], rows: 1 },
      {
        title: '2:00',
        facts: ['09:02:00', '2 competitors', 'Vacant slots: 1'],
        rows: 3,
      },
      {
        title: '4:00',
        facts: ['09:04:00', 'Vacant slots: 1'],
        rows: 1,
      },
      { title: 'No start time', facts: ['1 competitors'], rows: 1 },
    ]);
    expect(group!.rows).toHaveLength(7);
    expect(document.dense).toBe(true);
    // The interval line says the time; the CSV keeps it in every row.
    expect(tableColumns(group!)[0]).not.toContain(
      group!.columns.findIndex(column => column.label === 'Start')
    );
    expect(reportCsv(document, 'Start')).toContain('09:04:00');
    expect(reportCsv(document, 'Start')).not.toContain('Start 00');
    expect(
      buildStartList(report(), context, { by: 'class' }).groups[0]!.sections
    ).toBeUndefined();
  });

  it('filters one class and ignores an unknown one', () => {
    const data = report({
      classes: [raceClass(), raceClass({ id: 2, name: 'H21' })],
      competitors: [runner(), runner({ id: 2, classId: 2 })],
    });
    const titles = (classId: number) =>
      buildStartList(data, context, { by: 'class', classId }).groups.map(
        group => group.title
      );
    expect(titles(2)).toEqual(['H21']);
    expect(titles(99)).toEqual(['D21', 'H21']);
  });
});

describe('start time format', () => {
  const zero = '2026-06-01T07:00:00.000Z';
  it('shows the time of day or the time after start 00', () => {
    const at = (value: string | null, format: 'clock' | 'relative') =>
      formatStartTime(value, 'Europe/Prague', format, zero);
    expect(at('2026-06-01T08:02:30.000Z', 'clock')).toBe('10:02:30');
    expect(at('2026-06-01T08:02:30.000Z', 'relative')).toBe('62:30');
    expect(at('2026-06-01T07:00:00.000Z', 'relative')).toBe('0:00');
    // Minutes are not wrapped at 60 so that a late start stays readable.
    expect(at('2026-06-01T09:05:00.000Z', 'relative')).toBe('125:00');
    expect(at('2026-06-01T06:59:00.000Z', 'relative')).toBe('-1:00');
    expect(at(null, 'relative')).toBe('');
  });

  it('applies the format to the start list rows', () => {
    const document = buildStartList(report(), context, {
      by: 'class',
      time: 'relative',
    });
    expect(mains(document)[0]![0]).toBe('60:00');
  });
});

describe('vacant start slots', () => {
  const withSlots = report({
    classes: [raceClass(), raceClass({ id: 2, name: 'H21' })],
    competitors: [
      runner({ id: 1, startTime: '2026-06-01T08:00:00.000Z' }),
      runner({ id: 2, startTime: '2026-06-01T08:04:00.000Z' }),
    ],
    vacancies: [
      { classId: 1, startTime: '2026-06-01T08:02:00.000Z' },
      { classId: 1, startTime: '2026-06-01T08:04:00.000Z' },
      { classId: 2, startTime: '2026-06-01T08:06:00.000Z' },
    ],
  });

  it('leaves them out unless asked', () => {
    const document = buildStartList(withSlots, context, { by: 'class' });
    expect(mains(document)).toHaveLength(2);
  });

  it('puts them between the starts, muted, after a runner of the same time', () => {
    const document = buildStartList(withSlots, context, {
      by: 'class',
      vacant: true,
    });
    expect(document.groups).toHaveLength(1);
    expect(mains(document).map(([start, name]) => [start, name])).toEqual([
      ['10:00:00', 'Alpha Ada'],
      ['10:02:00', 'vacant slot'],
      ['10:04:00', 'Alpha Ada'],
      ['10:04:00', 'vacant slot'],
    ]);
    expect(document.groups[0]!.rows.map(row => row.muted)).toEqual([
      undefined,
      true,
      undefined,
      true,
    ]);
    expect(document.groups[0]!.facts).toContain('Vacant slots: 2');
  });

  it('does not list them under clubs', () => {
    const document = buildStartList(withSlots, context, {
      by: 'club',
      vacant: true,
    });
    expect(mains(document)).toHaveLength(2);
  });

  it('keeps the class filter', () => {
    const document = buildStartList(withSlots, context, {
      by: 'class',
      classId: 2,
      vacant: true,
    });
    expect(document.groups).toHaveLength(0);
  });
});

describe('results report', () => {
  it('says that results are unofficial and who is missing', () => {
    const document = buildResults(
      report({
        type: 'RESULTS',
        classes: [
          raceClass(),
          raceClass({ id: 2, name: 'Relay', teams: true }),
        ],
        competitors: [
          runner(),
          runner({
            id: 2,
            status: 'MissingPunch',
            rank: null,
            timeSeconds: null,
            timeBehindSeconds: null,
          }),
          runner({ id: 3, status: 'Inactive', rank: null, timeSeconds: null }),
        ],
      }),
      context,
      { by: 'class' }
    );
    expect(document.internal).toBe(false);
    expect(document.notes).toEqual([
      'Unofficial results',
      'No result yet: 1',
      'Classes with teams are not included: Relay',
    ]);
    expect(document.groups[0]!.rows).toHaveLength(2);
    expect(mains(document)[0]).toContain('10:00');
    expect(mains(document)[1]!.join()).not.toContain('10:00');
  });
});

describe('split times report', () => {
  it('computes no leg around a missing punch', () => {
    const legs = legsOf(
      runner({
        splits: [
          { controlCode: '31', timeSeconds: 100 },
          { controlCode: '32', timeSeconds: null },
          { controlCode: '33', timeSeconds: 300 },
          { controlCode: '34', timeSeconds: 350 },
        ],
      })
    );
    expect(legs.map(item => item.leg)).toEqual([100, null, null, 50]);
  });

  const splits = (first: number, second: number) => [
    { controlCode: '31', timeSeconds: first },
    { controlCode: '32', timeSeconds: second },
  ];

  it('marks the fastest leg of a shared course', () => {
    const data = report({
      type: 'SPLITS',
      competitors: [
        runner({ id: 1, splits: splits(100, 300) }),
        runner({ id: 2, rank: 2, timeSeconds: 650, splits: splits(90, 310) }),
      ],
    });
    const group = buildSplits(data, context, {}).groups[0]!;
    const best = group.rows.map(row =>
      row.cells.map(cell => typeof cell !== 'string' && cell.best === true)
    );
    expect(group.columns[2]!.label).toBe('1 (31)');
    expect(best[0]!.slice(2)).toEqual([false, true, true]);
    expect(best[1]!.slice(2)).toEqual([true, false, false]);
  });

  it('shows codes and no best legs when courses differ', () => {
    const data = report({
      type: 'SPLITS',
      classes: [raceClass({ controls: [] })],
      competitors: [runner({ splits: splits(100, 300) })],
    });
    const group = buildSplits(data, context, {}).groups[0]!;
    expect(group.columns[2]!.label).toBe('1');
    expect(group.rows[0]!.cells[2]).toMatchObject({
      main: '31: 1:40',
      best: false,
    });
  });

  it('splits wide tables and repeats the first columns', () => {
    const columns = Array.from({ length: 20 }, (_, index) => ({
      label: String(index),
    }));
    const tables = tableColumns({
      id: 'x',
      title: 'x',
      facts: [],
      fixedColumns: 2,
      columns,
      rows: [],
    });
    expect(tables).toHaveLength(2);
    expect(tables[1]).toEqual([0, 1, 16, 17, 18, 19]);
  });
});

describe('internal reports', () => {
  it('orders the on-course list by certainty with the elapsed time', () => {
    const document = buildOnCourse(
      report({
        type: 'ON_COURSE',
        competitors: [
          runner({ id: 1, onCourse: 'UNKNOWN_START', startTime: null }),
          runner({ id: 2, onCourse: 'STARTED', lastControl: '32' }),
        ],
      }),
      context,
      {}
    );
    expect(document.internal).toBe(true);
    expect(document.groups.map(group => group.id)).toEqual([
      'STARTED',
      'UNKNOWN_START',
    ]);
    expect(mains(document)[0]![2]).toBe('02:00:00');
    expect(mains(document, 1)[0]![2]).toBe('');
  });

  it('never adds up different currencies', () => {
    const payment = {
      entryId: 'a',
      paymentReference: '1',
      contactFirstname: 'Ada',
      contactLastname: 'Alpha',
      currency: 'CZK',
      totalMinor: 30_000,
      receivedMinor: 10_000,
      outstandingMinor: 20_000,
      competitors: ['Ada Alpha (D21)'],
    };
    const document = buildPayments(
      report({
        type: 'PAYMENTS',
        payments: [payment, { ...payment, entryId: 'b', currency: 'EUR' }],
      }),
      context
    );
    expect(document.groups.map(group => group.id)).toEqual(['CZK', 'EUR']);
    expect(document.groups[0]!.facts[1]).toContain('200');
  });

  it('marks an open cash desk as preliminary', () => {
    const document = buildCashdesk(
      [
        {
          clientId: 's1',
          deviceId: 'd1',
          operatorId: 7,
          currency: 'CZK',
          openingMinor: 100_000,
          cashMinor: 50_000,
          otherMinor: 0,
          receiptCount: 2,
          closingMinor: null,
          expectedMinor: null,
          differenceMinor: null,
          openedAt: '2026-06-01T06:00:00.000Z',
          closedAt: null,
        },
      ],
      'Europe/Prague',
      context
    );
    expect(document.notes[0]).toMatch(/still open/);
    expect(document.groups[0]!.signature).toBe(true);
    const expected = mains(document).find(([item]) => item === 'Expected cash');
    expect(expected?.[1]).toContain('1,500');
  });
});

describe('CSV', () => {
  it('keeps the group in every row and neutralizes formulas', () => {
    const csv = reportCsv(
      buildStartList(
        report({ competitors: [runner({ organisation: '=1+1' })] }),
        context,
        { by: 'class' }
      ),
      'Group'
    );
    const [header, row] = csv.trim().split(/\r?\n/);
    expect(header).toContain('Group');
    expect(row).toContain('D21');
    expect(row).not.toMatch(/(^|[;,"])=1\+1/);
  });
});
