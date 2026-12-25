import { describe, expect, it } from 'vitest';

import type {
  StartListRevision,
  StartListSetup,
  StartListStart,
} from '@/pages/Event/StartList/start-list.gql';
import {
  buildTimeline,
  clock,
  distributeClasses,
  formatInterval,
  initialDraft,
  nextCorridorId,
  parseClock,
  parseInterval,
  swapChanges,
  toGenerateInput,
} from '@/pages/Event/StartList/start-list.utils';

const ZERO = '2026-06-01T08:00:00.000Z'; // 10:00 in Prague
const TZ = 'Europe/Prague';

const setup = (over: Partial<StartListSetup> = {}): StartListSetup => ({
  zeroTime: ZERO,
  canPublish: true,
  blockedBy: null,
  rulesetId: null,
  competitionLevel: null,
  rulesets: [
    {
      id: 'strict',
      version: '1',
      nameCs: 'A',
      nameEn: 'A',
      drawMethods: ['RANDOM_CLUB_SEPARATION'],
      defaultDrawMethod: 'RANDOM_CLUB_SEPARATION',
    },
    {
      id: 'recreational',
      version: '1',
      nameCs: 'B',
      nameEn: 'B',
      drawMethods: ['RANDOM'],
      defaultDrawMethod: 'RANDOM',
    },
  ],
  classes: [
    { classId: 1, className: 'D21', courseId: 10, competitorCount: 30 },
    { classId: 2, className: 'H21', courseId: 11, competitorCount: 40 },
    { classId: 3, className: 'D35', courseId: 10, competitorCount: 20 },
    { classId: 4, className: 'Empty', courseId: 12, competitorCount: 0 },
  ].map(item => ({
    ...item,
    courseName: null,
    startName: '',
    windowFrom: null,
    windowTo: null,
  })),
  ...over,
});

const start = (competitorId: number, startTime: string): StartListStart => ({
  competitorId,
  classId: 1,
  corridorId: '1',
  startTime,
  bibNumber: null,
  pinned: false,
  firstname: 'Ada',
  lastname: 'Alpha',
  organisation: null,
  organisationId: null,
});

describe('times', () => {
  it('reads a clock time on the day of the zero time', () => {
    expect(parseClock('10:30', ZERO, TZ)).toBe('2026-06-01T08:30:00.000Z');
    expect(parseClock('9:59:30', ZERO, TZ)).toBe('2026-06-01T07:59:30.000Z');
  });

  it('puts a time after midnight of a night event on the next day', () => {
    const zero = '2026-06-01T20:00:00.000Z'; // 22:00
    const parsed = parseClock('00:30', zero, TZ);
    expect(parsed).toBe('2026-06-01T22:30:00.000Z');
    expect(clock(parsed!, TZ)).toBe('00:30:00');
  });

  it.each(['', '25:00', '10:60', '10', 'x'])('rejects %j', text => {
    expect(parseClock(text, ZERO, TZ)).toBeNull();
  });

  it('reads and writes intervals', () => {
    expect(parseInterval('2')).toBe(120);
    expect(parseInterval('1:30')).toBe(90);
    expect(parseInterval('0:30')).toBe(30);
    for (const text of ['', '0', '1:75', '-1', '61']) {
      expect(parseInterval(text)).toBeNull();
    }
    expect([120, 90, 30].map(formatInterval)).toEqual(['2', '1:30', '0:30']);
  });
});

describe('draw form', () => {
  it('starts with the recreational rules and classes with competitors', () => {
    const draft = initialDraft(setup(), null, TZ);
    expect(draft.rulesetId).toBe('recreational');
    expect(draft.classes.map(item => item.classId)).toEqual([1, 2, 3]);
    expect(draft.zeroTime).toBe('10:00:00');
  });

  it('keeps classes of one course in one corridor', () => {
    const draft = {
      ...initialDraft(setup(), null, TZ),
      corridors: [
        { id: '1', name: '1', startId: '', maxPerStart: '' },
        { id: '2', name: '2', startId: '', maxPerStart: '' },
      ],
    };
    const corridor = new Map(
      distributeClasses(draft, setup()).map(item => [
        item.classId,
        item.corridorId,
      ])
    );
    expect(corridor.get(1)).toBe(corridor.get(3));
    expect(corridor.get(2)).not.toBe(corridor.get(1));
  });

  it('finds a free corridor id after a removal', () => {
    expect(nextCorridorId([{ id: '1' }, { id: '3' }])).toBe('4');
    expect(nextCorridorId([{ id: '2' }])).toBe('3');
  });

  it('builds the input and leaves out what the event already has', () => {
    const draft = initialDraft(setup(), null, TZ);
    draft.classes[0]!.firstStart = '10:30';
    const input = toGenerateInput(draft, setup(), 'race', TZ);
    expect(input).toMatchObject({
      eventId: 'race',
      zeroTime: ZERO,
      rulesetId: 'recreational',
    });
    expect(input?.classes[0]).toMatchObject({
      intervalSeconds: 120,
      firstStart: '2026-06-01T08:30:00.000Z',
    });
    expect(input).not.toHaveProperty('seed');
    expect(
      toGenerateInput(draft, setup({ rulesetId: 'strict' }), 'race', TZ)
    ).not.toHaveProperty('rulesetId');
  });

  it.each([
    ['interval', 'x'],
    ['firstStart', '25:00'],
    ['vacantBefore', '-1'],
  ] as const)('rejects an invalid %s', (field, value) => {
    const draft = initialDraft(setup(), null, TZ);
    draft.classes[0]![field] = value;
    expect(toGenerateInput(draft, setup(), 'race', TZ)).toBeNull();
  });
});

