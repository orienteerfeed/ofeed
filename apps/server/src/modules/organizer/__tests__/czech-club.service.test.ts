import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../access.service.js', () => ({
  requireUserId: vi.fn(() => 1),
  requireOrganizationPermission: vi.fn(async () => ({ userId: 1, roles: [] })),
}));

vi.mock('../../../lib/logging.js', () => ({ logger: { warn: vi.fn() } }));

import { requireOrganizationPermission } from '../access.service.js';
import { fetchOrisClub, tryVerifyClub, verifyOrganizerClub } from '../czech-club.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };

const orisReply = {
  Status: 'OK',
  Data: {
    Abbr: 'CHC',
    Name: 'K.O.B. Choceň',
    Country: 'CZ',
    OfficialName: 'K.O.B. Choceň, z.s.',
    OfficialRegNum: '15030237',
    ContactFirstName: 'Contact',
    Leader: { Email: 'leader@example.org' },
    BankAccount: '1/0100',
  },
};

function database(registration = 'CHC8901') {
  const db = {
    $transaction: vi.fn(),
    auditLog: { create: vi.fn() },
    userIdentity: { findUnique: vi.fn().mockResolvedValue({ providerUserId: '7' }) },
    registration: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([{ registration, year: new Date().getUTCFullYear() }]),
    },
    organizerOrganization: {
      findUnique: vi.fn().mockResolvedValue(null),
      findUniqueOrThrow: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  };
  db.$transaction.mockImplementation(async (run: (tx: typeof db) => unknown) => run(db));
  return db;
}

const organization = { id: 'o1', kind: 'ORIENTEERING_CLUB', companyId: '15030237' };

describe('czech club registry', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(orisReply))),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps only club fields from the ORIS reply', async () => {
    const club = await fetchOrisClub('CHC');
    expect(club).toMatchObject({ abbr: 'CHC', companyId: '15030237' });
    expect(JSON.stringify(club)).not.toMatch(/Contact|leader@|0100/);
  });

  it('verifies a member of the club with the same company ID', async () => {
    const db = database();
    await tryVerifyClub(db as never, 1, organization as never);
    expect(db.organizerOrganization.updateMany.mock.calls[0]![0].data).toMatchObject({
      clubRegistry: 'CSOS',
      clubAbbr: 'CHC',
      clubVerifiedById: 1,
    });
  });

  it('does not verify without a registration or with another company ID', async () => {
    const stranger = database();
    stranger.userIdentity.findUnique.mockResolvedValue(null);
    expect(await tryVerifyClub(stranger as never, 1, organization as never)).toBeNull();

    const other = database();
    other.organizerOrganization.findUniqueOrThrow.mockResolvedValue({
      ...organization,
      companyId: '00000000',
    });
    await expect(verifyOrganizerClub(other as never, auth, 'o1')).rejects.toThrow(/linked ORIS/);
    expect(other.organizerOrganization.updateMany).not.toHaveBeenCalled();
  });

  it('returns the caller roles with the verified organization', async () => {
    const db = database();
    db.organizerOrganization.findUniqueOrThrow.mockResolvedValue(organization);
    vi.mocked(requireOrganizationPermission).mockResolvedValueOnce({
      userId: 1,
      organizationId: 'o1',
      roles: ['OWNER'],
    } as never);
    await expect(verifyOrganizerClub(db as never, auth, 'o1')).resolves.toMatchObject({
      myRoles: ['OWNER'],
    });
  });

  it('allows one verified organization per club', async () => {
    const db = database();
    db.organizerOrganization.findUnique.mockResolvedValue({ id: 'o2' });
    db.organizerOrganization.findUniqueOrThrow.mockResolvedValue(organization);
    await expect(verifyOrganizerClub(db as never, auth, 'o1')).rejects.toMatchObject({
      statusCode: 409,
    });
  });

  it('does not fail creation when ORIS is down', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    expect(await tryVerifyClub(database() as never, 1, organization as never)).toBeNull();
  });

  it('drops last year once this year is synchronized without the user', async () => {
    const db = database();
    db.registration.findMany.mockResolvedValue([
      { registration: 'CHC8901', year: new Date().getUTCFullYear() - 1 },
    ]);
    db.registration.findFirst.mockResolvedValue({ id: 1 });
    expect(await tryVerifyClub(db as never, 1, organization as never)).toBeNull();
    expect(db.organizerOrganization.updateMany).not.toHaveBeenCalled();
  });

  it('refuses the badge when the organization changed during the lookup', async () => {
    const db = database();
    db.organizerOrganization.findUniqueOrThrow.mockResolvedValue(organization);
    db.organizerOrganization.updateMany.mockResolvedValue({ count: 0 });
    await expect(verifyOrganizerClub(db as never, auth, 'o1')).rejects.toThrow(/changed during/);
    expect(db.organizerOrganization.updateMany.mock.calls[0]![0].where).toEqual(organization);
    expect(db.auditLog.create).not.toHaveBeenCalled();
  });
});
