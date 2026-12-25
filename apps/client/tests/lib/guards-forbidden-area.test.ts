import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  session: null as null | { user: { id: number; role: string } },
  query: vi.fn(),
}));

vi.mock('@/stores/auth/session', () => ({
  getSession: async () => state.session,
}));
vi.mock('@/providers/apolloClient', () => ({
  apolloClient: { query: state.query },
}));

const {
  ForbiddenError,
  requireAdmin,
  requireAdminOrForbidden,
  requireEventAccess,
  requireEventAccessOrForbidden,
} = await import('@/lib/guards');

const location = { href: '/x' };
const params = { eventId: 'e1' };

beforeEach(() => {
  vi.clearAllMocks();
  state.session = { user: { id: 7, role: 'USER' } };
  state.query.mockResolvedValue({
    data: {
      myEventAccess: {
        eventId: 'e1',
        organizationId: null,
        roles: [],
        permissions: [],
      },
    },
  });
});

describe('ForbiddenError', () => {
  it('defaults to the admin (out-of-bounds) area', () => {
    const error = new ForbiddenError();
    expect(error.status).toBe(403);
    expect(error.area).toBe('admin');
    expect(error.name).toBe('ForbiddenError');
  });
});

describe('guards', () => {
  it('requireAdmin and requireAdminOrForbidden throw admin-area errors', async () => {
    await expect(requireAdmin({ location })).rejects.toMatchObject({
      area: 'admin',
    });
    await expect(requireAdminOrForbidden()).rejects.toMatchObject({
      area: 'admin',
    });
    state.session = { user: { id: 1, role: 'ADMIN' } };
    await expect(requireAdminOrForbidden()).resolves.toBe(state.session);
  });

  it('requireEventAccessOrForbidden marks the event area', async () => {
    await expect(requireEventAccessOrForbidden({ params })).rejects.toEqual(
      expect.objectContaining({ area: 'event', status: 403 })
    );
    state.session = null;
    await expect(
      requireEventAccessOrForbidden({ params })
    ).rejects.toMatchObject({ area: 'event' });
  });

  it('requireEventAccess marks the event area and allows a member', async () => {
    await expect(
      requireEventAccess({ params, location })
    ).rejects.toMatchObject({ area: 'event' });
    state.query.mockResolvedValue({
      data: {
        myEventAccess: {
          eventId: 'e1',
          organizationId: null,
          roles: ['OWNER'],
          permissions: ['event.read'],
        },
      },
    });
    await expect(requireEventAccess({ params, location })).resolves.toEqual(
      expect.objectContaining({ session: state.session })
    );
    await expect(requireEventAccessOrForbidden({ params })).resolves.toEqual(
      expect.objectContaining({ session: state.session })
    );
  });
});
