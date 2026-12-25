import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/pubsub.js', () => ({ publishClassesUpdated: vi.fn() }));

import { publishClassesUpdated } from '../../../lib/pubsub.js';
import { createClassForGraphQL, updateClassForGraphQL } from '../class.service.js';

const auth = { isAuthenticated: true, type: 'jwt', userId: 7 } as const;

function database(dataSource: string | null = 'OFEED') {
  const classes = [
    { id: 1, name: 'D21' },
    { id: 2, name: 'H21' },
  ];
  const db = {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(async () => []),
    auditLog: { create: vi.fn() },
    user: { findUnique: vi.fn(async () => ({ role: 'USER' })) },
    event: { findUnique: vi.fn(async () => ({ members: [{ userId: 7 }], dataSource, classes })) },
    class: {
      create: vi.fn(async () => ({ id: 3 })),
      update: vi.fn(),
      findUnique: vi.fn(async () => ({
        id: 1,
        eventId: 'event-1',
        name: 'D21',
        minAge: null,
        maxAge: null,
        minTeamMembers: null,
        maxTeamMembers: null,
      })),
    },
  };
  db.$transaction.mockImplementation(async (work: (tx: typeof db) => unknown) => work(db));
  return db;
}

beforeEach(() => vi.clearAllMocks());

describe('createClassForGraphQL', () => {
  it('creates a class with its settings and an audit record', async () => {
    const db = database();
    await expect(
      createClassForGraphQL(db as never, auth, {
        eventId: 'event-1',
        name: ' D16 ',
        sex: 'F',
        maxAge: 16,
        fee: 19.99,
        startName: ' ',
      }),
    ).resolves.toBe(3);
    expect(db.class.create).toHaveBeenCalledWith({
      data: {
        eventId: 'event-1',
        name: 'D16',
        sex: 'F',
        maxAge: 16,
        fee: 19.99,
        startName: null,
      },
      select: { id: true },
    });
    // The event lock keeps two requests from taking the same name.
    expect(db.$queryRaw).toHaveBeenCalledOnce();
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: 7,
        eventId: 'event-1',
        action: 'class.create',
        targetId: '3',
        details: { name: 'D16' },
      }),
    });
    expect(publishClassesUpdated).toHaveBeenCalledWith('event-1');
  });

  it.each(['ORIS', 'QUICKEVENT', 'MEOS', 'IOF_XML', null])(
    'refuses an event with data source %s',
    async (source) => {
      const db = database(source);
      await expect(
        createClassForGraphQL(db as never, auth, { eventId: 'event-1', name: 'D16' }),
      ).rejects.toMatchObject({ errorCode: 'DATA_SOURCE_MISMATCH' });
      expect(db.class.create).not.toHaveBeenCalled();
      expect(publishClassesUpdated).not.toHaveBeenCalled();
    },
  );

  it('refuses a name already used in the event, whatever the letter case', async () => {
    const db = database();
    await expect(
      createClassForGraphQL(db as never, auth, { eventId: 'event-1', name: 'd21' }),
    ).rejects.toMatchObject({ errorCode: 'CLASS_NAME_TAKEN' });
    expect(db.class.create).not.toHaveBeenCalled();
  });

  it('validates the input and the caller before writing', async () => {
    const db = database();
    const create = (input: object, caller: object = auth) =>
      createClassForGraphQL(db as never, caller as never, { eventId: 'event-1', ...input });
    await expect(create({ name: '  ' })).rejects.toThrow('Class name is required.');
    await expect(create({ name: 'x'.repeat(192) })).rejects.toThrow('at most 191');
    await expect(create({ name: 'D16', minAge: 17, maxAge: 16 })).rejects.toThrow('minAge');
    await expect(create({ name: 'D16', fee: 1.005 })).rejects.toThrow('2 decimal places');
    await expect(create({ name: 'D16' }, { ...auth, userId: 99 })).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe('renaming a class', () => {
  it('renames it with the other settings and an audit record', async () => {
    const db = database();
    await updateClassForGraphQL(db as never, auth, { classId: 1, name: 'D21E', fee: 200 });
    expect(db.class.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { name: 'D21E', fee: 200 },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'class.rename',
        details: { from: 'D21', to: 'D21E' },
      }),
    });
  });

  it('may change only the letter case of its own name', async () => {
    const db = database();
    await updateClassForGraphQL(db as never, auth, { classId: 1, name: 'd21' });
    expect(db.class.update).toHaveBeenCalledOnce();
  });

  it('refuses a taken name and another data source', async () => {
    const db = database();
    await expect(
      updateClassForGraphQL(db as never, auth, { classId: 1, name: 'h21' }),
    ).rejects.toMatchObject({ errorCode: 'CLASS_NAME_TAKEN' });
    const oris = database('ORIS');
    await expect(
      updateClassForGraphQL(oris as never, auth, { classId: 1, name: 'D21E' }),
    ).rejects.toMatchObject({ errorCode: 'DATA_SOURCE_MISMATCH' });
    expect(db.class.update).not.toHaveBeenCalled();
    expect(oris.class.update).not.toHaveBeenCalled();
    // An unchanged name does not block the other settings there.
    await updateClassForGraphQL(oris as never, auth, { classId: 1, name: 'D21', fee: 100 });
    expect(oris.class.update).toHaveBeenCalledOnce();
  });
});
