import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppBindings } from '../../../types/index.js';

const mocks = vi.hoisted(() => {
  const stored = new Map<string, Record<string, unknown>>();
  const tx = {
    event: { create: vi.fn() },
    eventMember: { upsert: vi.fn(async () => ({ id: 'member-1' })) },
    eventMemberRole: { findFirst: vi.fn(async () => null), create: vi.fn() },
    eventOwnershipReview: { updateMany: vi.fn(async () => ({ count: 0 })) },
    idempotencyResponse: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        if (stored.has(data.id as string)) {
          throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        }
        stored.set(data.id as string, data);
        return data;
      }),
    },
  };
  const db = {
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)),
    currency: { findUnique: vi.fn() },
    idempotencyResponse: {
      findFirst: vi.fn(
        async ({ where }: { where: { id: string } }) => stored.get(where.id) ?? null,
      ),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    eventExternalResultsSyncState: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(async () => ({})),
    },
  };
  return { stored, tx, db, applySource: vi.fn() };
});

vi.mock('../../../utils/context.js', () => ({ default: mocks.db }));
vi.mock('../../organizer/event-data-source.service.js', () => ({
  applyEventDataSource: mocks.applySource,
}));

import { ValidationError } from '../../../exceptions/index.js';
import { registerSecureEventRoutes } from '../event.secure.handlers.js';

function app(auth: Record<string, unknown> = { isAuthenticated: true, type: 'jwt', userId: 7 }) {
  const hono = new Hono<AppBindings>();
  hono.use('*', async (c, next) => {
    c.set('authContext', auth as never);
    await next();
  });
  registerSecureEventRoutes(hono);
  return hono;
}

const body = {
  sportId: 1,
  name: 'Spring cup',
  date: '2027-04-10',
  timezone: 'Europe/Prague',
  organizer: 'Club',
  location: 'Brno',
  zeroTime: '10:00',
};

const create = (payload: object, headers: Record<string, string> = {}, client = app()) =>
  client.request('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });

let nextId = 0;

describe('POST /events with a data source (ADR 0022)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.stored.clear();
    nextId = 0;
    mocks.tx.event.create.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: `event-${++nextId}`,
        discipline: null,
        ...data,
      }),
    );
    mocks.applySource.mockResolvedValue({});
  });

  it('creates the event without a data source as before', async () => {
    const response = await create(body);
    expect(response.status).toBe(200);
    expect(mocks.applySource).not.toHaveBeenCalled();
    expect(await response.json()).toMatchObject({
      error: false,
      results: { data: { id: 'event-1', name: 'Spring cup', dataSource: null } },
    });
  });

  it('sets the chosen source in the same transaction as the event', async () => {
    const response = await create({ ...body, dataSource: 'QUICKEVENT' });
    expect(response.status).toBe(200);
    expect(mocks.db.$transaction).toHaveBeenCalledTimes(1);
    expect(mocks.applySource).toHaveBeenCalledWith(
      mocks.tx,
      { userId: 7, organizationId: null },
      'event-1',
      'QUICKEVENT',
    );
    expect(await response.json()).toMatchObject({
      results: { data: { dataSource: 'QUICKEVENT' } },
    });
  });

  it('rejects an unknown data source before writing', async () => {
    const response = await create({ ...body, dataSource: 'EXCEL' });
    expect(response.status).toBe(422);
    expect(mocks.tx.event.create).not.toHaveBeenCalled();
  });

  it('returns 422 and keeps nothing when ORIS is chosen without an ORIS link', async () => {
    mocks.applySource.mockRejectedValue(
      new ValidationError(
        'Link the event to an ORIS event before choosing ORIS as its data source.',
      ),
    );
    const response = await create({ ...body, dataSource: 'ORIS' });
    expect(response.status).toBe(422);
    // The transaction failed, so the event row was rolled back with it.
    expect(mocks.tx.idempotencyResponse.create).not.toHaveBeenCalled();
    expect(mocks.db.eventExternalResultsSyncState.upsert).not.toHaveBeenCalled();
  });

  it('requires a signed-in person, not the event password', async () => {
    const response = await create(body, {}, app({ isAuthenticated: false }));
    expect(response.status).toBe(401);
    expect(mocks.tx.event.create).not.toHaveBeenCalled();
  });

  it('replays the stored response for a retried Idempotency-Key', async () => {
    const first = await create({ ...body, dataSource: 'MEOS' }, { 'Idempotency-Key': 'wizard-1' });
    const second = await create({ ...body, dataSource: 'MEOS' }, { 'Idempotency-Key': 'wizard-1' });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(mocks.tx.event.create).toHaveBeenCalledTimes(1);
    expect((await second.json()).results.data.id).toBe('event-1');
  });

  it('refuses a key reused with a different body', async () => {
    await create(body, { 'Idempotency-Key': 'wizard-2' });
    const response = await create({ ...body, name: 'Other' }, { 'Idempotency-Key': 'wizard-2' });
    expect(response.status).toBe(409);
    expect(mocks.tx.event.create).toHaveBeenCalledTimes(1);
  });

  it('scopes keys by user', async () => {
    await create(body, { 'Idempotency-Key': 'shared' });
    const other = app({ isAuthenticated: true, type: 'jwt', userId: 8 });
    const response = await create(body, { 'Idempotency-Key': 'shared' }, other);
    expect(response.status).toBe(200);
    expect(mocks.tx.event.create).toHaveBeenCalledTimes(2);
  });

  it('replays the winner when a concurrent request with the same key commits first', async () => {
    // Both requests miss the stored response; the second fails on its primary key.
    mocks.db.idempotencyResponse.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const [a, b] = await Promise.all([
      create(body, { 'Idempotency-Key': 'race' }),
      create(body, { 'Idempotency-Key': 'race' }),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const ids = [(await a.json()).results.data.id, (await b.json()).results.data.id];
    expect(ids[0]).toBe(ids[1]);
  });

  it('rejects a malformed Idempotency-Key', async () => {
    const response = await create(body, { 'Idempotency-Key': 'with space' });
    expect(response.status).toBe(422);
    expect(mocks.tx.event.create).not.toHaveBeenCalled();
  });
});
