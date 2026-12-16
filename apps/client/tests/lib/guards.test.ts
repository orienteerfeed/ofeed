import { isRedirect } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '@/types/user';

const { getSession, query } = vi.hoisted(() => ({
  getSession: vi.fn<() => Promise<{ user: User } | null>>(),
  query: vi.fn(),
}));

vi.mock('@/stores/auth/session', () => ({ getSession }));
vi.mock('@/providers/apolloClient', () => ({ apolloClient: { query } }));

import {
  ForbiddenError,
  requireAdmin,
  requireAdminOrForbidden,
  requireAuth,
  requireEventAccess,
  requireEventAccessOrForbidden,
  requireEventStaffAccess,
} from '@/lib/guards';

const location = { href: '/events/e1/manage/settings?tab=classes' };
const params = { eventId: 'e1' };
const user = (overrides: Partial<User> = {}): User => ({
  id: 7,
  email: 'runner@example.test',
  firstname: 'Test',
  lastname: 'Runner',
  role: 'USER',
  ...overrides,
});

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error: unknown) {
    return error;
  }
  throw new Error('Expected the promise to reject');
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ForbiddenError', () => {
  it('carries a 403 status and a stable name', () => {
    const error = new ForbiddenError();
    expect(error).toBeInstanceOf(Error);
    expect(error.status).toBe(403);
    expect(error.name).toBe('ForbiddenError');
    expect(error.message).toBe('Forbidden');
    expect(new ForbiddenError('Nope').message).toBe('Nope');
  });
});

describe('requireAuth', () => {
  it('returns the session of a signed-in user', async () => {
    const session = { user: user() };
    getSession.mockResolvedValue(session);
    await expect(requireAuth({ location })).resolves.toBe(session);
  });

  it('redirects anonymous visitors to sign-in and keeps the target URL', async () => {
    getSession.mockResolvedValue(null);
    const error = await caught(requireAuth({ location }));
    expect(isRedirect(error)).toBe(true);
    if (!isRedirect(error)) return;
    expect(error.options.to).toBe('/auth/signin');
    expect(error.options.search).toEqual({ redirect: location.href });
  });
});

describe('requireAdmin', () => {
  it('allows administrators', async () => {
    getSession.mockResolvedValue({ user: user({ role: 'ADMIN' }) });
    await expect(requireAdmin({ location })).resolves.toEqual({
      user: user({ role: 'ADMIN' }),
    });
  });

  it('rejects signed-in non-admins with ForbiddenError', async () => {
    getSession.mockResolvedValue({ user: user() });
    await expect(requireAdmin({ location })).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });

  it('redirects anonymous visitors before checking the role', async () => {
    getSession.mockResolvedValue(null);
    expect(isRedirect(await caught(requireAdmin({ location })))).toBe(true);
  });
});

describe('requireAdminOrForbidden', () => {
  it('allows administrators', async () => {
    const session = { user: user({ role: 'ADMIN' }) };
    getSession.mockResolvedValue(session);
    await expect(requireAdminOrForbidden()).resolves.toBe(session);
  });

  it.each([
    ['anonymous', null],
    ['non-admin', { user: user() }],
  ])('rejects %s visitors without redirecting', async (_label, session) => {
    getSession.mockResolvedValue(session);
    await expect(requireAdminOrForbidden()).rejects.toBeInstanceOf(
      ForbiddenError
    );
  });
});

