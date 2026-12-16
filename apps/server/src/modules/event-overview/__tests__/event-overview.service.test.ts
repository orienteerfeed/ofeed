import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));

vi.mock('../../live-status/live-status.service.js', () => ({ deviceConnections: vi.fn() }));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { deviceConnections } from '../../live-status/live-status.service.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import { getEventOverview, type EventTaskKey } from '../event-overview.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };
type Row = Record<string, any>;

const raceClass = (overrides: Row = {}): Row => ({
  fee: new Prisma.Decimal(100),
  startMode: null,
  courseId: 1,
  _count: { courseVariants: 0 },
  ...overrides,
});

let event: Row | null;
let counts: {
  starters: number;
  timed: number;
  orders: number;
  open: number;
  payable: number;
  paid: number;
};
let revision: Row | null;
let upload: Row | null;
const db = {
  event: { findUnique: vi.fn(async () => event) },
  competitor: {
    count: vi.fn(async ({ where }: Row) => (where.startTime ? counts.timed : counts.starters)),
  },
  startListRevision: { findFirst: vi.fn(async () => revision) },
  eventImportState: { findFirst: vi.fn(async () => upload) },
  entry: {
    count: vi.fn(async ({ where }: Row) => {
      if (where.totalAmount) return where.paid ? counts.paid : counts.payable;
      return where.status ? counts.open : counts.orders;
    }),
  },
};
const overview = () => getEventOverview(db as unknown as AppPrismaClient, auth, 'e1');
const task = async (key: EventTaskKey) => (await overview()).tasks.find((item) => item.key === key);
const grant = (...permissions: string[]) =>
  vi
    .mocked(requireEventPermission)
    .mockResolvedValue({ permissions: new Set(['event.read', ...permissions]) } as never);

beforeEach(() => {
  vi.clearAllMocks();
  grant('entries.read', 'payments.read');
  vi.mocked(deviceConnections).mockResolvedValue([]);
  event = {
    id: 'e1',
    date: new Date('2026-12-20T09:00:00Z'),
    timezone: 'Europe/Prague',
    organizer: 'Club',
    location: 'Brno',
    countryId: 'CZ',
    dataSource: 'OFEED',
    defaultStartMode: 'StartList',
    published: true,
    entriesOpenAt: new Date('2026-11-20T09:00:00Z'),
    entriesCloseAt: new Date('2026-12-15T22:59:00Z'),
    resultsOfficialAt: null,
    resultsOfficialManuallySetAt: null,
    ofeedPaymentAvailable: false,
    bankAccountIban: null,
    bankAccountName: null,
    paymentMethods: [],
    classes: [raceClass()],
    _count: { members: 2 },
  };
  counts = { starters: 10, timed: 4, orders: 5, open: 2, payable: 5, paid: 3 };
  revision = null;
  upload = null;
});

