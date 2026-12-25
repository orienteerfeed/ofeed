import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({
  requireEventPermission: vi.fn(),
}));
vi.mock('../../registration/registration.service.js', () => ({
  ensureClubsSynchronized: vi.fn().mockResolvedValue(false),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { AuthzError, type AuthzAuthContext } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import {
  applyExternalSync,
  listExternalSyncRuns,
  previewExternalSync,
  SyncPlanChangedError,
} from '../external-sync.service.js';
import type { OrisClassRecord, OrisCompetitorRecord, OrisEventSnapshot } from '../oris.provider.js';

const auth: AuthzAuthContext = { isAuthenticated: true, type: 'jwt', userId: 7 };

interface ClassRow {
  id: number;
  eventId: string;
  name: string;
  externalId: string | null;
  length: number | null;
  climb: number | null;
  controlsCount: number | null;
  fee: { toNumber: () => number } | null;
  minAge: number | null;
  maxAge: number | null;
  sex: string;
}
interface CompetitorRow {
  id: number;
  classId: number;
  firstname: string;
  lastname: string;
  registration: string;
  card: number | null;
  license: string | null;
  nationality: string | null;
  organisationId: number | null;
  startTime: Date | null;
  status: string;
}
interface LinkRow {
  eventId: string;
  provider: string;
  entityType: string;
  externalId: string;
  localId: string;
  baseline: unknown;
  lastSyncedAt: Date;
  archivedAt: Date | null;
}
interface OrganisationRow {
  id: number;
  eventId: string;
  name: string;
  shortName: string | null;
  externalId: string | null;
  nationality: string | null;
}
type LinkWhere = {
  eventId_provider_entityType_externalId: Pick<
    LinkRow,
    'eventId' | 'provider' | 'entityType' | 'externalId'
  >;
};

const fee = (value: number) => ({ toNumber: () => value });
const classRow = (row: Partial<ClassRow> & Pick<ClassRow, 'id' | 'name'>): ClassRow => ({
  eventId: 'e1',
  externalId: null,
  length: null,
  climb: null,
  controlsCount: null,
  fee: null,
  minAge: null,
  maxAge: null,
  sex: 'B',
  ...row,
});

/** In-memory stand-in for the Prisma calls the service makes. */
function fakeDb(initial: { readoutFor?: number[] } = {}) {
  const state = {
    event: {
      id: 'e1',
      externalSource: 'ORIS',
      externalEventId: '2077',
      dataSource: 'ORIS' as string | null,
      name: 'Local name',
      organizer: null as string | null,
      location: 'Brno',
      latitude: null as number | null,
      longitude: null as number | null,
      ranking: false,
      coefRanking: null as number | null,
      date: new Date('2026-05-17T06:00:00Z'),
      timezone: 'Europe/Prague',
    },
    classes: [classRow({ id: 10, name: 'D21' })],
    competitors: [] as CompetitorRow[],
    organisations: [] as OrganisationRow[],
    clubs: [{ source: 'ORIS', externalId: '205', abbr: 'ABC', name: 'Klub ABC' }],
    links: [] as LinkRow[],
    protocols: [] as {
      competitorId: number;
      type: string;
      previousValue: string | null;
      newValue: string;
    }[],
    runs: [] as Record<string, unknown>[],
    nextId: 100,
  };
  const findLink = ({ eventId_provider_entityType_externalId: key }: LinkWhere) =>
    state.links.find(
      (link) =>
        link.eventId === key.eventId &&
        link.provider === key.provider &&
        link.entityType === key.entityType &&
        link.externalId === key.externalId,
    );
  const db = {
    state,
    event: {
      findUnique: vi.fn(async () => state.event),
      findUniqueOrThrow: vi.fn(async () => state.event),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.event, data);
      }),
    },
    class: {
      findMany: vi.fn(async ({ where }: { where: { externalId?: unknown } }) =>
        where.externalId ? state.classes.filter((row) => row.externalId !== null) : state.classes,
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = classRow({
          ...(data as Partial<ClassRow>),
          id: state.nextId++,
          name: data.name as string,
          fee: typeof data.fee === 'number' ? fee(data.fee) : null,
        });
        state.classes.push(row);
        return { id: row.id };
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: number }; data: Record<string, unknown> }) => {
          const row = state.classes.find((item) => item.id === where.id)!;
          Object.assign(row, data, typeof data.fee === 'number' ? { fee: fee(data.fee) } : {});
        },
      ),
    },
    club: {
      findMany: vi.fn(async ({ where }: { where: { externalId: { in: string[] } } }) =>
        state.clubs.filter((club) => where.externalId.in.includes(club.externalId)),
      ),
    },
    organisation: {
      findFirst: vi.fn(
        async ({ where }: { where: { shortName?: string; externalId?: string } }) =>
          state.organisations.find(
            (row) =>
              (where.shortName !== undefined && row.shortName === where.shortName) ||
              (where.externalId !== undefined && row.externalId === where.externalId),
          ) ?? null,
      ),
      findUnique: vi.fn(async () => null),
      upsert: vi.fn(async ({ create }: { create: Omit<OrganisationRow, 'id'> }) => {
        const existing = state.organisations.find((row) => row.name === create.name);
        if (existing) return existing;
        const row: OrganisationRow = {
          id: state.nextId++,
          externalId: null,
          nationality: null,
          shortName: null,
          ...create,
        };
        state.organisations.push(row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: number }; data: Partial<OrganisationRow> }) => {
          Object.assign(state.organisations.find((row) => row.id === where.id)!, data);
        },
      ),
    },
    externalRecordLink: {
      findUnique: vi.fn(async ({ where }: { where: LinkWhere }) => findLink(where) ?? null),
      findMany: vi.fn(async ({ where }: { where: { entityType: string } }) =>
        state.links.filter((link) => link.entityType === where.entityType),
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: LinkWhere;
          create: LinkRow;
          update: Partial<LinkRow>;
        }) => {
          const existing = findLink(where);
          if (existing) Object.assign(existing, update);
          else state.links.push({ archivedAt: null, ...create });
        },
      ),
      update: vi.fn(async ({ where, data }: { where: LinkWhere; data: Partial<LinkRow> }) => {
        const existing = findLink(where);
        if (!existing) throw new Error('link not found');
        Object.assign(existing, data);
      }),
    },
    competitor: {
      findMany: vi.fn(async ({ where }: { where: { id?: { in: number[] } } }) =>
        state.competitors
          // Without an id filter: all competitors of the event (one event here).
          .filter((row) => !where.id || where.id.in.includes(row.id))
          .map((row) => ({
            ...row,
            organisation: state.organisations.find((org) => org.id === row.organisationId) ?? null,
          })),
      ),
      findUnique: vi.fn(
        async ({ where }: { where: { id: number } }) =>
          state.competitors.find((row) => row.id === where.id) ?? null,
      ),
      create: vi.fn(
        async ({ data }: { data: Omit<CompetitorRow, 'id' | 'startTime' | 'status'> }) => {
          const row = { id: state.nextId++, startTime: null, status: 'Inactive', ...data };
          state.competitors.push(row);
          return { id: row.id };
        },
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: number }; data: Partial<CompetitorRow> }) => {
          Object.assign(state.competitors.find((row) => row.id === where.id)!, data);
        },
      ),
    },
    cardReadout: {
      groupBy: vi.fn(async () =>
        (initial.readoutFor ?? []).map((competitorId) => ({ competitorId })),
      ),
    },
    resultDecision: { groupBy: vi.fn(async () => []) },
    punch: { groupBy: vi.fn(async () => []) },
    entryItem: { findMany: vi.fn(async () => []) },
    protocol: {
      createMany: vi.fn(async ({ data }: { data: typeof state.protocols }) => {
        state.protocols.push(...data);
      }),
    },
    externalSyncRun: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const run = { id: `run-${state.runs.length + 1}`, finishedAt: null, ...data };
        state.runs.push(run);
        return { id: run.id };
      }),
      findMany: vi.fn(async () => [...state.runs].reverse()),
    },
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn(),
  };
  // Snapshot/restore emulates rollback when the callback throws.
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => unknown) => {
    const saved = {
      event: { ...state.event },
      classes: state.classes.map((row) => ({ ...row })),
      competitors: state.competitors.map((row) => ({ ...row })),
      links: state.links.map((row) => ({ ...row })),
      protocols: [...state.protocols],
      runs: [...state.runs],
      organisations: state.organisations.map((row) => ({ ...row })),
    };
    try {
      return await operation(db);
    } catch (cause) {
      Object.assign(state, saved);
      throw cause;
    }
  });
  return db;
}