describe('draw form with several starts', () => {
  const named = (names: Record<number, string>) =>
    setup({
      classes: setup().classes.map(item => ({
        ...item,
        startName: names[item.classId] ?? '',
      })),
    });
  // D21 and D35 run from Start A, H21 from Start B.
  const twoStarts = named({ 1: 'Start A', 2: 'Start B', 3: 'Start A' });

  it('lists no start when every class has the same one', () => {
    expect(initialDraft(setup(), null, TZ).starts).toEqual([]);
    expect(
      initialDraft(
        named({ 1: 'Start A', 2: 'Start A', 3: 'Start A' }),
        null,
        TZ
      ).starts
    ).toEqual([]);
  });

  it('lists the starts of the classes with a corridor for each', () => {
    const draft = initialDraft(twoStarts, null, TZ);
    expect(draft.starts.map(item => item.name)).toEqual(['Start A', 'Start B']);
    expect(draft.corridors.map(item => item.startId)).toEqual(['S1', 'S2']);
    const corridorOf = new Map(
      draft.classes.map(item => [item.classId, item.corridorId])
    );
    expect(corridorOf.get(1)).toBe(corridorOf.get(3));
    expect(corridorOf.get(2)).not.toBe(corridorOf.get(1));
  });

  it('puts the unnamed start first', () => {
    const draft = initialDraft(named({ 2: 'Start B' }), null, TZ);
    expect(draft.starts.map(item => item.name)).toEqual(['', 'Start B']);
  });

  it('sends starts, limits and the start of every corridor', () => {
    const draft = initialDraft(twoStarts, null, TZ);
    draft.starts[1]!.firstStart = '11:00';
    draft.corridors[0]!.maxPerStart = '2';
    const input = toGenerateInput(draft, twoStarts, 'race', TZ);
    expect(input?.starts).toEqual([
      { id: 'S1', name: 'Start A' },
      { id: 'S2', name: 'Start B', firstStart: '2026-06-01T09:00:00.000Z' },
    ]);
    expect(input?.corridors).toEqual([
      { id: '1', name: '1', startLocationId: 'S1', maxPerStart: 2 },
      { id: '2', name: '2', startLocationId: 'S2' },
    ]);
  });

  it('does not send starts for an event with one start', () => {
    const input = toGenerateInput(
      initialDraft(setup(), null, TZ),
      setup(),
      'race',
      TZ
    );
    expect(input?.starts).toEqual([]);
    expect(input?.corridors).toEqual([{ id: '1', name: '1' }]);
  });

  it.each(['0', '-1', 'x', '10000'])('rejects the corridor limit %j', value => {
    const draft = initialDraft(setup(), null, TZ);
    draft.corridors[0]!.maxPerStart = value;
    expect(toGenerateInput(draft, setup(), 'race', TZ)).toBeNull();
  });

  it('distributes classes only over the corridors of their start', () => {
    const draft = initialDraft(twoStarts, null, TZ);
    draft.corridors.push(
      { id: '3', name: '3', startId: 'S1', maxPerStart: '' },
      { id: '4', name: '4', startId: 'S2', maxPerStart: '' }
    );
    const corridor = new Map(
      distributeClasses(draft, twoStarts).map(item => [
        item.classId,
        item.corridorId,
      ])
    );
    expect(['1', '3']).toContain(corridor.get(1));
    expect(['1', '3']).toContain(corridor.get(3));
    expect(['2', '4']).toContain(corridor.get(2));
  });

  it('keeps the configuration of the shown revision', () => {
    const previous = {
      summary: { rulesetId: 'recreational', competitionLevel: null },
      zeroTime: ZERO,
      firstBibNumber: null,
      startDefinitions: [
        { id: 'X1', name: 'Start A', firstStart: null },
        { id: 'X2', name: 'Start B', firstStart: '2026-06-01T09:00:00.000Z' },
      ],
      corridors: [
        { id: '7', name: 'North', startLocationId: 'X1', maxPerStart: 3 },
        { id: '8', name: 'South', startLocationId: 'X2', maxPerStart: null },
      ],
      skippedClassIds: [2],
      classes: [
        {
          classId: 1,
          className: 'D21',
          corridorId: '7',
          intervalSeconds: 60,
          drawMethod: 'RANDOM',
          firstStart: null,
          vacantSlotsBefore: 0,
          vacantSlotsAfter: 0,
          firstControl: null,
        },
      ],
    } as unknown as StartListRevision;
    const draft = initialDraft(twoStarts, previous, TZ);
    expect(draft.starts).toEqual([
      { id: 'S1', name: 'Start A', firstStart: '' },
      { id: 'S2', name: 'Start B', firstStart: '11:00:00' },
    ]);
    expect(draft.corridors).toEqual([
      { id: '7', name: 'North', startId: 'S1', maxPerStart: '3' },
      { id: '8', name: 'South', startId: 'S2', maxPerStart: '' },
    ]);
    const byClass = new Map(draft.classes.map(item => [item.classId, item]));
    expect(byClass.get(1)).toMatchObject({ corridorId: '7', interval: '1' });
    expect(byClass.get(2)?.draw).toBe(false);
    // A class the revision did not know is drawn.
    expect(byClass.get(3)?.draw).toBe(true);
  });
});

