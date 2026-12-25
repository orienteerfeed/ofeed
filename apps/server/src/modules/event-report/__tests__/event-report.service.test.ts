import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { alignSplits, getEventReport, type EventReportType } from '../event-report.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };
const NOW = new Date('2026-12-20T10:00:00Z');
const EVENT_DATE = new Date('2026-12-20T09:00:00Z');

type Row = Record<string, any>;

const competitor = (id: number, overrides: Row = {}): Row => ({
  id,
  classId: 10,
  firstname: `First${id}`,
  lastname: `Last${id}`,
  organisation: { name: 'Club' },
  registration: `ABC000${id}`,
  card: 1000 + id,
  bibNumber: null,
  startTime: null,
  finishTime: null,
  team: null,
  leg: null,
  status: 'Inactive',
  time: null,
  splits: [],
  ...overrides,
});

const raceClass = (id: number, name: string, overrides: Row = {}): Row => ({
  id,
  name,
  startName: null,
  length: 4000,
  climb: 100,
  controlsCount: 2,
  resultListMode: null,
  courseId: 1,
  course: {
    length: 5000,
    climb: 150,
    controlsCount: 3,
    courseControls: [
      { controlCode: 'S1', type: 'START' },
      { controlCode: '31', type: 'CONTROL' },
      { controlCode: '32', type: null },
      { controlCode: '31', type: 'CONTROL' },
    ],
  },
  courseVariants: [],
  _count: { competitors: 0 },
  ...overrides,
});

let classes: Row[];
let competitors: Row[];
let punches: Row[];
let controls: Row[];
let entries: Row[];
let revision: Row | null;
let vacancyRows: Row[];
const db = {
  event: {
    findUnique: vi.fn(async () => ({
      timezone: 'Europe/Prague',
      resultsOfficialAt: null,
      date: EVENT_DATE,
    })),
  },
  class: { findMany: vi.fn(async () => classes) },
  competitor: { findMany: vi.fn(async (_args: Row) => competitors) },
  punch: { findMany: vi.fn(async () => punches) },
  control: { findMany: vi.fn(async () => controls) },
  entry: { findMany: vi.fn(async (_args: Row) => entries) },
  startListRevision: { findFirst: vi.fn(async () => revision) },
  startSlotVacancy: { findMany: vi.fn(async (_args: Row) => vacancyRows) },
};
const report = (type: EventReportType) =>
  getEventReport(db as unknown as AppPrismaClient, auth, { eventId: 'e1', type }, NOW);

beforeEach(() => {
  vi.clearAllMocks();
  classes = [raceClass(10, 'H21')];
  competitors = [];
  punches = [];
  controls = [];
  entries = [];
  revision = null;
  vacancyRows = [];
  vi.mocked(requireEventPermission).mockResolvedValue({
    permissions: new Set(['reports.print']),
  } as never);
});

describe('permissions', () => {
  it.each([
    ['START_LIST', 'startlist.read'],
    ['RESULTS', 'results.read'],
    ['SPLITS', 'results.read'],
    ['ON_COURSE', 'competitors.read'],
    ['PAYMENTS', 'payments.read'],
  ] as const)('%s needs %s and reports.print', async (type, permission) => {
    await report(type);
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', permission);
    vi.mocked(requireEventPermission).mockResolvedValue({
      permissions: new Set([permission]),
    } as never);
    await expect(report(type)).rejects.toMatchObject({ statusCode: 403 });
  });
});