const orisRecord = (
  id: string,
  fields: Partial<OrisCompetitorRecord['fields']> = {},
  clubExternalId: string | null = '205',
): OrisCompetitorRecord => ({
  externalId: id,
  clubExternalId,
  fields: {
    firstname: 'Jana',
    lastname: 'Testová',
    registration: 'ABC1234',
    card: 8_001_234,
    classExternalId: '501',
    license: 'B',
    nationality: 'CZE',
    ...fields,
  },
});

const orisClass = (
  id: string,
  name: string,
  fields: Partial<OrisClassRecord['fields']> = {},
): OrisClassRecord => ({
  externalId: id,
  fields: {
    name,
    length: 4500,
    climb: 120,
    controlsCount: 14,
    fee: 250,
    minAge: 21,
    maxAge: null,
    sex: 'F',
    ...fields,
  },
});

const snapshot = (
  competitors: OrisCompetitorRecord[],
  classes: OrisClassRecord[] = [orisClass('501', 'D21'), orisClass('502', 'H21', { sex: 'M' })],
): OrisEventSnapshot => ({
  event: {
    externalId: '2077',
    name: 'Oblastní mistrovství',
    organizer: 'Klub ABC',
    location: 'Brno',
    latitude: 49.78,
    longitude: 18.26,
    ranking: true,
    coefRanking: 1.02,
    date: '2026-05-17',
    startTime: '10:00',
  },
  classes,
  competitors,
});

