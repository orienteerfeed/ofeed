import { describe, expect, it, vi } from 'vitest';

import type { Prisma } from '../../generated/prisma/client.js';
import { ensureEventOwner, ensureEventOwnerOrAdmin, requireAdmin } from '../authz.js';

function createPrismaMock({
  users = {},
  events = {},
}: {
  users?: Record<number, { role: 'USER' | 'ADMIN' } | null>;
  events?: Record<string, { ownerId: number | null; createdById?: number | null } | null>;
}) {
  return {
    user: {
      findUnique: vi.fn(({ where }: { where: { id: number } }) => users[where.id] ?? null),
    },
    event: {
      findUnique: vi.fn(
        ({ where, select }: { where: { id: string }; select?: Prisma.EventSelect }) => {
          const event = events[where.id] ?? null;

          if (!event) {
            return null;
          }

          if (!select) {
            return event;
          }

          const base: Record<string, unknown> = {
            members: event.ownerId === null ? [] : [{ userId: event.ownerId }],
            createdById: event.createdById ?? null,
          };
          for (const key of Object.keys(select)) {
            if (select[key as keyof Prisma.EventSelect] && !(key in base)) base[key] = null;
          }
          return base;
        },
      ),
    },
  };
}

describe('authz helpers', () => {
  it('allows admin users on admin-protected actions', async () => {
    const prisma = createPrismaMock({
      users: {
        1: { role: 'ADMIN' },
      },
    });

    await expect(
      requireAdmin(prisma, {
        isAuthenticated: true,
        type: 'jwt',
        userId: 1,
      }),
    ).resolves.toMatchObject({
      userId: 1,
      role: 'ADMIN',
      isAdmin: true,
    });
  });

  it('rejects non-admin users on admin-protected actions', async () => {
    const prisma = createPrismaMock({
      users: {
        2: { role: 'USER' },
      },
    });

    await expect(
      requireAdmin(prisma, {
        isAuthenticated: true,
        type: 'jwt',
        userId: 2,
      }),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'Admin access required',
    });
  });

  it('allows an eventOwner to access their own event', async () => {
    const prisma = createPrismaMock({
      users: {
        3: { role: 'USER' },
      },
      events: {
        'evt-1': { ownerId: 3 },
      },
    });

    await expect(
      ensureEventOwnerOrAdmin(
        prisma,
        {
          isAuthenticated: true,
          type: 'jwt',
          userId: '3',
        },
        'evt-1',
      ),
    ).resolves.toMatchObject({
      userId: 3,
      isEventOwner: true,
      isAdmin: false,
    });
  });

  it('allows admins to access events they do not own', async () => {
    const prisma = createPrismaMock({
      users: {
        4: { role: 'ADMIN' },
      },
      events: {
        'evt-2': { ownerId: 99 },
      },
    });

    await expect(
      ensureEventOwnerOrAdmin(
        prisma,
        {
          isAuthenticated: true,
          type: 'jwt',
          userId: 4,
        },
        'evt-2',
      ),
    ).resolves.toMatchObject({
      userId: 4,
      isEventOwner: false,
      isAdmin: true,
    });
  });

  it('preserves the current owner when admin accesses an event they do not own', async () => {
    const prisma = createPrismaMock({
      users: {
        4: { role: 'ADMIN' },
      },
      events: {
        'evt-2': { ownerId: 99 },
      },
    });

    const result = await ensureEventOwnerOrAdmin(
      prisma,
      {
        isAuthenticated: true,
        type: 'jwt',
        userId: 4,
      },
      'evt-2',
    );

    expect(result.event.members).toEqual([{ userId: 99 }]);
    expect(result.userId).toBe(4);
  });

  it('rejects regular users on events they do not own', async () => {
    const prisma = createPrismaMock({
      users: {
        5: { role: 'USER' },
      },
      events: {
        'evt-3': { ownerId: 12 },
      },
    });

    await expect(
      ensureEventOwnerOrAdmin(
        prisma,
        {
          isAuthenticated: true,
          type: 'jwt',
          userId: 5,
        },
        'evt-3',
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'Not authorized for this event',
    });
  });

  it('keeps exact eventOwner checks strict even for admins', async () => {
    const prisma = createPrismaMock({
      users: {
        6: { role: 'ADMIN' },
      },
      events: {
        'evt-4': { ownerId: 16 },
      },
    });

    await expect(
      ensureEventOwner(
        prisma,
        {
          isAuthenticated: true,
          type: 'jwt',
          userId: 6,
        },
        'evt-4',
      ),
    ).rejects.toMatchObject({
      statusCode: 403,
      message: 'Not authorized for this event',
    });
  });

  it('allows event basic auth only for the matching eventOwner event', async () => {
    const prisma = createPrismaMock({
      users: {
        7: { role: 'USER' },
      },
      events: {
        'evt-5': { ownerId: 7 },
      },
    });

    await expect(
      ensureEventOwnerOrAdmin(
        prisma,
        {
          isAuthenticated: true,
          type: 'eventBasic',
          userId: 7,
          eventId: 'evt-5',
        },
        'evt-5',
      ),
    ).resolves.toMatchObject({
      userId: 7,
      isEventOwner: true,
      isAdmin: false,
    });
  });
});

describe('historical creator grants no access (ADR 0034)', () => {
  it('rejects the creator of an event owned by someone else', async () => {
    const prisma = createPrismaMock({
      users: { 5: { role: 'USER' } },
      events: { 'evt-x': { ownerId: 8, createdById: 5 } },
    });
    await expect(
      ensureEventOwnerOrAdmin(prisma, { isAuthenticated: true, type: 'jwt', userId: 5 }, 'evt-x'),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects the creator of an event without an owner', async () => {
    const prisma = createPrismaMock({
      users: { 5: { role: 'USER' } },
      events: { 'evt-y': { ownerId: null, createdById: 5 } },
    });
    await expect(
      ensureEventOwner(prisma, { isAuthenticated: true, type: 'jwt', userId: 5 }, 'evt-y'),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
