import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthorizationSubject, EventRole, OrganizationRole } from '@repo/event-core';

vi.mock('../access.service.js', () => ({
  requireUserId: vi.fn((auth: { userId?: number }) => auth.userId ?? 1),
  requireOrganizationPermission: vi.fn(),
  requireEventPermission: vi.fn(),
  loadEventAccess: vi.fn(),
}));
vi.mock('../../event/organizer-ares.service.js', () => ({
  fetchAresOrganizer: vi.fn(),
}));

import { requireEventPermission, requireOrganizationPermission } from '../access.service.js';
import { fetchAresOrganizer } from '../../event/organizer-ares.service.js';
import {
  acceptOrganizerInvitation,
  addOrganizerBankAccount,
  archiveOrganizerOrganization,
  archivedSlug,
  confirmOrganizationRegistry,
  createOrganizerInvitation,
  createOrganizerOrganization,
  hashInvitationToken,
  removeOrganizerMember,
  setOrganizerMemberRoles,
  updateOrganizerOrganization,
} from '../organizer.service.js';
import { setEventMemberRoles, transferEventOwnership } from '../event-staff.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };

function subject(
  orgRoles: OrganizationRole[] = [],
  eventRoles: EventRole[] = [],
): AuthorizationSubject {
  return {
    userId: 1,
    platformRole: 'USER' as const,
    organizationRoles: { o1: orgRoles },
    eventRoles: { e1: eventRoles },
  };
}

function database() {
  const db = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
    auditLog: { create: vi.fn() },
    user: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ email: 'jana@example.org', deletedAt: null, active: true, id: 2 }),
    },
    organizerOrganization: {
      findUnique: vi.fn().mockResolvedValue(null),
      findUniqueOrThrow: vi.fn().mockResolvedValue({ companyId: null, kind: 'ORIENTEERING_CLUB' }),
      create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'o1', ...data })),
      update: vi.fn().mockImplementation(async ({ data }) => ({ id: 'o1', ...data })),
    },
    organizerMember: {
      findUnique: vi.fn(),
      upsert: vi.fn().mockResolvedValue({ id: 'm1' }),
      delete: vi.fn(),
    },
    organizerMemberRole: {
      count: vi.fn().mockResolvedValue(1),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
    },
    organizerIntegration: { deleteMany: vi.fn().mockResolvedValue({ count: 2 }) },
    organizerInvitation: {
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'i1', ...data })),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    organizerBankAccount: {
      updateMany: vi.fn(),
      create: vi.fn().mockImplementation(async ({ data }) => ({ id: 'b1', ...data })),
    },
    event: {
      count: vi.fn().mockResolvedValue(0),
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({ id: 'e1' }),
      update: vi.fn().mockResolvedValue({ authorityEpoch: 2 }),
    },
    eventPassword: { deleteMany: vi.fn().mockResolvedValue({ count: 1 }) },
    offlineGrant: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
    eventMember: {
      upsert: vi.fn().mockResolvedValue({ id: 'em2', roles: [] }),
      findMany: vi.fn().mockResolvedValue([{ id: 'em1', userId: 1 }]),
      findFirst: vi.fn().mockResolvedValue({ userId: 1 }),
      findUnique: vi.fn(),
      delete: vi.fn(),
    },
    eventOwnershipReview: { updateMany: vi.fn(async () => ({ count: 0 })) },
    eventMemberRole: {
      count: vi.fn().mockResolvedValue(1),
      deleteMany: vi.fn(),
      createMany: vi.fn(),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
  };
  db.$transaction.mockImplementation(async (operation: (tx: typeof db) => unknown) =>
    operation(db),
  );
  return db;
}

let db: ReturnType<typeof database>;
beforeEach(() => {
  vi.clearAllMocks();
  db = database();
});