const asDb = (db: ReturnType<typeof fakeDb>) => db as unknown as AppPrismaClient;
type Mode = 'CREATE_ONLY' | 'CREATE_AND_UPDATE' | 'CREATE_AND_ARCHIVE' | 'FULL';
const deps = (data: OrisEventSnapshot) => ({
  fetchSnapshot: vi.fn(async () => data),
  refreshClubs: vi.fn(async () => false),
  now: () => new Date('2026-12-14T10:00:00Z'),
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({ userId: 7, organizationId: null } as never);
});

async function previewAndApply(
  db: ReturnType<typeof fakeDb>,
  data: OrisEventSnapshot,
  mode: Mode = 'FULL',
  resolutions: unknown[] = [],
) {
  const preview = await previewExternalSync(
    asDb(db),
    auth,
    'e1',
    { provider: 'ORIS', mode, resolutions },
    deps(data),
  );
  const result = await applyExternalSync(
    asDb(db),
    auth,
    'e1',
    { provider: 'ORIS', mode, resolutions, planHash: preview.planHash },
    deps(data),
  );
  return { preview, result };
}

describe('ORIS synchronization', () => {
  it('creates missing classes from ORIS and fills empty fields of a matched class', async () => {
    const db = fakeDb();
    const { preview, result } = await previewAndApply(
      db,
      snapshot([orisRecord('1'), orisRecord('2', { classExternalId: '502', firstname: 'Petr' })]),
    );
    expect(requireEventPermission).toHaveBeenCalledWith(
      expect.anything(),
      auth,
      'e1',
      'event.integrations.manage',
    );
    expect(preview.classes).toEqual([
      { externalId: '501', name: 'D21', classId: 10, matchedBy: 'NAME' },
      { externalId: '502', name: 'H21', classId: null, matchedBy: null },
    ]);
    // D21 existed without details: ORIS fills them without conflicts.
    expect(preview.classPlan.summary).toMatchObject({ create: 1, update: 1, conflict: 0 });
    expect(preview.blocked).toEqual([]);
    expect(result.summary).toMatchObject({ create: 2, classCreate: 1, classUpdate: 1 });
    const [d21, h21] = db.state.classes;
    expect(d21).toMatchObject({ id: 10, name: 'D21', length: 4500, climb: 120, sex: 'F' });
    expect(d21!.fee?.toNumber()).toBe(250);
    expect(h21).toMatchObject({ name: 'H21', externalId: '502', length: 4500, sex: 'M' });
    expect(db.state.competitors).toEqual([
      expect.objectContaining({ classId: 10, firstname: 'Jana', nationality: 'CZE' }),
      expect.objectContaining({ classId: h21!.id, firstname: 'Petr' }),
    ]);
    // Club from the ORIS club directory.
    expect(db.state.organisations).toEqual([
      expect.objectContaining({ name: 'Klub ABC', shortName: 'ABC' }),
    ]);
    expect(db.state.competitors[0]!.organisationId).toBe(db.state.organisations[0]!.id);
    expect(db.state.protocols.map((entry) => entry.type)).toEqual([
      'competitor_create',
      'competitor_create',
    ]);
    expect(db.state.runs[0]).toMatchObject({ status: 'APPLIED', mode: 'FULL', requestedById: 7 });
  });

  it('updates event details from ORIS; real differences need a decision', async () => {
    const db = fakeDb();
    const { preview } = await previewAndApply(db, snapshot([orisRecord('1')]));
    // Name and start time differ and there is no baseline yet: conflicts.
    expect(preview.eventPlan.conflicts[0]?.conflicts.map((item) => item.field)).toEqual([
      'name',
      'startsAt',
    ]);
    // Empty local fields were filled.
    expect(db.state.event).toMatchObject({
      name: 'Local name',
      organizer: 'Klub ABC',
      latitude: 49.78,
      ranking: true,
      coefRanking: 1.02,
    });

    // Take the ORIS values; 10:00 Prague summer time is 08:00 UTC.
    await previewAndApply(db, snapshot([orisRecord('1')]), 'FULL', [
      { entity: 'EVENT', externalId: '2077', field: 'name', choose: 'INCOMING' },
      { entity: 'EVENT', externalId: '2077', field: 'startsAt', choose: 'INCOMING' },
    ]);
    expect(db.state.event.name).toBe('Oblastní mistrovství');
    expect(db.state.event.date.toISOString()).toBe('2026-05-17T08:00:00.000Z');
  });

  it('is idempotent: a repeated synchronization changes nothing', async () => {
    const db = fakeDb();
    const data = snapshot([orisRecord('1')]);
    await previewAndApply(db, data);
    const before = structuredClone({
      competitors: db.state.competitors,
      organisations: db.state.organisations,
    });
    const { preview, result } = await previewAndApply(db, data);
    expect(result.summary).toMatchObject({
      create: 0,
      update: 0,
      archive: 0,
      conflict: 0,
      unchanged: 1,
      classCreate: 0,
      classUpdate: 0,
    });
    expect(preview.classPlan.summary.unchanged).toBe(2);
    expect({ competitors: db.state.competitors, organisations: db.state.organisations }).toEqual(
      before,
    );
    expect(result.touchedCompetitorIds).toEqual([]);
  });

  it('keeps local class edits and takes ORIS changes on untouched fields', async () => {
    const db = fakeDb();
    await previewAndApply(db, snapshot([]));
    db.state.classes[0]!.length = 4700; // organizer correction
    const { preview } = await previewAndApply(
      db,
      snapshot(
        [],
        [orisClass('501', 'D21', { controlsCount: 15 }), orisClass('502', 'H21', { sex: 'M' })],
      ),
    );
    expect(preview.classPlan.summary).toMatchObject({ update: 1, conflict: 0 });
    expect(db.state.classes[0]).toMatchObject({ length: 4700, controlsCount: 15 });
  });

  it('moves a competitor to another class without duplicating and keeps local edits', async () => {
    const db = fakeDb();
    await previewAndApply(db, snapshot([orisRecord('1')]));
    db.state.competitors[0]!.card = 9_000_001; // changed by the race office
    const { result } = await previewAndApply(
      db,
      snapshot([orisRecord('1', { classExternalId: '502' })]),
    );
    expect(result.summary).toMatchObject({ create: 0, update: 1 });
    expect(db.state.competitors).toHaveLength(1);
    const h21 = db.state.classes.find((row) => row.name === 'H21')!;
    expect(db.state.competitors[0]).toMatchObject({ classId: h21.id, card: 9_000_001 });
    expect(db.state.protocols.at(-1)).toMatchObject({
      type: 'class_change',
      previousValue: 'ORIS:501',
      newValue: 'ORIS:502',
    });
  });

  it('links an existing OFeed competitor instead of creating a duplicate', async () => {
    const db = fakeDb();
    // Entered in OFeed before the event was synchronized with ORIS.
    db.state.competitors.push({
      id: 50,
      classId: 10,
      firstname: 'Jana',
      lastname: 'Testová',
      registration: 'abc1234',
      card: null,
      license: null,
      nationality: null,
      organisationId: null,
      startTime: null,
      status: 'Inactive',
    });
    const data = snapshot([orisRecord('1'), orisRecord('2', { registration: 'XYZ5678' })]);
    const { preview, result } = await previewAndApply(db, data);
    expect(preview.matched).toEqual([
      { externalId: '1', competitorId: 50, matchedBy: 'REGISTRATION' },
    ]);
    expect(preview.plan.creates.map((item) => item.externalId)).toEqual(['2']);
    // Empty local fields are filled; the differing registration spelling is a conflict.
    expect(preview.plan.conflicts).toEqual([
      expect.objectContaining({
        localId: 50,
        conflicts: [expect.objectContaining({ field: 'registration' })],
      }),
    ]);
    expect(result.summary).toMatchObject({ create: 1, update: 1 });
    expect(db.state.competitors).toHaveLength(2);
    expect(db.state.competitors[0]).toMatchObject({ id: 50, card: 8_001_234, license: 'B' });
    const competitorLinks = db.state.links.filter((link) => link.entityType === 'COMPETITOR');
    expect(competitorLinks).toHaveLength(2);
    expect(competitorLinks).toContainEqual(
      expect.objectContaining({ externalId: '1', localId: '50' }),
    );
    // The open conflict stays: the baseline keeps the field empty.
    expect(competitorLinks.find((link) => link.externalId === '1')?.baseline).toMatchObject({
      registration: null,
    });

    // Linked now: the next preview neither matches nor creates it again.
    const { preview: next } = await previewAndApply(db, data);
    expect(next.matched).toEqual([]);
    expect(next.plan.creates).toEqual([]);
  });

  it('links a matched competitor that still has open conflicts', async () => {
    const db = fakeDb();
    db.state.competitors.push({
      id: 50,
      classId: 10,
      firstname: 'Jana',
      lastname: 'Testová',
      registration: 'ABC1234',
      card: 1,
      license: 'A',
      nationality: 'SVK',
      organisationId: null,
      startTime: null,
      status: 'Inactive',
    });
    const { result } = await previewAndApply(db, snapshot([orisRecord('1', {}, null)]));
    // Card, license and nationality differ: one record with open conflicts.
    expect(result.summary).toMatchObject({ create: 0, conflict: 1 });
    expect(db.state.competitors).toHaveLength(1);
    expect(db.state.links).toContainEqual(
      expect.objectContaining({ entityType: 'COMPETITOR', externalId: '1', localId: '50' }),
    );
  });

  it('creates nothing for an ORIS entry several OFeed competitors could be', async () => {
    const db = fakeDb();
    for (const id of [50, 51]) {
      db.state.competitors.push({
        id,
        classId: 10,
        firstname: 'Jana',
        lastname: 'Testová',
        registration: '',
        card: null,
        license: null,
        nationality: null,
        organisationId: null,
        startTime: null,
        status: 'Inactive',
      });
    }
    const { preview, result } = await previewAndApply(
      db,
      snapshot([orisRecord('1', { registration: '' })]),
    );
    expect(preview.matched).toEqual([]);
    expect(preview.blocked).toEqual([
      { externalId: '1', reason: 'AMBIGUOUS_MATCH', candidates: 2 },
    ]);
    expect(result.summary).toMatchObject({ create: 0, blocked: 1 });
    expect(db.state.competitors).toHaveLength(2);
  });

  it('falls back to the registration prefix when the club is not in the directory', async () => {
    const db = fakeDb();
    await previewAndApply(db, snapshot([orisRecord('1', { registration: 'XYZ9901' }, '999')]));
    expect(db.state.organisations).toEqual([
      expect.objectContaining({ name: 'XYZ', shortName: 'XYZ' }),
    ]);
  });

  it('archives withdrawn entries as DidNotEnter unless protected, and restores returns', async () => {
    const db = fakeDb();
    await previewAndApply(db, snapshot([orisRecord('1'), orisRecord('2'), orisRecord('3')]));
    const [, second, third] = db.state.competitors;
    db.cardReadout.groupBy.mockResolvedValue([{ competitorId: second!.id }] as never);
    const { preview, result } = await previewAndApply(db, snapshot([orisRecord('1')]));
    expect(preview.plan.blockedArchives).toEqual([
      { localId: second!.id, externalId: '2', reason: 'PROTECTED', protections: ['READOUTS'] },
    ]);
    expect(result.summary).toMatchObject({ archive: 1, blockedArchive: 1 });
    const status = (id: number) => db.state.competitors.find((row) => row.id === id)?.status;
    expect(status(third!.id)).toBe('DidNotEnter');
    expect(status(second!.id)).toBe('Inactive');

    const { result: restored } = await previewAndApply(
      db,
      snapshot([orisRecord('1'), orisRecord('2'), orisRecord('3')]),
    );
    expect(restored.summary.update).toBe(1);
    expect(status(third!.id)).toBe('Inactive');
  });

  it('does not override a status the race office set after archival', async () => {
    const db = fakeDb();
    await previewAndApply(db, snapshot([orisRecord('1'), orisRecord('2')]));
    await previewAndApply(db, snapshot([orisRecord('1')]));
    const second = db.state.competitors[1]!;
    second.status = 'NotCompeting';
    await previewAndApply(db, snapshot([orisRecord('1'), orisRecord('2')]));
    expect(second.status).toBe('NotCompeting');
    expect(db.state.links.find((link) => link.externalId === '2')?.archivedAt).toBeNull();
  });

  it('never changes existing records in CREATE_ONLY mode', async () => {
    const db = fakeDb();
    const { preview } = await previewAndApply(db, snapshot([orisRecord('1')]), 'CREATE_ONLY');
    expect(preview.classPlan.skipped).toHaveLength(1);
    expect(db.state.classes[0]).toMatchObject({ length: null });
    expect(db.state.event.organizer).toBeNull();
    expect(db.state.classes).toHaveLength(2);
    expect(db.state.competitors).toHaveLength(1);
  });

  it('applies nothing when the data changed since the preview', async () => {
    const db = fakeDb();
    const preview = await previewExternalSync(
      asDb(db),
      auth,
      'e1',
      { provider: 'ORIS', mode: 'FULL' },
      deps(snapshot([orisRecord('1')])),
    );
    await expect(
      applyExternalSync(
        asDb(db),
        auth,
        'e1',
        { provider: 'ORIS', mode: 'FULL', planHash: preview.planHash },
        deps(snapshot([orisRecord('1'), orisRecord('9')])),
      ),
    ).rejects.toBeInstanceOf(SyncPlanChangedError);
    expect(db.state.competitors).toEqual([]);
    expect(db.state.classes).toHaveLength(1);
    expect(db.state.event.organizer).toBeNull();
    expect(db.state.runs).toEqual([]);
  });

  it('continues when the club directory refresh fails', async () => {
    const db = fakeDb();
    const preview = await previewExternalSync(
      asDb(db),
      auth,
      'e1',
      { provider: 'ORIS', mode: 'FULL' },
      {
        fetchSnapshot: async () => snapshot([orisRecord('1')]),
        refreshClubs: async () => {
          throw new Error('ORIS down');
        },
      },
    );
    expect(preview.clubs).toEqual({ ABC: 'Klub ABC' });
  });

  it('refuses events not linked to ORIS, invalid bodies and missing permissions', async () => {
    const db = fakeDb();
    db.state.event.externalSource = 'EVENTOR';
    await expect(
      previewExternalSync(
        asDb(db),
        auth,
        'e1',
        { provider: 'ORIS', mode: 'FULL' },
        { fetchSnapshot: vi.fn(), refreshClubs: vi.fn() },
      ),
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      previewExternalSync(asDb(fakeDb()), auth, 'e1', { provider: 'ORIS', mode: 'ALL' }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    vi.mocked(requireEventPermission).mockRejectedValueOnce(new AuthzError('Not authorized', 403));
    await expect(listExternalSyncRuns(asDb(fakeDb()), auth, 'e1')).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('synchronizes only events whose data source is ORIS (ADR 0022)', async () => {
    for (const dataSource of [null, 'QUICKEVENT']) {
      const db = fakeDb();
      db.state.event.dataSource = dataSource;
      const fetchSnapshot = vi.fn();
      await expect(
        previewExternalSync(
          asDb(db),
          auth,
          'e1',
          { provider: 'ORIS', mode: 'FULL' },
          { fetchSnapshot, refreshClubs: vi.fn() },
        ),
      ).rejects.toMatchObject({ statusCode: 409, errorCode: 'DATA_SOURCE_MISMATCH' });
      expect(fetchSnapshot).not.toHaveBeenCalled();
    }
  });
});