describe('start list', () => {
  it('leaves out entries that do not start and falls back to the class start name', async () => {
    classes = [raceClass(10, 'H21', { startName: ' Start A ' })];
    competitors = [competitor(1, { startTime: NOW, team: { name: 'Club 1' }, leg: 2 })];
    const result = await report('START_LIST');
    expect(db.competitor.findMany.mock.calls[0][0].where.status.notIn).toEqual([
      'Cancelled',
      'DidNotEnter',
      'Moved',
      'MovedUp',
    ]);
    expect(result.classes[0]).toMatchObject({ length: 5000, climb: 150, startPlace: 'Start A' });
    expect(result.competitors[0]).toMatchObject({ startTime: NOW, team: 'Club 1', leg: 2 });
  });

  it('uses the corridor of the published revision', async () => {
    const config = {
      zeroTimeMs: NOW.getTime(),
      corridors: [{ id: 'A', name: 'Koridor 1', startLocationId: null }],
      classes: [
        {
          classId: '10',
          corridorId: 'A',
          intervalMs: 120_000,
          drawMethod: 'RANDOM',
          firstStartOffsetMs: null,
          windowFromOffsetMs: null,
          windowToOffsetMs: null,
          vacantSlotsBefore: 0,
          vacantSlotsAfter: 0,
        },
      ],
      classOrder: [],
      firstBibNumber: null,
      pinnedStarts: [],
      blockedRanges: [],
    };
    revision = {
      revision: 2,
      generation: {
        config,
        draw: { inputHash: 'x', inputRevision: 0, parameters: {}, classDraws: [] },
      },
      assignments: [],
      vacancies: [],
      validation: { violations: [], compliant: true },
    };
    expect((await report('START_LIST')).classes[0].startPlace).toBe('Koridor 1');
    // With several starts the place names the start as well.
    revision = {
      ...revision,
      generation: {
        ...revision.generation,
        config: {
          ...config,
          starts: [
            { id: 'S1', name: 'Start A', firstStartOffsetMs: null },
            { id: 'S2', name: 'Start B', firstStartOffsetMs: null },
          ],
          corridors: [{ id: 'A', name: 'Koridor 1', startLocationId: 'S2', maxPerStart: null }],
        },
      },
    };
    expect((await report('START_LIST')).classes[0].startPlace).toBe('Start B · Koridor 1');
    // An unreadable revision costs the corridor, not the start list.
    revision = { revision: 2, generation: {}, assignments: [], vacancies: [], validation: {} };
    expect((await report('START_LIST')).classes[0].startPlace).toBeNull();
  });
});

describe('start list vacancies and start 00', () => {
  it('reports the vacant slots of the event and start 00 of the event date', async () => {
    vacancyRows = [{ classId: 10, startTime: new Date('2026-12-20T09:10:00Z') }];
    const result = await report('START_LIST');
    expect(db.startSlotVacancy.findMany.mock.calls[0][0].where).toEqual({
      class: { eventId: 'e1' },
    });
    expect(result.vacancies).toEqual(vacancyRows);
    expect(result.zeroTime).toEqual(EVENT_DATE);
  });

  it('takes start 00 of the published start list', async () => {
    const zero = new Date('2026-12-20T08:30:00Z');
    revision = {
      revision: 2,
      generation: {
        config: {
          zeroTimeMs: zero.getTime(),
          corridors: [{ id: 'A', name: 'K', startLocationId: null }],
          classes: [],
          classOrder: [],
          firstBibNumber: null,
          pinnedStarts: [],
          blockedRanges: [],
        },
        draw: { inputHash: 'x', inputRevision: 0, parameters: {}, classDraws: [] },
      },
      assignments: [],
      vacancies: [],
      validation: { violations: [], compliant: true },
    };
    expect((await report('START_LIST')).zeroTime).toEqual(zero);
  });

  it('leaves the vacancies to the start list', async () => {
    vacancyRows = [{ classId: 10, startTime: NOW }];
    for (const type of ['RESULTS', 'ON_COURSE', 'PAYMENTS'] as const) {
      expect((await report(type)).vacancies).toEqual([]);
    }
    expect(db.startSlotVacancy.findMany).not.toHaveBeenCalled();
  });
});

