import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../access.service.js', () => ({
  requireEventPermission: vi.fn(),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { AuthzError } from '../../../utils/authz.js';
import { requireEventPermission } from '../access.service.js';
import {
  applyEventDataSource,
  getEventDataSourceSettings,
  setEventDataSource,
} from '../event-data-source.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };

type Source = 'OFEED' | 'ORIS' | 'QUICKEVENT' | 'MEOS' | 'IOF_XML';
interface State {
  event: {
    id: string;
    dataSource: Source | null;
    externalSource: string | null;
    externalEventId: string | null;
  };
  orisLinks: number;
  iof: { creator: string | null }[];
  meosUploads: number;
}

function database(overrides: Partial<State> = {}) {
  const state: State = {
    event: { id: 'e1', dataSource: null, externalSource: 'ORIS', externalEventId: '10418' },
    orisLinks: 0,
    iof: [],
    meosUploads: 0,
    ...overrides,
  };
  const db = {
    state,
    $transaction: vi.fn(),
    $queryRaw: vi.fn(async () => []),
    auditLog: { create: vi.fn() },
    event: {
      findUniqueOrThrow: vi.fn(async () => ({ ...state.event })),
      update: vi.fn(async ({ data }: { data: { dataSource: Source | null } }) => {
        state.event.dataSource = data.dataSource;
        return { ...state.event };
      }),
    },
    eventIntegration: { deleteMany: vi.fn() },
    externalRecordLink: { count: vi.fn(async () => state.orisLinks) },
    eventImportState: {
      findMany: vi.fn(async () => state.iof),
      count: vi.fn(async () => state.meosUploads),
    },
  };
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => unknown) =>
    operation(db),
  );
  return db;
}

const asDb = (db: ReturnType<typeof database>) => db as unknown as AppPrismaClient;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({
    userId: 1,
    organizationId: null,
  } as never);
});

describe('event data source', () => {
  it('suggests the system the event already holds data from', async () => {
    const db = database({ iof: [{ creator: 'QuickEvent 3.4' }] });
    await expect(getEventDataSourceSettings(asDb(db), auth, 'e1')).resolves.toEqual({
      eventId: 'e1',
      source: null,
      detected: ['QUICKEVENT'],
      suggested: 'QUICKEVENT',
      orisLinked: true,
      // ORIS and MeOS could not keep the QuickEvent data in sync.
      allowed: ['QUICKEVENT', 'IOF_XML'],
    });
    expect(requireEventPermission).toHaveBeenCalledWith(
      expect.anything(),
      auth,
      'e1',
      'event.read',
    );
    // Only start and result lists count; course data have their own lock.
    expect(db.eventImportState.findMany).toHaveBeenCalledWith({
      where: {
        eventId: 'e1',
        sourceType: 'IOF_XML',
        payloadType: { in: ['StartList', 'ResultList'] },
      },
      select: { creator: true },
    });
  });

  it('sets the source with an audit record', async () => {
    const db = database({ iof: [{ creator: 'QuickEvent' }] });
    const settings = await setEventDataSource(asDb(db), auth, {
      eventId: 'e1',
      source: 'QUICKEVENT',
    });
    expect(requireEventPermission).toHaveBeenCalledWith(
      expect.anything(),
      auth,
      'e1',
      'event.integrations.manage',
    );
    expect(settings).toMatchObject({ source: 'QUICKEVENT', suggested: null });
    expect(db.$queryRaw).toHaveBeenCalledOnce();
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'event.data_source',
        details: { from: null, to: 'QUICKEVENT' },
      }),
    });
  });

  it('deletes live results integrations when timing software takes over', async () => {
    const db = database();
    await setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'OFEED' });
    await setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'ORIS' });
    expect(db.eventIntegration.deleteMany).not.toHaveBeenCalled();
    await setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'MEOS' });
    expect(db.eventIntegration.deleteMany).toHaveBeenCalledWith({ where: { eventId: 'e1' } });
  });

  it('refuses a source that could not keep the existing data in sync', async () => {
    const db = database({ orisLinks: 34 });
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'QUICKEVENT' }),
    ).rejects.toMatchObject({ statusCode: 409, errorCode: 'DATA_SOURCE_LOCKED' });
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: null }),
    ).resolves.toMatchObject({ source: null });
    expect(db.event.update).not.toHaveBeenCalled();

    await setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'ORIS' });
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: null }),
    ).rejects.toMatchObject({ errorCode: 'DATA_SOURCE_LOCKED' });
    expect(db.state.event.dataSource).toBe('ORIS');
  });

  it('requires an ORIS link for source ORIS and validates the input', async () => {
    const db = database({
      event: { id: 'e1', dataSource: null, externalSource: null, externalEventId: null },
    });
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'ORIS' }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'EVENTOR' }),
    ).rejects.toMatchObject({ name: 'ValidationError' });
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'OFEED' }),
    ).resolves.toMatchObject({ source: 'OFEED', orisLinked: false });
  });

  it('requires event.integrations.manage to change the source', async () => {
    vi.mocked(requireEventPermission).mockRejectedValueOnce(new AuthzError('Not authorized', 403));
    const db = database();
    await expect(
      setEventDataSource(asDb(db), auth, { eventId: 'e1', source: 'OFEED' }),
    ).rejects.toMatchObject({ statusCode: 403 });
    expect(db.event.update).not.toHaveBeenCalled();
  });
});

describe('applyEventDataSource (event creation)', () => {
  const tx = (db: ReturnType<typeof database>) =>
    db as unknown as Parameters<typeof applyEventDataSource>[0];

  it('sets the source of a new event in the caller transaction and audits it', async () => {
    const db = database({
      event: { id: 'e1', dataSource: null, externalSource: null, externalEventId: null },
    });
    const settings = await applyEventDataSource(
      tx(db),
      { userId: 7, organizationId: null },
      'e1',
      'MEOS',
    );
    expect(settings.source).toBe('MEOS');
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 7,
        action: 'event.data_source',
        details: { from: null, to: 'MEOS' },
      }),
    });
    // MeOS publishes its own results, so no live results integration is kept.
    expect(db.eventIntegration.deleteMany).toHaveBeenCalledWith({ where: { eventId: 'e1' } });
  });

  it('refuses ORIS for an event without an ORIS link', async () => {
    const db = database({
      event: { id: 'e1', dataSource: null, externalSource: 'EVENTOR', externalEventId: '9' },
    });
    await expect(
      applyEventDataSource(tx(db), { userId: 7, organizationId: null }, 'e1', 'ORIS'),
    ).rejects.toThrow(/Link the event to an ORIS event/);
    expect(db.event.update).not.toHaveBeenCalled();
  });

  it('accepts ORIS for an ORIS-linked event', async () => {
    const db = database();
    const settings = await applyEventDataSource(
      tx(db),
      { userId: 7, organizationId: null },
      'e1',
      'ORIS',
    );
    expect(settings.source).toBe('ORIS');
    expect(db.eventIntegration.deleteMany).not.toHaveBeenCalled();
  });
});