describe('requireEventAccess', () => {
  it('allows the event author', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockResolvedValue({ data: { event: { authorId: 7 } } });

    const result = await requireEventAccess({ params, location });

    expect(result.event).toEqual({ authorId: 7, teamUserIds: [] });
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: { eventId: 'e1' },
        fetchPolicy: 'cache-first',
      })
    );
  });

  it('allows administrators who do not own the event', async () => {
    getSession.mockResolvedValue({ user: user({ id: 1, role: 'ADMIN' }) });
    query.mockResolvedValue({ data: { event: { authorId: 99 } } });
    await expect(requireEventAccess({ params, location })).resolves.toEqual(
      expect.objectContaining({ event: { authorId: 99, teamUserIds: [] } })
    );
  });

  it('forbids other users', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockResolvedValue({ data: { event: { authorId: 99 } } });
    await expect(
      requireEventAccess({ params, location })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('redirects anonymous visitors without querying the event', async () => {
    getSession.mockResolvedValue(null);
    expect(
      isRedirect(await caught(requireEventAccess({ params, location })))
    ).toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it.each([
    ['a GraphQL error', { error: { message: 'boom' } }],
    ['a GraphQL error without message', { error: { message: '' } }],
    ['a missing event', { data: { event: null } }],
    ['no data', {}],
  ])('fails with a generic error on %s', async (_label, result) => {
    getSession.mockResolvedValue({ user: user() });
    query.mockResolvedValue(result);
    await expect(requireEventAccess({ params, location })).rejects.toThrow(
      'Event fetch failed'
    );
    expect(console.error).toHaveBeenCalled();
  });

  it('fails with a generic error when the query rejects', async () => {
    getSession.mockResolvedValue({ user: user() });
    query.mockRejectedValue(new Error('network'));
    await expect(requireEventAccess({ params, location })).rejects.toThrow(
      'Event fetch failed'
    );
  });
});

describe('requireEventAccessOrForbidden', () => {
  it('forbids anonymous visitors without redirecting', async () => {
    getSession.mockResolvedValue(null);
    await expect(
      requireEventAccessOrForbidden({ params })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(query).not.toHaveBeenCalled();
  });

  it('allows the event author', async () => {
    const session = { user: user({ id: 7 }) };
    getSession.mockResolvedValue(session);
    query.mockResolvedValue({ data: { event: { authorId: 7 } } });
    await expect(requireEventAccessOrForbidden({ params })).resolves.toEqual({
      session,
      event: { authorId: 7, teamUserIds: [] },
    });
  });

  it('allows administrators', async () => {
    getSession.mockResolvedValue({ user: user({ id: 1, role: 'ADMIN' }) });
    query.mockResolvedValue({ data: { event: { authorId: 99 } } });
    await expect(
      requireEventAccessOrForbidden({ params })
    ).resolves.toBeDefined();
  });

  it('forbids other users', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockResolvedValue({ data: { event: { authorId: 99 } } });
    await expect(
      requireEventAccessOrForbidden({ params })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('requireEventStaffAccess', () => {
  it('allows the legacy author without asking for event access', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockResolvedValue({ data: { event: { authorId: 7 } } });
    await expect(
      requireEventStaffAccess({ params, location })
    ).resolves.toEqual(
      expect.objectContaining({ event: { authorId: 7, teamUserIds: [] } })
    );
    expect(query).toHaveBeenCalledOnce();
  });

  it('allows event staff with at least one permission', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query
      .mockResolvedValueOnce({ data: { event: { authorId: 99 } } })
      .mockResolvedValueOnce({
        data: {
          myEventAccess: {
            eventId: 'e1',
            organizationId: null,
            roles: ['REFEREE'],
            permissions: ['event.read'],
          },
        },
      });
    await expect(
      requireEventStaffAccess({ params, location })
    ).resolves.toEqual(
      expect.objectContaining({ event: { authorId: 99, teamUserIds: [] } })
    );
    expect(query).toHaveBeenLastCalledWith(
      expect.objectContaining({
        variables: { eventId: 'e1' },
        fetchPolicy: 'network-only',
      })
    );
  });

  it('forbids users without event permissions', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query
      .mockResolvedValueOnce({ data: { event: { authorId: 99 } } })
      .mockResolvedValueOnce({
        data: {
          myEventAccess: {
            eventId: 'e1',
            organizationId: null,
            roles: [],
            permissions: [],
          },
        },
      });
    await expect(
      requireEventStaffAccess({ params, location })
    ).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids access when the access lookup fails (non-members get 404)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query
      .mockResolvedValueOnce({ data: { event: { authorId: 99 } } })
      .mockRejectedValueOnce(new Error('Event not found'));
    await expect(
      requireEventStaffAccess({ params, location })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(console.warn).toHaveBeenCalledWith('Event access lookup failed', {
      reason: 'Error',
    });
  });
});