describe('results', () => {
  const finishers = () => [
    competitor(1, { status: 'OK', time: 1900 }),
    competitor(2, { status: 'MissingPunch', time: 1500 }),
    competitor(3, { status: 'OK', time: 1800 }),
    competitor(4, { status: 'OK', time: 1900 }),
    competitor(5, { status: 'OK', time: 2000 }),
    competitor(6),
  ];

  it('ranks only OK with a time and shares places', async () => {
    competitors = finishers();
    const { competitors: rows } = await report('RESULTS');
    expect(rows.map((row) => [row.id, row.rank, row.timeBehindSeconds])).toEqual([
      [3, 1, 0],
      [1, 2, 100],
      [4, 2, 100],
      [5, 4, 200],
      [2, null, null],
      [6, null, null],
    ]);
  });

  it('hides places and times like the public results', async () => {
    competitors = finishers().map((row) => ({ ...row, startTime: NOW }));
    classes = [raceClass(10, 'H10', { resultListMode: 'Unordered' })];
    const unordered = await report('RESULTS');
    expect(unordered.competitors.every((row) => row.rank === null)).toBe(true);
    expect(unordered.competitors[0].timeSeconds).toBe(1900);
    classes = [raceClass(10, 'H10', { resultListMode: 'UnorderedNoTimes' })];
    const hidden = await report('RESULTS');
    expect(hidden.competitors[0]).toMatchObject({
      status: 'OK',
      timeSeconds: null,
      startTime: null,
      timeBehindSeconds: null,
    });
    await report('SPLITS');
    expect(db.competitor.findMany.mock.lastCall?.[0].where.classId.in).toEqual([]);
  });

  it('leaves out classes with teams but reports them', async () => {
    classes = [raceClass(10, 'H21'), raceClass(20, 'Relay', { _count: { competitors: 6 } })];
    const result = await report('RESULTS');
    expect(db.competitor.findMany.mock.calls[0][0].where.classId.in).toEqual([10]);
    expect(result.classes.map((item) => item.teams)).toEqual([false, true]);
  });

  it('aligns splits to the course', async () => {
    competitors = [
      competitor(1, {
        status: 'OK',
        time: 900,
        splits: [
          { controlCode: 31, time: 700 },
          { controlCode: 99, time: 400 },
          { controlCode: 31, time: 200 },
          { controlCode: 32, time: null },
        ],
      }),
    ];
    const result = await report('SPLITS');
    expect(result.classes[0].controls).toEqual(['31', '32', '31']);
    expect(result.competitors[0].splits).toEqual([
      { controlCode: '31', timeSeconds: 200 },
      { controlCode: '32', timeSeconds: null },
      { controlCode: '31', timeSeconds: 700 },
    ]);
    classes = [raceClass(10, 'H21', { courseVariants: [{ courseId: 1 }, { courseId: 2 }] })];
    const variants = await report('SPLITS');
    expect(variants.classes[0].controls).toEqual([]);
    expect(variants.competitors[0].splits.map((split) => split.controlCode)).toEqual([
      '31',
      '99',
      '31',
    ]);
  });

  it('keeps splits by time without a course', () => {
    expect(alignSplits([{ controlCode: 40, time: 5 }], [])).toEqual([
      { controlCode: '40', timeSeconds: 5 },
    ]);
  });
});

describe('possibly on course', () => {
  it('lists started, expected and unknown starts', async () => {
    const past = new Date(NOW.getTime() - 60_000);
    const future = new Date(NOW.getTime() + 60_000);
    competitors = [
      competitor(1, { startTime: past }),
      competitor(2, { startTime: future }),
      competitor(3),
      competitor(4, { status: 'Active', startTime: future }),
      competitor(5, { status: 'DidNotStart', startTime: past }),
      competitor(6, { status: 'DidNotStart', startTime: past }),
      competitor(7, {
        startTime: past,
        splits: [
          { controlCode: 33, time: 300 },
          { controlCode: 34, time: 200 },
        ],
      }),
    ];
    punches = [
      { competitorId: 6, controlCode: 31 },
      { competitorId: 6, controlCode: 145 },
    ];
    // A replacement unit is reported as the control it stands for.
    controls = [{ code: '45', alternativeCode: '145' }];
    const { competitors: rows } = await report('ON_COURSE');
    expect(rows.map((row) => [row.id, row.onCourse, row.lastControl])).toEqual([
      [1, 'EXPECTED', null],
      [3, 'UNKNOWN_START', null],
      [4, 'STARTED', null],
      [6, 'STARTED', '45'],
      [7, 'STARTED', '33'],
    ]);
    expect(db.competitor.findMany.mock.calls[0][0].where).toMatchObject({
      finishTime: null,
      time: null,
    });
  });
});

describe('outstanding payments', () => {
  it('lists only open balances in the order currency', async () => {
    const entry = (id: number, overrides: Row = {}) => ({
      id,
      paymentReference: `VS${id}`,
      paid: false,
      contactFirstname: 'Jana',
      contactLastname: 'Nová',
      currency: 'CZK',
      totalAmount: new Prisma.Decimal('350.50'),
      payments: [],
      items: [{ firstname: 'Jan', lastname: 'Nový', class: { name: 'H21' } }],
      ...overrides,
    });
    entries = [
      entry(1),
      entry(2, { paid: true }),
      entry(3, {
        payments: [
          { amount: new Prisma.Decimal('100'), currency: 'CZK' },
          { amount: new Prisma.Decimal('10'), currency: 'EUR' },
        ],
      }),
      entry(4, { payments: [{ amount: new Prisma.Decimal('350.5'), currency: 'CZK' }] }),
    ];
    const { payments, classes: none } = await report('PAYMENTS');
    expect(payments.map((row) => [row.entryId, row.outstandingMinor])).toEqual([
      ['1', 35050],
      ['3', 25050],
    ]);
    expect(payments[0].competitors).toEqual(['Nový Jan (H21)']);
    expect(none).toEqual([]);
    expect(JSON.stringify(db.entry.findMany.mock.calls[0][0].select)).not.toContain('Email');
  });
});
