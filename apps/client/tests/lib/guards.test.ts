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

const access = (roles: string[], permissions: string[]) => ({
  data: {
    myEventAccess: { eventId: 'e1', organizationId: null, roles, permissions },
  },
});

describe.each([
  ['requireEventAccess', () => requireEventAccess({ params, location })],
  [
    'requireEventAccessOrForbidden',
    () => requireEventAccessOrForbidden({ params }),
  ],
  [
    'requireEventStaffAccess',
    () => requireEventStaffAccess({ params, location }),
  ],
])('%s', (_name, guard) => {
  it('allows a member with at least one permission, from myEventAccess only', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockResolvedValue(access(['REFEREE'], ['event.read']));
    await expect(guard()).resolves.toEqual({
      session: { user: user({ id: 7 }) },
    });
    expect(query).toHaveBeenCalledOnce();
    expect(query).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: { eventId: 'e1' },
        fetchPolicy: 'network-only',
      })
    );
  });

  it('allows administrators without an access lookup', async () => {
    getSession.mockResolvedValue({ user: user({ id: 1, role: 'ADMIN' }) });
    await expect(guard()).resolves.toBeDefined();
    expect(query).not.toHaveBeenCalled();
  });

  it('forbids a former owner or creator who holds no role any more', async () => {
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockResolvedValue(access([], []));
    await expect(guard()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('forbids when the access lookup fails (non-members get 404)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    getSession.mockResolvedValue({ user: user({ id: 7 }) });
    query.mockRejectedValue(new Error('Event not found'));
    await expect(guard()).rejects.toBeInstanceOf(ForbiddenError);
    expect(console.warn).toHaveBeenCalledWith('Event access lookup failed', {
      reason: 'Error',
    });
  });
});

describe('event guards for anonymous visitors', () => {
  it('requireEventAccess redirects to sign-in without querying', async () => {
    getSession.mockResolvedValue(null);
    expect(
      isRedirect(await caught(requireEventAccess({ params, location })))
    ).toBe(true);
    expect(query).not.toHaveBeenCalled();
  });

  it('requireEventAccessOrForbidden forbids without redirecting', async () => {
    getSession.mockResolvedValue(null);
    await expect(
      requireEventAccessOrForbidden({ params })
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(query).not.toHaveBeenCalled();
  });
});