describe('organizations', () => {
  it('makes the creator the owner and audits the creation', async () => {
    await createOrganizerOrganization(db as never, auth, {
      slug: 'ob-praha',
      kind: 'ORIENTEERING_CLUB',
      displayName: 'OB Praha',
    });
    const data = db.organizerOrganization.create.mock.calls[0]![0].data;
    expect(data.members.create).toEqual({ userId: 1, roles: { create: [{ role: 'OWNER' }] } });
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'organization.create' }) }),
    );
  });

  it('rejects taken slugs and invalid input without writing', async () => {
    db.organizerOrganization.findUnique.mockResolvedValueOnce({ id: 'x' });
    await expect(
      createOrganizerOrganization(db as never, auth, {
        slug: 'ob-praha',
        kind: 'ORIENTEERING_CLUB',
        displayName: 'OB Praha',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      createOrganizerOrganization(db as never, auth, { slug: 'X', kind: 'NOPE', displayName: '' }),
    ).rejects.toThrow(/Invalid organization/);
    expect(db.organizerOrganization.create).not.toHaveBeenCalled();
  });

  it('stores registry data only after a fresh server-side ARES lookup', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValue({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['OWNER']),
      roles: ['OWNER'],
    });
    vi.mocked(fetchAresOrganizer).mockResolvedValue({
      name: 'Klub OB',
      street: 'Ulice 1',
      city: 'Praha',
      postalCode: '11000',
      country: 'CZ',
      companyId: '12345678',
    });
    await confirmOrganizationRegistry(db as never, auth, 'o1', '12345678');
    const data = db.organizerOrganization.update.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      legalName: 'Klub OB',
      registrySource: 'ARES',
      companyId: '12345678',
    });
    expect(data.registryVerifiedAt).toBeInstanceOf(Date);
  });

  it('returns the caller roles from create, update and registry confirmation', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValue({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['ADMINISTRATOR']),
      roles: ['ADMINISTRATOR'],
    });
    vi.mocked(fetchAresOrganizer).mockResolvedValue({
      name: 'Klub OB',
      street: 'Ulice 1',
      city: 'Praha',
      postalCode: '11000',
      country: 'CZ',
      companyId: '12345678',
    });
    await expect(
      createOrganizerOrganization(db as never, auth, {
        slug: 'ob-praha',
        kind: 'ORIENTEERING_CLUB',
        displayName: 'OB Praha',
      }),
    ).resolves.toMatchObject({ myRoles: ['OWNER'] });
    await expect(
      updateOrganizerOrganization(db as never, auth, {
        organizationId: 'o1',
        displayName: 'OB Praha',
      }),
    ).resolves.toMatchObject({ myRoles: ['ADMINISTRATOR'] });
    await expect(
      confirmOrganizationRegistry(db as never, auth, 'o1', '12345678'),
    ).resolves.toMatchObject({ myRoles: ['ADMINISTRATOR'] });
  });

  it('validates IBANs and never stores invalid accounts', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValue({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['FINANCE_MANAGER']),
      roles: ['FINANCE_MANAGER'],
    });
    await expect(
      addOrganizerBankAccount(db as never, auth, {
        organizationId: 'o1',
        label: 'Main',
        account: 'CZ00 1234',
        currency: 'CZK',
      }),
    ).rejects.toThrow(/valid IBAN/);
    expect(db.organizerBankAccount.create).not.toHaveBeenCalled();
  });
});

