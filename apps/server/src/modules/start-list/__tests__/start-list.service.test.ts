import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));
vi.mock('../../competitor/competitor-change.service.js', () => ({
  publishUpdatedClasses: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../punch/punch-write.js', () => ({
  lockPunchEvent: vi.fn().mockResolvedValue(undefined),
  eventPunchTransaction: vi.fn(
    async (db: unknown, _eventId: string, operation: (tx: unknown) => Promise<unknown>) =>
      operation(db),
  ),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { publishUpdatedClasses } from '../../competitor/competitor-change.service.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { assertStartTimeUnlocked } from '../start-list.lock.js';
import {
  generateStartListRevision,
  getStartListRevision,
  getStartListSetup,
  listStartListRevisions,
  lockStartListRevision,
  publishStartListRevision,
  revalidateStartListRevision,
  updateStartListRevision,
  type StartListRevisionDetail,
} from '../start-list.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };
const ZERO = Date.UTC(2026, 11, 20, 9, 0, 0);
const at = (minutes: number) => new Date(ZERO + minutes * 60_000);

type Row = Record<string, any>;

function competitor(id: number, overrides: Row = {}): Row {
  return {
    id,
    firstname: `First${id}`,
    lastname: `Last${id}`,
    organisationId: (id % 3) + 1,
    organisation: { name: `Club ${(id % 3) + 1}` },
    teamId: null,
    status: 'Inactive',
    startTime: null,
    finishTime: null,
    time: null,
    bibNumber: null,
    updatedAt: new Date(ZERO - 86_400_000),
    ...overrides,
  };
}

function raceClass(id: number, name: string, competitors: Row[], overrides: Row = {}): Row {
  return {
    id,
    name,
    startMode: 'StartList',
    startName: null,
    startWindowFrom: null,
    startWindowTo: null,
    courseId: id,
    length: 5000,
    course: {
      id,
      name: `Course ${id}`,
      length: 5000,
      courseControls: [
        { controlCode: 'S', type: 'START' },
        { controlCode: String(30 + id), type: 'CONTROL' },
      ],
    },
    courseVariants: [],
    competitors,
    ...overrides,
  };
}

/** Stores what the service writes, so a whole workflow can be followed. */
function database() {
  const state = {
    event: {
      id: 'e1',
      date: new Date(ZERO),
      discipline: 'MIDDLE',
      dataSource: 'OFEED',
      defaultStartMode: 'FreeStart',
      rulesetId: null,
      rulesetVersion: null,
      competitionLevel: null,
    } as Row,
    classes: [
      raceClass(
        10,
        'H21',
        [1, 2, 3, 4].map((id) => competitor(id)),
      ),
      raceClass(
        20,
        'D21',
        [5, 6, 7].map((id) => competitor(id)),
      ),
      raceClass(30, 'Open', [competitor(8)], { startMode: null }),
    ],
    revisions: [] as Row[],
    vacancies: [{ classId: 10, startTime: at(-30) }] as Row[],
    protocol: [] as Row[],
    audit: [] as Row[],
    punches: [] as Row[],
    reservations: 0,
    uploaded: false,
  };
  const people = () => state.classes.flatMap((item) => item.competitors as Row[]);
  const copy = <T>(value: T): T => structuredClone(value);
  const db = {
    state,
    people,
    $transaction: vi.fn(),
    event: { findUniqueOrThrow: vi.fn(async () => copy(state.event)) },
    class: { findMany: vi.fn(async () => copy(state.classes)) },
    competitor: {
      findMany: vi.fn(async ({ where }: Row) =>
        copy(
          where.id
            ? people().filter((person) => where.id.in.includes(person.id))
            : state.classes
                .filter((item) => where.classId.in.includes(item.id))
                .flatMap((item) =>
                  (item.competitors as Row[]).map((person): Row => ({
                    ...person,
                    classId: item.id,
                  })),
                )
                .filter((person) => !where.status.notIn.includes(person.status)),
        ),
      ),
      findFirst: vi.fn(
        async ({ where }: Row) =>
          people().find(
            (person) =>
              where.bibNumber.in.includes(person.bibNumber) && !where.id.notIn.includes(person.id),
          ) ?? null,
      ),
      update: vi.fn(async ({ where, data }: Row) =>
        Object.assign(
          people().find((person) => person.id === where.id),
          data,
        ),
      ),
    },
    punch: {
      findMany: vi.fn(async ({ where }: Row) =>
        state.punches.filter((punch) => where.competitorId.in.includes(punch.competitorId)),
      ),
    },
    eventImportState: { findFirst: vi.fn(async () => (state.uploaded ? { id: 1 } : null)) },
    entryItem: { count: vi.fn(async () => state.reservations) },
    startSlotVacancy: {
      deleteMany: vi.fn(async ({ where }: Row) => {
        state.vacancies = state.vacancies.filter((row) => !where.classId.in.includes(row.classId));
      }),
      createMany: vi.fn(async ({ data }: Row) => state.vacancies.push(...data)),
    },
    protocol: { createMany: vi.fn(async ({ data }: Row) => state.protocol.push(...data)) },
    auditLog: { create: vi.fn(async ({ data }: Row) => state.audit.push(data)) },
    startListRevision: {
      aggregate: vi.fn(async () => ({
        _max: { revision: state.revisions.at(-1)?.revision ?? null },
      })),
      create: vi.fn(async ({ data }: Row) => {
        const row = {
          id: `r${data.revision}`,
          publishedAt: null,
          publishedById: null,
          lockedAt: null,
          lockedById: null,
          supersededAt: null,
          ...copy(data),
        };
        state.revisions.push(row);
        return copy(row);
      }),
      findUnique: vi.fn(async ({ where }: Row) =>
        copy(
          state.revisions.find((row) => row.revision === where.eventId_revision.revision) ?? null,
        ),
      ),
      findFirst: vi.fn(async ({ where }: Row) => {
        const statuses = typeof where.status === 'string' ? [where.status] : where.status.in;
        return copy(
          [...state.revisions].reverse().find((row) => statuses.includes(row.status)) ?? null,
        );
      }),
      findMany: vi.fn(async ({ where }: Row) =>
        copy([...state.revisions].reverse().filter((row) => !where.publishedAt || row.publishedAt)),
      ),
      update: vi.fn(async ({ where, data }: Row) => {
        const row = state.revisions.find((item) => item.id === where.id);
        return copy(Object.assign(row ?? {}, copy(data)));
      }),
      updateMany: vi.fn(async ({ where, data }: Row) => {
        for (const row of state.revisions) {
          if (row.revision < where.revision.lt && row.status !== where.status.not) {
            Object.assign(row, data);
          }
        }
      }),
    },
  };
  db.$transaction.mockImplementation((operation: (tx: typeof db) => unknown) => operation(db));
  return db;
}
type FakeDb = ReturnType<typeof database>;
const asDb = (db: FakeDb) => db as unknown as AppPrismaClient;

const draw = (overrides: Row = {}) => ({
  eventId: 'e1',
  seed: 'seed-1',
  corridors: [
    { id: 'A', name: 'Start 1' },
    { id: 'B', name: 'Start 2' },
  ],
  classes: [
    {
      classId: 10,
      corridorId: 'A',
      intervalSeconds: 120,
      drawMethod: 'RANDOM',
      vacantSlotsAfter: 2,
    },
    { classId: 20, corridorId: 'B', intervalSeconds: 120, drawMethod: 'RANDOM' },
  ],
  ...overrides,
});

const key = (detail: StartListRevisionDetail) => ({
  eventId: 'e1',
  revision: detail.revision,
  contentHash: detail.contentHash,
});
const timeOf = (detail: StartListRevisionDetail, id: number) =>
  detail.starts.find((start) => start.competitorId === id)?.startTime;

function grant(...permissions: string[]) {
  vi.mocked(requireEventPermission).mockResolvedValue({
    userId: 1,
    organizationId: null,
    permissions: new Set(permissions),
  } as never);
}

let db: FakeDb;
beforeEach(() => {
  vi.clearAllMocks();
  db = database();
  grant(
    'startlist.read',
    'startlist.generate',
    'startlist.modify',
    'startlist.publish',
    'startlist.lock',
  );
});

describe('drawing a start list', () => {
  it('stores a reproducible validated revision without names', async () => {
    const first = await generateStartListRevision(asDb(db), auth, draw());
    const second = await generateStartListRevision(asDb(db), auth, draw());
    expect(first).toMatchObject({
      revision: 1,
      status: 'VALIDATED',
      rulesetId: 'recreational',
      assignmentCount: 7,
      vacancyCount: 2,
      blockingCount: 0,
      inputChanged: false,
    });
    expect(second.revision).toBe(2);
    expect(second.contentHash).toBe(first.contentHash);
    expect(first.starts[0]).toMatchObject({ firstname: expect.stringMatching(/^First/) });
    expect(JSON.stringify(db.state.revisions)).not.toMatch(/First\d|Last\d|Club \d/);
    expect(db.state.audit[0]).toMatchObject({ action: 'startlist.generate' });
    expect(requireEventPermission).toHaveBeenCalledWith(
      expect.anything(),
      auth,
      'e1',
      'startlist.generate',
    );
    // Nothing is written to the competitors before publication.
    expect(db.competitor.update).not.toHaveBeenCalled();
  });

  it('creates and stores a seed when none is given', async () => {
    const detail = await generateStartListRevision(asDb(db), auth, draw({ seed: undefined }));
    expect(detail.seed).toMatch(/^[0-9a-f]{16}$/);
  });

  it('reports a class without a configuration as a blocking finding', async () => {
    const detail = await generateStartListRevision(
      asDb(db),
      auth,
      draw({ classes: [draw().classes[0]] }),
    );
    expect(detail.status).toBe('DRAFT');
    expect(detail.violations).toContainEqual(
      expect.objectContaining({ code: 'START_INVALID_CONFIG', blocking: true, classIds: [20] }),
    );
  });

  it('applies the class start window unless the draw clears it', async () => {
    db.state.classes[0].startWindowTo = at(2);
    const limited = await generateStartListRevision(asDb(db), auth, draw());
    expect(limited.violations.map((item) => item.code)).toContain('START_OUTSIDE_WINDOW');
    const [h21, d21] = draw().classes;
    const free = await generateStartListRevision(
      asDb(db),
      auth,
      draw({ classes: [{ ...h21, windowTo: null }, d21] }),
    );
    expect(free.status).toBe('VALIDATED');
  });

  it('draws two starts, each class at its own start and with the limit of its corridor', async () => {
    db.state.classes[0].startName = 'Start A';
    db.state.classes[1].startName = 'Start B';
    const detail = await generateStartListRevision(
      asDb(db),
      auth,
      draw({
        starts: [
          { id: 'S1', name: 'Start A' },
          { id: 'S2', name: 'Start B', firstStart: at(30) },
        ],
        corridors: [
          { id: 'A', name: 'Koridor 1', startLocationId: 'S1', maxPerStart: 1 },
          { id: 'B', name: 'Koridor 1', startLocationId: 'S2' },
        ],
      }),
    );
    expect(detail.startDefinitions).toEqual([
      { id: 'S1', name: 'Start A', firstStart: null },
      { id: 'S2', name: 'Start B', firstStart: at(30) },
    ]);
    expect(detail.corridors).toContainEqual(expect.objectContaining({ id: 'A', maxPerStart: 1 }));
    const first = (classId: number) =>
      Math.min(
        ...detail.starts.filter((start) => start.classId === classId).map((s) => +s.startTime),
      );
    expect(first(10)).toBe(+at(0));
    expect(first(20)).toBe(+at(30));
    expect(detail.classes.map((item) => item.firstControl)).toEqual(['40', '50']);
    expect(detail.starts[0]).toMatchObject({ organisationId: expect.any(Number) });
  });

  it('refuses a class in the corridor of another start than the class setting', async () => {
    db.state.classes[0].startName = 'Start A';
    db.state.classes[1].startName = 'Start B';
    await expect(
      generateStartListRevision(
        asDb(db),
        auth,
        draw({
          starts: [
            { id: 'S1', name: 'Start A' },
            { id: 'S2', name: 'Start B' },
          ],
          corridors: [
            { id: 'A', name: 'K1', startLocationId: 'S2' },
            { id: 'B', name: 'K2', startLocationId: 'S2' },
          ],
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('does not draw skipped classes and publishes nothing for them', async () => {
    db.state.vacancies.push({ classId: 20, startTime: at(99) });
    const detail = await generateStartListRevision(
      asDb(db),
      auth,
      draw({ classes: [draw().classes[0]], skippedClassIds: [20] }),
    );
    expect(detail.skippedClassIds).toEqual([20]);
    expect(detail.status).toBe('VALIDATED');
    expect(detail.violations).toEqual([]);
    expect(detail.assignmentCount).toBe(4);
    grant('startlist.read', 'startlist.publish');
    await publishStartListRevision(asDb(db), auth, { ...key(detail), replaceLocked: false });
    // Neither the start times nor the reserved slots of the skipped class change.
    expect(
      db
        .people()
        .slice(4, 7)
        .map((person) => person.startTime),
    ).toEqual([null, null, null]);
    expect(db.state.vacancies).toContainEqual({ classId: 20, startTime: at(99) });
  });

  it('cannot compare classes whose course variants start to different controls', async () => {
    db.state.classes[0].courseVariants = [
      { course: { id: 99, courseControls: [{ controlCode: '77', type: 'CONTROL' }] } },
    ];
    const detail = await generateStartListRevision(asDb(db), auth, draw());
    expect(detail.classes.find((item) => item.classId === 10)?.firstControl).toBeNull();
  });

  it('reads a revision stored before several starts existed', async () => {
    const created = await generateStartListRevision(asDb(db), auth, draw());
    const row = db.state.revisions[0];
    const { starts: _starts, skippedClassIds: _skipped, ...config } = row.generation.config;
    row.generation.config = {
      ...config,
      corridors: config.corridors.map(({ maxPerStart: _limit, ...corridor }: Row) => corridor),
    };
    const detail = await getStartListRevision(asDb(db), auth, {
      eventId: 'e1',
      revision: created.revision,
    });
    expect(detail.startDefinitions).toEqual([]);
    expect(detail.skippedClassIds).toEqual([]);
    expect(detail.corridors.every((corridor) => corridor.maxPerStart === null)).toBe(true);
  });

  it('leaves out cancelled entries', async () => {
    db.people()[0].status = 'Cancelled';
    const detail = await generateStartListRevision(asDb(db), auth, draw());
    expect(timeOf(detail, 1)).toBeUndefined();
    expect(detail.assignmentCount).toBe(6);
  });

  it.each([
    [null, 'DATA_SOURCE_MISMATCH', 'NO_DATA_SOURCE'],
    ['QUICKEVENT', 'START_LIST_EXTERNAL', 'EXTERNAL_SOURCE'],
    ['MEOS', 'START_LIST_EXTERNAL', 'EXTERNAL_SOURCE'],
    ['IOF_XML', 'START_LIST_EXTERNAL', 'EXTERNAL_SOURCE'],
  ])('refuses data source %s', async (source, errorCode, blockedBy) => {
    db.state.event.dataSource = source;
    await expect(generateStartListRevision(asDb(db), auth, draw())).rejects.toMatchObject({
      statusCode: 409,
      errorCode,
    });
    expect(await getStartListSetup(asDb(db), auth, 'e1')).toMatchObject({
      canPublish: false,
      blockedBy,
    });
  });

  it.each([
    ['a start time exists', () => void (db.people()[0].startTime = at(0))],
    ['an IOF XML start list was uploaded', () => void (db.state.uploaded = true)],
  ])('refuses to draw when %s', async (_, change) => {
    change();
    await expect(generateStartListRevision(asDb(db), auth, draw())).rejects.toMatchObject({
      statusCode: 409,
      errorCode: 'START_LIST_EXTERNAL',
    });
    expect(db.state.revisions).toEqual([]);
    expect(await getStartListSetup(asDb(db), auth, 'e1')).toMatchObject({
      canPublish: false,
      blockedBy: 'EXTERNAL_START_LIST',
    });
  });

  it('draws again after its own publication and ignores times of other classes', async () => {
    db.people()[7].startTime = at(0);
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    await publishStartListRevision(asDb(db), auth, key(drawn));
    await expect(generateStartListRevision(asDb(db), auth, draw())).resolves.toMatchObject({
      revision: 2,
    });
  });

  it('refuses relays, team classes and classes without individual starts', async () => {
    await expect(
      generateStartListRevision(
        asDb(db),
        auth,
        draw({ classes: [{ ...draw().classes[0], classId: 30 }] }),
      ),
    ).rejects.toThrow(/Class 30 does not belong/);
    db.people()[0].teamId = 4;
    await expect(generateStartListRevision(asDb(db), auth, draw())).rejects.toThrow(/has teams/);
    db.state.event.discipline = 'RELAY';
    await expect(generateStartListRevision(asDb(db), auth, draw())).rejects.toThrow(/RELAY/);
  });

  it('lets the event ruleset win over the requested one', async () => {
    const chosen = await generateStartListRevision(
      asDb(db),
      auth,
      draw({ rulesetId: 'cz-ob', competitionLevel: 'CZ_ZB' }),
    );
    expect(chosen).toMatchObject({ rulesetId: 'cz-ob', competitionLevel: 'CZ_ZB' });
    Object.assign(db.state.event, { rulesetId: 'cz-ob', rulesetVersion: '2026.1' });
    await expect(
      generateStartListRevision(asDb(db), auth, draw({ rulesetId: 'recreational' })),
    ).rejects.toThrow(/event uses ruleset cz-ob/);
  });

  it('rejects malformed input before reading the event', async () => {
    await expect(
      generateStartListRevision(
        asDb(db),
        auth,
        draw({ classes: [draw().classes[0], draw().classes[0]], blockedRanges: [] }),
      ),
    ).rejects.toThrow(/Class 10 is listed more than once/);
    await expect(
      generateStartListRevision(asDb(db), auth, draw({ zeroTime: new Date(ZERO + 1) })),
    ).rejects.toThrow(/whole second/);
    expect(requireEventPermission).not.toHaveBeenCalled();
  });
});

describe('editing a revision', () => {
  it('swaps two starts and keeps the vacant slots', async () => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    const [one, two] = [timeOf(drawn, 1), timeOf(drawn, 2)];
    const swapped = await updateStartListRevision(asDb(db), auth, {
      ...key(drawn),
      changes: [
        { competitorId: 1, startTime: two },
        { competitorId: 2, startTime: one },
      ],
    });
    expect(timeOf(swapped, 1)).toEqual(two);
    expect(timeOf(swapped, 2)).toEqual(one);
    expect(swapped).toMatchObject({ status: 'VALIDATED', vacancyCount: 2 });
    expect(swapped.contentHash).not.toBe(drawn.contentHash);
  });

  it('turns a freed time into a vacant slot and takes a vacant one', async () => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    const freed = timeOf(drawn, 1);
    const vacant = drawn.vacancies[0].startTime;
    const moved = await updateStartListRevision(asDb(db), auth, {
      ...key(drawn),
      changes: [{ competitorId: 1, startTime: vacant }],
    });
    const times = moved.vacancies.map((slot) => slot.startTime.getTime());
    expect(times).toContain(freed?.getTime());
    expect(times).not.toContain(vacant.getTime());
    expect(moved.vacancyCount).toBe(2);
  });

  it('goes back to DRAFT when an edit breaks a rule', async () => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    const broken = await updateStartListRevision(asDb(db), auth, {
      ...key(drawn),
      changes: [{ competitorId: 1, startTime: null }],
    });
    expect(broken.status).toBe('DRAFT');
    expect(broken.violations).toContainEqual(
      expect.objectContaining({ code: 'START_MISSING_START_TIME', competitorIds: [1] }),
    );
  });

  it('moves the pin together with a pinned start', async () => {
    const drawn = await generateStartListRevision(
      asDb(db),
      auth,
      draw({ pinnedStarts: [{ competitorId: 1, startTime: at(0) }] }),
    );
    expect(timeOf(drawn, 1)).toEqual(at(0));
    const moved = await updateStartListRevision(asDb(db), auth, {
      ...key(drawn),
      changes: [{ competitorId: 1, startTime: drawn.vacancies[0].startTime }],
    });
    expect(moved.violations.map((item) => item.code)).not.toContain('START_FIXED_CHANGED');
    expect(moved.starts.find((start) => start.competitorId === 1)?.pinned).toBe(true);
  });

  it('refuses a stale content hash and an unknown competitor', async () => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    const changes = [{ competitorId: 1, startTime: at(60) }];
    await expect(
      updateStartListRevision(asDb(db), auth, { ...key(drawn), contentHash: 'old', changes }),
    ).rejects.toMatchObject({ errorCode: 'START_LIST_CHANGED' });
    await expect(
      updateStartListRevision(asDb(db), auth, {
        ...key(drawn),
        changes: [{ competitorId: 8, startTime: at(60) }],
      }),
    ).rejects.toThrow(/not in a class of this revision/);
  });

  it('shows changed entries and validates them again on request', async () => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    db.state.classes[0].competitors.push(competitor(9));
    const stale = await getStartListRevision(asDb(db), auth, { eventId: 'e1', revision: 1 });
    expect(stale).toMatchObject({ inputChanged: true, status: 'VALIDATED' });
    const checked = await revalidateStartListRevision(asDb(db), auth, {
      eventId: 'e1',
      revision: 1,
    });
    expect(checked).toMatchObject({ inputChanged: false, status: 'DRAFT' });
    expect(checked.unassigned).toEqual([
      expect.objectContaining({ competitorId: 9, classId: 10, lastname: 'Last9' }),
    ]);
    const fixed = await updateStartListRevision(asDb(db), auth, {
      ...key(drawn),
      changes: [{ competitorId: 9, startTime: drawn.vacancies[0].startTime }],
    });
    expect(fixed).toMatchObject({ status: 'VALIDATED', unassigned: [] });
  });
});

describe('publishing', () => {
  it('writes start times, vacant slots, protocol and audit', async () => {
    db.people()[1].status = 'Cancelled';
    db.people()[1].startTime = at(-3);
    const drawn = await generateStartListRevision(asDb(db), auth, draw({ firstBibNumber: 101 }));
    const published = await publishStartListRevision(asDb(db), auth, key(drawn));

    expect(published).toMatchObject({ status: 'PUBLISHED', publishedAt: expect.any(Date) });
    for (const start of drawn.starts) {
      const person = db.people().find((item) => item.id === start.competitorId);
      expect(person).toMatchObject({ startTime: start.startTime, bibNumber: start.bibNumber });
    }
    // The cancelled entry no longer blocks a slot; the free start class is untouched.
    expect(db.people()[1].startTime).toBeNull();
    expect(db.people().find((item) => item.id === 8)?.startTime).toBeNull();
    expect(db.state.vacancies).toEqual(
      drawn.vacancies.map((slot) => ({ classId: 10, startTime: slot.startTime })),
    );
    expect(db.state.protocol).toContainEqual({
      eventId: 'e1',
      competitorId: 1,
      origin: 'OFFICE',
      authorId: 1,
      type: 'start_time_change',
      previousValue: null,
      newValue: timeOf(drawn, 1)?.toISOString(),
    });
    expect(db.state.audit.at(-1)).toMatchObject({
      action: 'startlist.publish',
      details: { revision: 1, changedCompetitors: 7, vacancies: 2, replacedLocked: false },
    });
    expect(publishUpdatedClasses).toHaveBeenCalledWith([10, 20], expect.any(Function));
  });

  it('supersedes older revisions and refuses to publish an older draft', async () => {
    const first = await generateStartListRevision(asDb(db), auth, draw());
    const second = await generateStartListRevision(asDb(db), auth, draw({ seed: 'other' }));
    const third = await generateStartListRevision(asDb(db), auth, draw({ seed: 'third' }));
    await publishStartListRevision(asDb(db), auth, key(second));
    expect(db.state.revisions.map((row) => row.status)).toEqual([
      'SUPERSEDED',
      'PUBLISHED',
      'VALIDATED',
    ]);
    await expect(publishStartListRevision(asDb(db), auth, key(first))).rejects.toMatchObject({
      errorCode: 'START_LIST_IMMUTABLE',
    });
    await publishStartListRevision(asDb(db), auth, key(third));
    expect(db.state.revisions.map((row) => row.status)).toEqual([
      'SUPERSEDED',
      'SUPERSEDED',
      'PUBLISHED',
    ]);
  });

  it.each([
    [
      'START_LIST_BLOCKED',
      () => {
        db.state.classes[0].competitors.push(competitor(9));
      },
    ],
    ['START_LIST_EVENT_STARTED', () => void (db.people()[0].status = 'OK')],
    ['START_LIST_EVENT_STARTED', () => void db.state.punches.push({ competitorId: 1 })],
    ['START_LIST_RESERVATIONS', () => void (db.state.reservations = 1)],
    ['START_LIST_BIB_CONFLICT', () => void (db.people()[7].bibNumber = 101)],
    ['DATA_SOURCE_MISMATCH', () => void (db.state.event.dataSource = null)],
    ['START_LIST_EXTERNAL', () => void (db.people()[1].startTime = at(3))],
  ])('refuses with %s and writes nothing', async (code, change) => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw({ firstBibNumber: 101 }));
    change();
    await expect(publishStartListRevision(asDb(db), auth, key(drawn))).rejects.toMatchObject({
      statusCode: 409,
      errorCode: code,
    });
    expect(db.competitor.update).not.toHaveBeenCalled();
    expect(db.startSlotVacancy.deleteMany).not.toHaveBeenCalled();
    expect(db.state.revisions[0].status).toBe('VALIDATED');
    expect(publishUpdatedClasses).not.toHaveBeenCalled();
  });

  it('keeps the time of somebody who already started', async () => {
    const first = await generateStartListRevision(asDb(db), auth, draw());
    await publishStartListRevision(asDb(db), auth, key(first));
    const startTime = db.people()[0].startTime as Date;
    db.people()[0].status = 'OK';
    db.state.protocol = [];
    const drawn = await generateStartListRevision(
      asDb(db),
      auth,
      draw({ seed: 'other', pinnedStarts: [{ competitorId: 1, startTime }] }),
    );
    const published = await publishStartListRevision(asDb(db), auth, key(drawn));
    expect(published.status).toBe('PUBLISHED');
    expect(db.state.protocol.map((row) => row.competitorId)).not.toContain(1);
  });
});

describe('locking', () => {
  async function locked() {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    await publishStartListRevision(asDb(db), auth, key(drawn));
    return lockStartListRevision(asDb(db), auth, { eventId: 'e1', revision: 1 });
  }

  it('locks only a published revision and is repeatable', async () => {
    await generateStartListRevision(asDb(db), auth, draw());
    await expect(
      lockStartListRevision(asDb(db), auth, { eventId: 'e1', revision: 1 }),
    ).rejects.toMatchObject({ errorCode: 'START_LIST_NOT_PUBLISHED' });
    db = database();
    await locked();
    const again = await lockStartListRevision(asDb(db), auth, { eventId: 'e1', revision: 1 });
    expect(again.status).toBe('LOCKED');
    expect(db.state.audit.filter((row) => row.action === 'startlist.lock')).toHaveLength(1);
  });

  it('freezes start times of the drawn classes only', async () => {
    await assertStartTimeUnlocked(asDb(db) as never, 'e1', 10);
    await locked();
    await expect(assertStartTimeUnlocked(asDb(db) as never, 'e1', 10)).rejects.toMatchObject({
      errorCode: 'START_LIST_LOCKED',
    });
    await assertStartTimeUnlocked(asDb(db) as never, 'e1', 30);
  });

  it('is replaced only explicitly by somebody who may lock', async () => {
    await locked();
    const next = await generateStartListRevision(asDb(db), auth, draw({ seed: 'next' }));
    await expect(publishStartListRevision(asDb(db), auth, key(next))).rejects.toMatchObject({
      errorCode: 'START_LIST_LOCKED',
    });
    grant('startlist.read', 'startlist.publish');
    await expect(
      publishStartListRevision(asDb(db), auth, { ...key(next), replaceLocked: true }),
    ).rejects.toMatchObject({ statusCode: 403 });
    grant('startlist.read', 'startlist.publish', 'startlist.lock');
    await publishStartListRevision(asDb(db), auth, { ...key(next), replaceLocked: true });
    expect(db.state.revisions.map((row) => row.status)).toEqual(['SUPERSEDED', 'PUBLISHED']);
  });
});

describe('reading', () => {
  it('hides unpublished revisions from staff who only read', async () => {
    const drawn = await generateStartListRevision(asDb(db), auth, draw());
    grant('startlist.read');
    await expect(listStartListRevisions(asDb(db), auth, 'e1')).resolves.toEqual([]);
    await expect(
      getStartListRevision(asDb(db), auth, { eventId: 'e1', revision: 1 }),
    ).rejects.toMatchObject({ name: 'NotFoundError' });
    grant('startlist.read', 'startlist.publish');
    await publishStartListRevision(asDb(db), auth, key(drawn));
    grant('startlist.read');
    await expect(listStartListRevisions(asDb(db), auth, 'e1')).resolves.toHaveLength(1);
  });

  it('offers only classes with individual start times for the draw', async () => {
    db.people()[0].status = 'Cancelled';
    const setup = await getStartListSetup(asDb(db), auth, 'e1');
    expect(setup).toMatchObject({ canPublish: true, rulesetId: null });
    expect(setup.classes.map((item) => [item.className, item.competitorCount])).toEqual([
      ['H21', 3],
      ['D21', 3],
    ]);
  });
});
