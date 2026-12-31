import { describe, expect, it, vi } from 'vitest';
import {
  loadEventAccess,
  requireEventPermission,
  requireOrganizationPermission,
} from '../access.service.js';

type Member = { userId: number; roles: Array<{ role: string }> };

function db(options: {
  event?: {
    id: string;
    organizerOrganizationId: string | null;
    members: Member[];
    organizerOrganization?: { archivedAt: Date | null } | null;
  } | null;
  orgRoles?: string[] | null;
  userRole?: 'USER' | 'ADMIN';
  organization?: {
    id: string;
    archivedAt?: Date | null;
    members: Array<{ roles: Array<{ role: string }> }>;
  } | null;
}) {
  return {
    user: {
      findUnique: vi.fn().mockResolvedValue({ role: options.userRole ?? 'USER', deletedAt: null }),
    },
    event: {
      findUnique: vi.fn().mockImplementation(async (args: { where: { id: string } }) => {
        const event = options.event;
        if (!event || event.id !== args.where.id) return null;
        return event;
      }),
    },
    organizerMember: {
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options.orgRoles ? { roles: options.orgRoles.map((role) => ({ role })) } : null,
        ),
    },
    organizerOrganization: {
      findUnique: vi
        .fn()
        .mockResolvedValue(
          options.organization === undefined
            ? null
            : options.organization && { archivedAt: null, ...options.organization },
        ),
    },
  };
}

const auth = (userId: number) => ({ isAuthenticated: true as const, type: 'jwt' as const, userId });

describe('event access', () => {
  it('gives the historical creator no access; ownership is the OWNER membership only', async () => {
    // The creator is not selected at all: no OWNER membership means no access.
    const noOwner = db({
      event: { id: 'e1', organizerOrganizationId: null, members: [] },
    });
    const none = await loadEventAccess(noOwner as never, auth(5), 'e1');
    expect(none.subject.eventRoles.e1).toEqual([]);
    expect(noOwner.event.findUnique.mock.calls[0]![0].select).not.toHaveProperty('authorId');
    expect(noOwner.event.findUnique.mock.calls[0]![0].select).not.toHaveProperty('createdById');

    const owner = db({
      event: {
        id: 'e1',
        organizerOrganizationId: null,
        members: [{ userId: 9, roles: [{ role: 'OWNER' }] }],
      },
    });
    const asOwner = await loadEventAccess(owner as never, auth(9), 'e1');
    expect(asOwner.subject.eventRoles.e1).toEqual(['OWNER']);
    await expect(
      requireEventPermission(owner as never, auth(5), 'e1', 'event.update'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('grants staff roles exactly their permissions', async () => {
    const database = db({
      event: {
        id: 'e1',
        organizerOrganizationId: null,
        members: [{ userId: 7, roles: [{ role: 'CASHDESK_OPERATOR' }] }],
      },
    });
    await expect(
      requireEventPermission(database as never, auth(7), 'e1', 'payments.collect'),
    ).resolves.toMatchObject({ userId: 7 });
    await expect(
      requireEventPermission(database as never, auth(7), 'e1', 'results.approve'),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('hides events from unrelated users and rejects event basic credentials', async () => {
    const database = db({
      event: { id: 'e1', organizerOrganizationId: null, members: [] },
    });
    await expect(
      requireEventPermission(database as never, auth(99), 'e1', 'event.read'),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      requireEventPermission(
        database as never,
        { isAuthenticated: true, type: 'eventBasic', eventId: 'e1' },
        'e1',
        'event.read',
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      requireEventPermission(
        database as never,
        { isAuthenticated: false, type: null },
        'e1',
        'event.read',
      ),
    ).rejects.toMatchObject({ statusCode: 401 });
  });

  it('applies organization roles only to events of that organization', async () => {
    const orgEvent = db({
      event: { id: 'e1', organizerOrganizationId: 'o1', members: [] },
      orgRoles: ['EVENT_MANAGER'],
    });
    await expect(
      requireEventPermission(orgEvent as never, auth(3), 'e1', 'event.members.manage'),
    ).resolves.toBeTruthy();
    await expect(
      requireEventPermission(orgEvent as never, auth(3), 'e1', 'payments.collect'),
    ).rejects.toMatchObject({ statusCode: 403 });

    const personalEvent = db({
      event: { id: 'e2', organizerOrganizationId: null, members: [] },
      orgRoles: ['OWNER'],
    });
    await expect(
      requireEventPermission(personalEvent as never, auth(3), 'e2', 'event.read'),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(personalEvent.organizerMember.findUnique).not.toHaveBeenCalled();
  });
});

describe('archived organization', () => {
  it('is not found for its former owner', async () => {
    const database = db({
      organization: {
        id: 'o1',
        archivedAt: new Date(),
        members: [{ roles: [{ role: 'OWNER' }] }],
      },
    });
    await expect(
      requireOrganizationPermission(database as never, auth(5), 'o1', 'organization.read'),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('grants no event roles through the organization, direct staff keeps access', async () => {
    const database = db({
      event: {
        id: 'e1',
        organizerOrganizationId: 'o1',
        organizerOrganization: { archivedAt: new Date() },
        members: [{ userId: 5, roles: [{ role: 'TIMING' }] }],
      },
      orgRoles: ['OWNER'],
    });
    const access = await loadEventAccess(database as never, auth(5), 'e1');
    expect(access.subject.organizationRoles).toEqual({});
    expect(access.subject.eventRoles.e1).toEqual(['TIMING']);
  });
});

describe('organization access', () => {
  it('a starter of an organization event cannot manage organization finances', async () => {
    const database = db({ organization: { id: 'o1', members: [] } });
    await expect(
      requireOrganizationPermission(
        database as never,
        auth(4),
        'o1',
        'organization.finance.manage',
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('finance managers manage finances but not members', async () => {
    const database = db({
      organization: { id: 'o1', members: [{ roles: [{ role: 'FINANCE_MANAGER' }] }] },
    });
    await expect(
      requireOrganizationPermission(
        database as never,
        auth(4),
        'o1',
        'organization.finance.manage',
      ),
    ).resolves.toBeTruthy();
    await expect(
      requireOrganizationPermission(
        database as never,
        auth(4),
        'o1',
        'organization.members.manage',
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