describe('organization archive', () => {
  it('requires the delete permission, which only owners hold', async () => {
    vi.mocked(requireOrganizationPermission).mockRejectedValueOnce(
      Object.assign(new Error('Not authorized for this organization'), { statusCode: 403 }),
    );
    await expect(archiveOrganizerOrganization(db as never, auth, 'o1')).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(vi.mocked(requireOrganizationPermission)).toHaveBeenCalledWith(
      db,
      auth,
      'o1',
      'organization.delete',
    );
    expect(db.organizerOrganization.update).not.toHaveBeenCalled();
  });

  it('archives, frees slug and club binding, drops integrations and audits', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValueOnce({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['OWNER']),
      roles: ['OWNER'],
    });
    db.organizerOrganization.findUnique.mockResolvedValueOnce({
      slug: 'chc',
      archivedAt: null,
      clubAbbr: 'CHC',
    });
    db.event.findMany.mockResolvedValueOnce([{ id: 'e1' }, { id: 'e2' }]);
    await archiveOrganizerOrganization(db as never, auth, 'o1');
    expect(db.event.findMany).toHaveBeenCalledWith({
      where: { organizerOrganizationId: 'o1' },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    expect(db.event.update.mock.calls.map((call) => call[0].where.id)).toEqual(['e1', 'e2']);
    expect(db.event.update.mock.calls[0]![0].data).toEqual({ authorityEpoch: { increment: 1 } });
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'ReadCommitted',
    });
    const data = db.organizerOrganization.update.mock.calls[0]![0].data;
    expect(data).toMatchObject({
      slug: archivedSlug('chc', 'o1'),
      clubRegistry: null,
      clubAbbr: null,
      clubVerifiedAt: null,
      clubVerifiedById: null,
    });
    expect(data.archivedAt).toBeInstanceOf(Date);
    expect(db.organizerIntegration.deleteMany).toHaveBeenCalledWith({
      where: { organizationId: 'o1' },
    });
    expect(db.organizerInvitation.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'o1', status: 'PENDING' },
      data: { status: 'REVOKED' },
    });
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'organization.archive',
          details: { releasedClub: true, integrationsRemoved: 2, eventsFenced: 2 },
        }),
      }),
    );
  });

  it('verifies the owner role again under the lock', async () => {
    vi.mocked(requireOrganizationPermission)
      .mockResolvedValueOnce({
        userId: 1,
        organizationId: 'o1',
        subject: subject(['OWNER']),
        roles: ['OWNER'],
      })
      .mockRejectedValueOnce(Object.assign(new Error('forbidden'), { statusCode: 403 }));
    await expect(archiveOrganizerOrganization(db as never, auth, 'o1')).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(db.organizerOrganization.update).not.toHaveBeenCalled();
  });

  it('refuses to archive while an event has no event owner', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValue({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['OWNER']),
      roles: ['OWNER'],
    });
    db.organizerOrganization.findUnique.mockResolvedValueOnce({
      slug: 'chc',
      archivedAt: null,
      clubAbbr: null,
    });
    db.event.count.mockResolvedValueOnce(2);
    await expect(archiveOrganizerOrganization(db as never, auth, 'o1')).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(db.event.count).toHaveBeenCalledWith({
      where: {
        organizerOrganizationId: 'o1',
        members: { none: { roles: { some: { role: 'OWNER' } } } },
      },
    });
    expect(db.organizerOrganization.update).not.toHaveBeenCalled();
  });

  it('rejects an already archived organization', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValueOnce({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['OWNER']),
      roles: ['OWNER'],
    });
    db.organizerOrganization.findUnique.mockResolvedValueOnce({
      slug: 'chc',
      archivedAt: new Date(),
      clubAbbr: null,
    });
    await expect(archiveOrganizerOrganization(db as never, auth, 'o1')).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(db.organizerOrganization.update).not.toHaveBeenCalled();
  });

  it('keeps the archived slug within 64 characters and unique per organization', () => {
    const id = 'cmabcdefghijklmnopqrstuvw';
    expect(archivedSlug('a'.repeat(64), id)).toHaveLength(64);
    expect(archivedSlug('chc', id)).toBe(`chc-archived-${id}`);
    expect(archivedSlug('chc', 'org-1111aaaa')).not.toBe(archivedSlug('chc', 'org-2222bbbb'));
  });

  it('does not accept an invitation revoked by an archive while waiting for the lock', async () => {
    db.organizerInvitation.findUnique
      .mockResolvedValueOnce({
        id: 'i1',
        organizationId: 'o1',
        email: 'jana@example.org',
        roles: ['MEMBER'],
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 1000),
      })
      .mockResolvedValueOnce({ status: 'REVOKED', organization: { archivedAt: new Date() } });
    await expect(
      acceptOrganizerInvitation(db as never, { ...auth, userId: 2 }, { token: 'a'.repeat(43) }),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(db.organizerMember.upsert).not.toHaveBeenCalled();
    expect(db.organizerInvitation.update).not.toHaveBeenCalled();
    expect(db.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'ReadCommitted',
    });
  });

  it('reserves the archived slug pattern for new organizations', async () => {
    await expect(
      createOrganizerOrganization(db as never, auth, {
        slug: 'chc-archived-abc',
        kind: 'ORIENTEERING_CLUB',
        displayName: 'OB Praha',
      }),
    ).rejects.toThrow(/reserved/);
    expect(db.organizerOrganization.create).not.toHaveBeenCalled();
  });
});

