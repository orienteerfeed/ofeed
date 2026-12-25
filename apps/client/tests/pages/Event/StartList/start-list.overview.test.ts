import { describe, expect, it } from 'vitest';

import type {
  StartListRevision,
  StartListStart,
} from '@/pages/Event/StartList/start-list.gql';
import { buildOverview } from '@/pages/Event/StartList/start-list.overview';
import {
  classesDocument,
  intervalsDocument,
} from '@/pages/Event/StartList/start-list.report';

import { translate } from '../../../utils/translate';

const ZERO = Date.parse('2026-06-01T08:00:00.000Z');
const at = (minutes: number) => new Date(ZERO + minutes * 60_000).toISOString();

const start = (
  competitorId: number,
  classId: number,
  minutes: number,
  corridorId = '1',
  club: number | null = null
): StartListStart => ({
  competitorId,
  classId,
  corridorId,
  startTime: at(minutes),
  bibNumber: null,
  pinned: false,
  firstname: `F${competitorId}`,
  lastname: `L${competitorId}`,
  organisation: club === null ? null : `Club ${club}`,
  organisationId: club,
});

const classConfig = (
  classId: number,
  className: string,
  firstControl: string | null,
  intervalSeconds = 120
): StartListRevision['classes'][number] => ({
  classId,
  className,
  corridorId: '1',
  intervalSeconds,
  drawMethod: 'RANDOM',
  firstStart: null,
  vacantSlotsBefore: 0,
  vacantSlotsAfter: 0,
  firstControl,
});

const revision = (over: Partial<StartListRevision> = {}): StartListRevision =>
  ({
    id: 'r',
    summary: {} as StartListRevision['summary'],
    contentHash: 'h',
    inputChanged: false,
    zeroTime: at(0),
    startDefinitions: [],
    skippedClassIds: [],
    corridors: [
      { id: '1', name: 'North', startLocationId: null, maxPerStart: 2 },
      { id: '2', name: 'South', startLocationId: null, maxPerStart: null },
    ],
    classes: [
      classConfig(1, 'D21', '31'),
      classConfig(2, 'H21', '31'),
      classConfig(3, 'H35', '32'),
    ],
    firstBibNumber: null,
    starts: [],
    vacancies: [],
    unassigned: [],
    violations: [],
    ...over,
  }) as StartListRevision;

const overviewOf = (over: Partial<StartListRevision>) =>
  buildOverview(revision(over), 'Unknown');

describe('overview by interval', () => {
  it('counts starts per corridor and interval and marks the overloaded ones', () => {
    const { intervals, summary } = overviewOf({
      starts: [start(1, 1, 0), start(2, 2, 0), start(3, 3, 0), start(4, 1, 2)],
    });
    const [group] = intervals;
    expect(
      group?.rows.map(row => [row.corridorName, row.count, row.limit])
    ).toEqual([
      ['North', 3, 2],
      ['North', 1, 2],
    ]);
    expect(group?.rows[0]?.overloaded).toBe(true);
    expect(group?.rows[1]?.overloaded).toBe(false);
    expect(group?.busiest).toEqual([
      { corridorName: 'North', count: 3, timeMs: ZERO },
    ]);
    expect(summary.overloaded).toBe(1);
  });

  it('marks classes starting to the same first control at the same time', () => {
    const { intervals, summary } = overviewOf({
      starts: [start(1, 1, 0), start(2, 2, 0, '2'), start(3, 3, 0)],
    });
    const rows = intervals[0]!.rows;
    const north = rows.find(row => row.corridorName === 'North')!;
    const south = rows.find(row => row.corridorName === 'South')!;
    expect(north.clashes).toEqual([
      { control: '31', classNames: ['D21', 'H21'] },
    ]);
    expect(south.clashes).toHaveLength(1);
    expect(summary.sameControl).toBe(1);
  });

  it('does not compare controls of two different physical starts', () => {
    const { summary } = overviewOf({
      startDefinitions: [
        { id: 'S1', name: 'Start A', firstStart: null },
        { id: 'S2', name: 'Start B', firstStart: null },
      ],
      corridors: [
        { id: '1', name: 'North', startLocationId: 'S1', maxPerStart: null },
        { id: '2', name: 'South', startLocationId: 'S2', maxPerStart: null },
      ],
      starts: [start(1, 1, 0), start(2, 2, 0, '2')],
    });
    expect(summary.sameControl).toBe(0);
  });

  it('groups the rows by start', () => {
    const { intervals } = overviewOf({
      startDefinitions: [
        { id: 'S1', name: 'Start A', firstStart: null },
        { id: 'S2', name: 'Start B', firstStart: null },
      ],
      corridors: [
        { id: '1', name: 'North', startLocationId: 'S1', maxPerStart: null },
        { id: '2', name: 'South', startLocationId: 'S2', maxPerStart: null },
      ],
      starts: [start(1, 1, 0), start(2, 2, 5, '2')],
    });
    expect(
      intervals.map(group => [group.startName, group.rows.length])
    ).toEqual([
      ['Start A', 1],
      ['Start B', 1],
    ]);
  });
});