describe('getEventOverview', () => {
  it('needs event.read and an existing event', async () => {
    await overview();
    expect(requireEventPermission).toHaveBeenCalledWith(db, auth, 'e1', 'event.read');
    event = null;
    await expect(overview()).rejects.toThrow('Event not found');
  });

  it('lists the milestones by time', async () => {
    event!.entriesOpenAt = null;
    const { milestones } = await overview();
    expect(milestones.map((item) => item.key)).toEqual(['ENTRIES_CLOSE', 'EVENT_START']);
  });

  it('reports progress and recommended deadlines', async () => {
    expect(await task('START_LIST')).toMatchObject({
      done: false,
      completed: 4,
      total: 10,
      dueAt: new Date('2026-12-18T09:00:00Z'),
    });
    expect(await task('ENTRY_ORDERS')).toMatchObject({
      done: false,
      completed: 3,
      total: 5,
      dueAt: new Date('2026-12-16T22:59:00Z'),
    });
    expect(await task('OUTSTANDING_PAYMENTS')).toMatchObject({ completed: 3, total: 5 });
    expect(await task('DETAILS')).toMatchObject({ done: true, dueAt: event!.entriesOpenAt });
  });

  it('finishes the start list by a published revision or by start times', async () => {
    revision = { id: 'r1' };
    expect((await task('START_LIST'))?.done).toBe(true);
    revision = null;
    counts.timed = 10;
    expect((await task('START_LIST'))?.done).toBe(true);
    counts = { ...counts, starters: 0, timed: 0 };
    expect((await task('START_LIST'))?.done).toBe(false);
  });

  it('says when another application makes the start list', async () => {
    expect(await task('START_LIST')).toMatchObject({ external: true });
    counts.timed = 0;
    expect(await task('START_LIST')).toMatchObject({ external: false });
    upload = { id: 1 };
    expect(await task('START_LIST')).toMatchObject({ external: true, done: false });
    revision = { id: 'r1' };
    expect(await task('START_LIST')).toMatchObject({ external: false, done: true });
    event!.dataSource = 'MEOS';
    expect(await task('START_LIST')).toMatchObject({ external: true });
  });

  it('leaves out what does not apply', async () => {
    event = {
      ...event,
      dataSource: 'QUICKEVENT',
      defaultStartMode: 'FreeStart',
      entriesOpenAt: null,
      entriesCloseAt: null,
    };
    counts = { ...counts, orders: 0, payable: 0 };
    expect((await overview()).tasks.map((item) => item.key)).toEqual([
      'DETAILS',
      'DATA_SOURCE',
      'CLASSES',
      'PUBLISH',
      'TEAM',
      'DEVICES',
      'OFFICIAL_RESULTS',
    ]);
    // Without an entry window the preparation is due two weeks before the race.
    expect((await task('CLASSES'))?.dueAt).toEqual(new Date('2026-12-06T09:00:00Z'));
  });

  it('hides orders and payments without the read permission', async () => {
    grant();
    const keys = (await overview()).tasks.map((item) => item.key);
    expect(keys).not.toContain('ENTRY_ORDERS');
    expect(keys).not.toContain('OUTSTANDING_PAYMENTS');
    expect(db.entry.count).not.toHaveBeenCalled();
  });

  it('counts courses by class, including course variants', async () => {
    event!.classes = [
      raceClass(),
      raceClass({ courseId: null, _count: { courseVariants: 2 } }),
      raceClass({ courseId: null }),
    ];
    expect(await task('COURSES')).toMatchObject({ done: false, completed: 2, total: 3 });
  });

  describe('device check', () => {
    const at = async (now: string) =>
      (
        await getEventOverview(db as unknown as AppPrismaClient, auth, 'e1', new Date(now))
      ).tasks.find((item) => item.key === 'DEVICES');
    const device = (status: 'online' | 'offline' | 'stopped', lastSeenAt: string | null) => ({
      status,
      lastSeenAt: lastSeenAt ? new Date(lastSeenAt) : null,
    });
    const devices = (...items: ReturnType<typeof device>[]) =>
      vi.mocked(deviceConnections).mockResolvedValue(items);

    it('is due half an hour before the start and optional without devices', async () => {
      expect(await at('2026-12-20T08:00:00Z')).toMatchObject({
        phase: 'BEFORE_EVENT',
        done: false,
        optional: true,
        total: 0,
        dueAt: new Date('2026-12-20T08:30:00Z'),
      });
    });

    it('is done only close to the start and when every device communicates', async () => {
      devices(device('online', '2026-12-19T09:00:00Z'));
      expect(await at('2026-12-19T09:00:00Z')).toMatchObject({
        done: false,
        optional: false,
        completed: 1,
        total: 1,
      });
      devices(device('online', '2026-12-20T07:00:00Z'));
      expect((await at('2026-12-20T07:00:00Z'))?.done).toBe(true);
      devices(device('online', '2026-12-20T08:29:00Z'), device('offline', '2026-12-20T08:00:00Z'));
      expect(await at('2026-12-20T08:29:00Z')).toMatchObject({
        done: false,
        completed: 1,
        total: 2,
      });
    });

    it('keeps the result after the start, when devices are switched off', async () => {
      devices(device('stopped', '2026-12-20T12:00:00Z'));
      expect((await at('2026-12-21T09:00:00Z'))?.done).toBe(true);
      devices(device('stopped', '2026-12-20T12:00:00Z'), device('stopped', null));
      expect(await at('2026-12-21T09:00:00Z')).toMatchObject({
        done: false,
        completed: 1,
        total: 2,
      });
    });
  });

  it('marks empty basics as open', async () => {
    event = { ...event, location: ' ', published: false, dataSource: null, _count: { members: 1 } };
    expect((await task('DETAILS'))?.done).toBe(false);
    expect((await task('PUBLISH'))?.done).toBe(false);
    expect(await task('DATA_SOURCE')).toMatchObject({ done: false, optional: true });
    expect(await task('TEAM')).toMatchObject({ done: false, optional: true });
  });
});