describe('membership', () => {
  beforeEach(() => {
    vi.mocked(requireOrganizationPermission).mockResolvedValue({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['OWNER']),
      roles: ['OWNER'],
    });
  });

  it('protects the last owner from removal and demotion', async () => {
    db.organizerMember.findUnique.mockResolvedValue({ id: 'm1', roles: [{ role: 'OWNER' }] });
    db.organizerMemberRole.count.mockResolvedValue(1);
    await expect(removeOrganizerMember(db as never, auth, 'o1', 1)).rejects.toMatchObject({
      statusCode: 409,
    });
    await expect(
      setOrganizerMemberRoles(db as never, auth, {
        organizationId: 'o1',
        userId: 1,
        roles: ['MEMBER'],
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(db.organizerMember.delete).not.toHaveBeenCalled();
    expect(db.$queryRaw).toHaveBeenCalled();
  });

  it('administrators cannot create owners', async () => {
    vi.mocked(requireOrganizationPermission).mockResolvedValue({
      userId: 1,
      organizationId: 'o1',
      subject: subject(['ADMINISTRATOR']),
      roles: ['ADMINISTRATOR'],
    });
    await expect(
      createOrganizerInvitation(db as never, auth, {
        organizationId: 'o1',
        email: 'x@example.org',
        roles: ['OWNER'],
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('stores only a hash of the invitation token and requires the invited email', async () => {
    const invitation = await createOrganizerInvitation(db as never, auth, {
      organizationId: 'o1',
      email: 'Jana@Example.org',
      roles: ['MEMBER'],
    });
    const stored = db.organizerInvitation.create.mock.calls[0]![0].data;
    expect(stored.tokenHash).toBe(hashInvitationToken(invitation.token));
    expect(JSON.stringify(stored)).not.toContain(invitation.token);

    db.organizerInvitation.findUnique.mockResolvedValue({
      id: 'i1',
      organizationId: 'o1',
      email: 'jana@example.org',
      roles: ['MEMBER'],
      status: 'PENDING',
      organization: { archivedAt: null },
      expiresAt: new Date(Date.now() + 1000),
    });
    db.user.findUnique.mockResolvedValueOnce({ email: 'someone@else.org' });
    await expect(
      acceptOrganizerInvitation(db as never, { ...auth, userId: 2 }, { token: invitation.token }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      acceptOrganizerInvitation(db as never, { ...auth, userId: 2 }, { token: invitation.token }),
    ).resolves.toEqual({ organizationId: 'o1', roles: ['MEMBER'] });
  });

  it('rejects expired invitations', async () => {
    db.organizerInvitation.findUnique.mockResolvedValue({
      id: 'i1',
      organizationId: 'o1',
      email: 'jana@example.org',
      roles: ['MEMBER'],
      status: 'PENDING',
      expiresAt: new Date(1000),
    });
    await expect(
      acceptOrganizerInvitation(db as never, auth, { token: 'a'.repeat(43) }, 2000),
    ).rejects.toMatchObject({ statusCode: 410 });
  });
});

describe('event staff', () => {
  it('never grants OWNER via role assignment and blocks escalation', async () => {
    vi.mocked(requireEventPermission).mockResolvedValue({
      userId: 1,
      eventId: 'e1',
      organizationId: null,
      subject: subject([], ['EVENT_DIRECTOR']),
      permissions: new Set(),
    });
    await expect(
      setEventMemberRoles(db as never, auth, { eventId: 'e1', userId: 2, roles: ['OWNER'] }),
    ).rejects.toThrow(/Invalid event roles/);
    await expect(
      setEventMemberRoles(db as never, auth, { eventId: 'e1', userId: 2, roles: ['REFEREE'] }),
    ).resolves.toMatchObject({ roles: ['REFEREE'] });
  });

  it('transfers ownership, keeps the previous owner as director and audits it', async () => {
    vi.mocked(requireEventPermission).mockResolvedValue({
      userId: 1,
      eventId: 'e1',
      organizationId: null,
      subject: subject([], ['OWNER']),
      permissions: new Set(),
    });
    await transferEventOwnership(db as never, auth, {
      eventId: 'e1',
      newOwnerUserId: 2,
      keepPreviousOwnerAs: 'EVENT_DIRECTOR',
    });
    expect(db.eventMemberRole.deleteMany).toHaveBeenCalledWith({
      where: { memberId: 'em1', role: 'OWNER' },
    });
    expect(db.eventMemberRole.createMany).toHaveBeenCalledWith({
      data: [{ memberId: 'em1', role: 'EVENT_DIRECTOR' }],
      skipDuplicates: true,
    });
    // The new owner is granted through the single-owner guard column.
    expect(db.eventMemberRole.create).toHaveBeenCalledWith({
      data: { memberId: 'em2', role: 'OWNER', ownerEventId: 'e1' },
    });
    // Only the authority epoch moves; the historical creator is untouched.
    expect(db.event.update).toHaveBeenCalledTimes(1);
    expect(db.event.update.mock.calls[0]![0].data).toEqual({ authorityEpoch: { increment: 1 } });
    expect(db.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'event.ownership.transfer' }),
      }),
    );
  });

  it('keeps nothing for the former owner unless a role is explicitly assigned', async () => {
    vi.mocked(requireEventPermission).mockResolvedValue({
      userId: 1,
      eventId: 'e1',
      organizationId: null,
      subject: subject([], ['OWNER']),
      permissions: new Set(),
    });
    db.eventMemberRole.count.mockResolvedValue(0);
    await transferEventOwnership(db as never, auth, { eventId: 'e1', newOwnerUserId: 2 });
    expect(db.eventMemberRole.createMany).not.toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ memberId: 'em1', role: 'EVENT_DIRECTOR' }] }),
    );
    expect(db.eventMember.delete).toHaveBeenCalledWith({ where: { id: 'em1' } });
    // Event Basic credentials are revoked with the transfer.
    expect(db.eventPassword.deleteMany).toHaveBeenCalledWith({ where: { eventId: 'e1' } });
  });
});