describe('classes that are not drawn', () => {
  it('leaves them out of the draw and lists them as skipped', () => {
    const draft = initialDraft(setup(), null, TZ);
    draft.classes[1]!.draw = false;
    // Their fields do not matter any more.
    draft.classes[1]!.interval = 'x';
    const input = toGenerateInput(draft, setup(), 'race', TZ);
    expect(input?.classes.map(item => item.classId)).toEqual([1, 3]);
    expect(input?.skippedClassIds).toEqual([2]);
  });

  it('cannot be drawn when every class is left out', () => {
    const draft = initialDraft(setup(), null, TZ);
    for (const item of draft.classes) item.draw = false;
    expect(toGenerateInput(draft, setup(), 'race', TZ)).toBeNull();
  });

  it('does not take them into account when distributing', () => {
    const draft = {
      ...initialDraft(setup(), null, TZ),
      corridors: [
        { id: '1', name: '1', startId: '', maxPerStart: '' },
        { id: '2', name: '2', startId: '', maxPerStart: '' },
      ],
    };
    draft.classes[1]!.draw = false;
    draft.classes[1]!.corridorId = '2';
    const corridor = new Map(
      distributeClasses(draft, setup()).map(item => [
        item.classId,
        item.corridorId,
      ])
    );
    expect(corridor.get(2)).toBe('2');
  });
});

describe('edits and timeline', () => {
  const a = start(1, ZERO);
  const b = start(2, '2026-06-01T08:02:00.000Z');

  it('swaps two starts in one change', () => {
    expect(swapChanges(a, b)).toEqual([
      { competitorId: 1, startTime: b.startTime },
      { competitorId: 2, startTime: a.startTime },
    ]);
  });

  const revision = (over: Partial<StartListRevision>): StartListRevision => ({
    id: 'r',
    summary: {} as StartListRevision['summary'],
    contentHash: 'h',
    inputChanged: false,
    zeroTime: ZERO,
    startDefinitions: [],
    skippedClassIds: [],
    corridors: [
      { id: '1', name: 'A', startLocationId: null, maxPerStart: null },
      { id: '2', name: 'B', startLocationId: null, maxPerStart: null },
    ],
    classes: [
      {
        classId: 1,
        className: 'D21',
        corridorId: '1',
        intervalSeconds: 120,
        drawMethod: 'RANDOM',
        firstStart: null,
        vacantSlotsBefore: 0,
        vacantSlotsAfter: 1,
        firstControl: null,
      },
    ],
    firstBibNumber: null,
    starts: [a, b],
    vacancies: [
      {
        classId: 1,
        corridorId: '1',
        startTime: '2026-06-01T08:04:00.000Z',
      },
    ],
    unassigned: [],
    violations: [],
    ...over,
  });

  it('places starts, vacancies and blocking findings', () => {
    const timeline = buildTimeline(
      revision({
        violations: [
          {
            code: 'START_CORRIDOR_COLLISION',
            strength: 'HARD',
            blocking: true,
            message: '',
            suggestion: null,
            classIds: [1],
            competitorIds: [2],
            corridorIds: ['1'],
          },
        ],
      })
    )!;
    const [first, second] = timeline.corridors;
    expect(first!.lanes[0]!.starts.map(item => item.blocked)).toEqual([
      false,
      true,
    ]);
    expect(first!.lanes[0]!.vacancies).toHaveLength(1);
    expect(second!.lanes).toEqual([]);
    expect(timeline.from).toBeLessThanOrEqual(Date.parse(ZERO));
    expect(timeline.ticks.length).toBeGreaterThan(1);
  });

  it('has no timeline without starts', () => {
    expect(buildTimeline(revision({ starts: [], vacancies: [] }))).toBeNull();
  });
});