describe('overview by class', () => {
  it('shows gaps and clubmates in consecutive intervals', () => {
    const { classes, summary } = overviewOf({
      starts: [
        start(1, 1, 0, '1', 7),
        start(2, 1, 2, '1', 7),
        start(3, 1, 4, '1', 8),
        start(4, 1, 10, '1', 7),
      ],
    });
    const block = classes.find(item => item.className === 'D21')!;
    expect(block.rows.map(row => row.kind)).toEqual([
      'start',
      'start',
      'start',
      'gap',
      'start',
    ]);
    expect(block.rows.find(row => row.kind === 'gap')?.missing).toBe(2);
    expect(block.rows.map(row => row.club)).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(block.warnings).toBe(2);
    expect(summary).toMatchObject({ gaps: 1, clubmates: 1 });
  });

  it('shows a vacant slot, which closes a gap and separates clubmates', () => {
    const { classes, summary } = overviewOf({
      starts: [start(1, 1, 0, '1', 7), start(3, 1, 4, '1', 7)],
      vacancies: [{ classId: 1, corridorId: '1', startTime: at(2) }],
    });
    expect(classes[0]!.rows.map(row => row.kind)).toEqual([
      'start',
      'vacancy',
      'start',
    ]);
    expect(summary).toMatchObject({ gaps: 0, clubmates: 0 });
  });

  it('leaves classes without a start out', () => {
    expect(overviewOf({ starts: [start(1, 1, 0)] }).classes).toHaveLength(1);
  });

  it('cannot compare a class whose first control is unknown', () => {
    const { summary } = overviewOf({
      classes: [classConfig(1, 'D21', null), classConfig(2, 'H21', null)],
      starts: [start(1, 1, 0), start(2, 2, 0)],
    });
    expect(summary.sameControl).toBe(0);
  });
});

describe('printed overviews', () => {
  const context = {
    t: translate as never,
    timezone: 'Europe/Prague',
    revision: 3,
    published: false,
  };
  const overview = overviewOf({
    starts: [start(1, 1, 0, '1', 7), start(2, 1, 2, '1', 7), start(3, 2, 0)],
  });

  it('carries the warnings as text', () => {
    const document = classesDocument(overview, context);
    expect(document.title).toBe('Start list by class');
    expect(document.notes).toEqual(['Revision 3', 'Draft, not published']);
    const rows = document.groups.flatMap(group => group.rows);
    expect(
      rows.some(row =>
        row.cells.includes('Same club as the previous competitor')
      )
    ).toBe(true);
  });

  it('prints one table per start by interval', () => {
    const document = intervalsDocument(overview, context);
    expect(document.landscape).toBe(true);
    const [group] = document.groups;
    expect(group?.title).toBe('Start list by interval');
    expect(group?.rows[0]?.cells[0]).toBe('10:00:00');
    expect(group?.rows[0]?.cells[5]).toMatch(/Same first control 31: D21, H21/);
  });
});
