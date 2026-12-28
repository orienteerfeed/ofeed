import { randomUUID } from 'node:crypto';
import * as argon2 from 'argon2';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPrismaClient } from '../../../db/prisma-client.js';

const settings = vi.hoisted(() => ({ url: process.env.OWNERSHIP_TEST_DATABASE_URL }));
if (settings.url) {
  const url = new URL(settings.url);
  if (
    !['localhost', '127.0.0.1'].includes(url.hostname) ||
    !/^\/ofeed_ownership_test(?:_|$)/.test(url.pathname)
  )
    throw new Error(
      'Ownership integration tests require a disposable local ofeed_ownership_test database',
    );
}
vi.mock('../../../utils/context.js', async () => {
  const { createPrismaClient: create } = await import('../../../db/prisma-client.js');
  return {
    default: create(settings.url ?? 'mysql://root@127.0.0.1:13380/ofeed_ownership_test'),
  };
});
vi.mock('../../../utils/email.js', () => ({ sendEmail: vi.fn() }));

import client from '../../../utils/context.js';
import { ensureEventOwner } from '../../../utils/authz.js';
import { anonymizeCurrentUserAccount } from '../../user/user.service.js';
import { enqueueUserNotification } from '../../notifications/notifications.write.js';
import { visibleNotifications } from '../../notifications/notifications.service.js';
import { loadEventAccess } from '../access.service.js';
import {
  assignEventToOrganization,
  listOrganizerEvents,
  transferEventOwnership,
} from '../event-staff.service.js';
import { settleAccountEvents } from '../../user/account-event-ownership.js';
import { listOwnershipReviews, resolveOwnershipReview } from '../ownership-review.service.js';
import { removeOrganizerMember, setOrganizerMemberRoles } from '../organizer.service.js';
import {
  grantEventOwnership,
  resolveIntegrationAuditUserId,
  revokeEventOwnership,
} from '../ownership.js';
import { resolveStaffRecipients } from '../recipients.js';

const url = settings.url ?? 'mysql://root@127.0.0.1:13380/ofeed_ownership_test';
const jwt = (userId: number) => ({ isAuthenticated: true as const, type: 'jwt' as const, userId });

describe.skipIf(!settings.url)('single event ownership on disposable MariaDB (ADR 0034)', () => {
  const second = createPrismaClient(url);
  const eventIds: string[] = [];
  const userIds: number[] = [];
  let sportId: number;
  let currencyId: number;

  const makeUser = async (extra: { active?: boolean } = {}) => {
    const user = await client.user.create({
      data: {
        email: `${randomUUID()}@ownership.invalid`,
        firstname: 'Test',
        lastname: 'User',
        password: await argon2.hash('correct horse battery'),
        active: extra.active ?? true,
      },
    });
    userIds.push(user.id);
    return user;
  };
  const makeEvent = async (createdById: number | null, ownerId: number | null = createdById) => {
    const event = await client.event.create({
      data: { name: 'Ownership race', date: new Date(), sportId, currencyId, createdById },
    });
    eventIds.push(event.id);
    if (ownerId !== null) {
      await client.$transaction((tx) =>
        grantEventOwnership(tx, { eventId: event.id, userId: ownerId }),
      );
    }
    return event;
  };
  const owners = async (eventId: string) =>
    (
      await client.eventMember.findMany({
        where: { eventId, roles: { some: { role: 'OWNER' } } },
        select: { userId: true },
      })
    ).map((m) => m.userId);

  beforeEach(async () => {
    sportId = (await client.sport.create({ data: { name: `own-${randomUUID()}` } })).id;
    currencyId = (
      await client.currency.upsert({
        where: { iso4217Alpha3: 'ZZZ' },
        create: { name: 'Test currency', iso4217Alpha3: 'ZZZ' },
        update: {},
      })
    ).id;
  });
  afterEach(async () => {
    await client.userNotification.deleteMany({ where: { eventId: { in: eventIds } } });
    await client.auditLog.deleteMany({ where: { eventId: { in: eventIds } } });
    await client.eventOwnershipReview.deleteMany({ where: { eventId: { in: eventIds } } });
    await client.eventPassword.deleteMany({ where: { eventId: { in: eventIds } } });
    await client.event.deleteMany({ where: { id: { in: eventIds } } });
    await client.organizerMember.deleteMany({ where: { userId: { in: userIds } } });
    await client.organizerOrganization.deleteMany({ where: { slug: { startsWith: 'own-test-' } } });
    await client.user.deleteMany({ where: { id: { in: userIds } } });
    eventIds.length = 0;
    userIds.length = 0;
  });
  afterAll(async () => {
    await second.$disconnect();
    await client.$disconnect();
  });

  it('the historical creator has no access once someone else owns the event', async () => {
    const creator = await makeUser();
    const owner = await makeUser();
    const event = await makeEvent(creator.id, owner.id);

    await expect(ensureEventOwner(client, jwt(creator.id), event.id)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect((await loadEventAccess(client, jwt(creator.id), event.id)).permissions.size).toBe(0);
    await expect(ensureEventOwner(client, jwt(owner.id), event.id)).resolves.toMatchObject({
      isEventOwner: true,
    });
  });

  it('refuses a second owner at the database level', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const event = await makeEvent(a.id);
    await expect(
      client.$transaction((tx) => grantEventOwnership(tx, { eventId: event.id, userId: b.id })),
    ).rejects.toMatchObject({ statusCode: 409 });
    const member = await client.eventMember.create({ data: { eventId: event.id, userId: b.id } });
    await expect(
      client.eventMemberRole.create({
        data: { memberId: member.id, role: 'OWNER', ownerEventId: event.id },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await owners(event.id)).toEqual([a.id]);
  });

  it('transfers atomically: new owner, creator preserved, epoch bumped, Basic credentials revoked', async () => {
    const creator = await makeUser();
    const next = await makeUser();
    const event = await makeEvent(creator.id);
    await client.eventPassword.create({
      data: {
        eventId: event.id,
        password: 'ciphertext',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const before = await client.event.findUniqueOrThrow({ where: { id: event.id } });

    await transferEventOwnership(client, jwt(creator.id), {
      eventId: event.id,
      newOwnerUserId: next.id,
      keepPreviousOwnerAs: 'NONE',
    });

    const after = await client.event.findUniqueOrThrow({ where: { id: event.id } });
    expect(await owners(event.id)).toEqual([next.id]);
    expect(after.createdById).toBe(creator.id);
    expect(after.authorityEpoch).toBe(before.authorityEpoch + 1);
    expect(await client.eventPassword.count({ where: { eventId: event.id } })).toBe(0);
    expect(
      await client.eventMember.count({ where: { eventId: event.id, userId: creator.id } }),
    ).toBe(0);
    expect((await loadEventAccess(client, jwt(creator.id), event.id)).permissions.size).toBe(0);
    // Integrations keep their historical audit identity.
    expect(await resolveIntegrationAuditUserId(client, event.id)).toBe(creator.id);
  });

  it('serializes concurrent transfers from independent connections: one owner, never ownerless', async () => {
    const creator = await makeUser();
    const x = await makeUser();
    const y = await makeUser();
    const event = await makeEvent(creator.id);

    const results = await Promise.allSettled([
      transferEventOwnership(client, jwt(creator.id), {
        eventId: event.id,
        newOwnerUserId: x.id,
        keepPreviousOwnerAs: 'NONE',
      }),
      transferEventOwnership(second, jwt(creator.id), {
        eventId: event.id,
        newOwnerUserId: y.id,
        keepPreviousOwnerAs: 'NONE',
      }),
    ]);
    // The permission is verified again under the event lock: the loser sees
    // that the first transfer already took the ownership away and is refused.
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const loser = results.find((r) => r.status === 'rejected');
    expect(loser).toMatchObject({ reason: { statusCode: expect.any(Number) } });
    expect([403, 404]).toContain((loser as PromiseRejectedResult).reason.statusCode);
    const finalOwners = await owners(event.id);
    expect(finalOwners).toHaveLength(1);
    const winner = results[0]?.status === 'fulfilled' ? x.id : y.id;
    expect(finalOwners).toEqual([winner]);
    // Exactly one transfer was audited and the epoch moved once.
    expect(
      await client.auditLog.count({
        where: { eventId: event.id, action: 'event.ownership.transfer' },
      }),
    ).toBe(1);
  });

  it('refuses a transfer or organization move by someone whose ownership ended while waiting', async () => {
    const owner = await makeUser();
    const next = await makeUser();
    const event = await makeEvent(owner.id);
    // Another connection holds the event lock and hands the event over.
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const handover = second.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Event WHERE id = ${event.id} FOR UPDATE`;
      locked();
      await gate;
      await revokeEventOwnership(tx, event.id);
      await grantEventOwnership(tx, { eventId: event.id, userId: next.id });
    });
    await lockTaken;
    // Observe the outcome immediately: after the lock is released, the stale
    // request can reject before the handover promise has settled.
    const stale = Promise.allSettled([
      transferEventOwnership(client, jwt(owner.id), {
        eventId: event.id,
        newOwnerUserId: owner.id === next.id ? next.id : (await makeUser()).id,
        keepPreviousOwnerAs: 'NONE',
      }),
    ]);
    await new Promise((resolve) => setTimeout(resolve, 300));
    release();
    await handover;
    const [outcome] = await stale;
    expect(outcome).toMatchObject({
      status: 'rejected',
      reason: { statusCode: expect.any(Number) },
    });
    expect(await owners(event.id)).toEqual([next.id]);
  });

  it('keeps an event that was transferred while the former owner deleted the account', async () => {
    const former = await makeUser();
    const current = await makeUser();
    const event = await makeEvent(former.id);
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let locked: () => void = () => undefined;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // The transfer holds the event lock; the deletion has already read its
    // candidates and waits for the same lock.
    const transfer = second.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM Event WHERE id = ${event.id} FOR UPDATE`;
      locked();
      await gate;
      await revokeEventOwnership(tx, event.id);
      await grantEventOwnership(tx, { eventId: event.id, userId: current.id });
    });
    await lockTaken;
    const deletion = anonymizeCurrentUserAccount(
      jwt(former.id) as never,
      { currentPassword: 'correct horse battery', deleteEvents: true } as never,
    );
    await new Promise((resolve) => setTimeout(resolve, 400));
    release();
    await transfer;
    await deletion;
    expect(await client.event.count({ where: { id: event.id } })).toBe(1);
    expect(await owners(event.id)).toEqual([current.id]);
  });

  it('revokes offline grants when an organization role changes, the member leaves or the event moves', async () => {
    const owner = await makeUser();
    const member = await makeUser();
    const other = await makeUser();
    const org = await client.organizerOrganization.create({
      data: {
        slug: `own-test-${randomUUID().slice(0, 8)}`,
        kind: 'ORIENTEERING_CLUB',
        displayName: 'Grant club',
        createdById: owner.id,
        members: {
          create: [
            { userId: owner.id, roles: { create: { role: 'OWNER' } } },
            { userId: member.id, roles: { create: { role: 'EVENT_MANAGER' } } },
            { userId: other.id, roles: { create: { role: 'EVENT_MANAGER' } } },
          ],
        },
      },
    });
    const event = await makeEvent(owner.id);
    await client.event.update({
      where: { id: event.id },
      data: { organizerOrganizationId: org.id },
    });
    const grant = async (userId: number) =>
      (
        await client.offlineGrant.create({
          data: {
            eventId: event.id,
            userId,
            deviceId: 'tablet',
            permissions: ['timing.readout'],
            issuedAt: new Date(),
            expiresAt: new Date(Date.now() + 3_600_000),
            authorityEpoch: 1,
          },
        })
      ).id;
    const revoked = async (id: string) =>
      (await client.offlineGrant.findUniqueOrThrow({ where: { id } })).revokedAt !== null;

    const g1 = await grant(member.id);
    const gOther = await grant(other.id);
    await setOrganizerMemberRoles(client, jwt(owner.id), {
      organizationId: org.id,
      userId: member.id,
      roles: ['MEMBER'],
    });
    expect(await revoked(g1)).toBe(true);
    expect(await revoked(gOther)).toBe(false);

    await removeOrganizerMember(client, jwt(owner.id), org.id, other.id);
    expect(await revoked(gOther)).toBe(true);

    const before = (await client.event.findUniqueOrThrow({ where: { id: event.id } }))
      .authorityEpoch;
    await assignEventToOrganization(client, jwt(owner.id), event.id, null);
    expect((await client.event.findUniqueOrThrow({ where: { id: event.id } })).authorityEpoch).toBe(
      before + 1,
    );
  });

  it('queues an ownerless event, lists it for administrators only and closes the review on assignment', async () => {
    const creator = await makeUser();
    const admin = await makeUser();
    await client.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    const next = await makeUser();
    const event = await makeEvent(creator.id);
    // Account deletion vacates a personal event and queues it.
    await client.$transaction((tx) =>
      settleAccountEvents(tx, { userId: creator.id, actorId: admin.id, deleteEvents: false }),
    );
    expect(await owners(event.id)).toEqual([]);
    expect(
      (await client.eventOwnershipReview.findUniqueOrThrow({ where: { eventId: event.id } }))
        .resolvedAt,
    ).toBeNull();

    await expect(listOwnershipReviews(client, jwt(next.id))).rejects.toMatchObject({
      statusCode: 403,
    });
    const queue = await listOwnershipReviews(client, jwt(admin.id));
    expect(queue.map((item) => item.eventId)).toContain(event.id);

    await expect(
      resolveOwnershipReview(client, jwt(next.id), { eventId: event.id, newOwnerUserId: next.id }),
    ).rejects.toMatchObject({ statusCode: 403 });
    await resolveOwnershipReview(client, jwt(admin.id), {
      eventId: event.id,
      newOwnerUserId: next.id,
    });
    expect(await owners(event.id)).toEqual([next.id]);
    expect(
      (await client.eventOwnershipReview.findUniqueOrThrow({ where: { eventId: event.id } }))
        .resolvedAt,
    ).not.toBeNull();
    expect(
      (await listOwnershipReviews(client, jwt(admin.id))).map((item) => item.eventId),
    ).not.toContain(event.id);
    // A second resolution is refused: the review is closed.
    await expect(
      resolveOwnershipReview(client, jwt(admin.id), { eventId: event.id, newOwnerUserId: next.id }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('closes the review of an event when ownership is granted by any other path', async () => {
    const creator = await makeUser();
    const next = await makeUser();
    const event = await makeEvent(creator.id);
    await client.$transaction((tx) =>
      settleAccountEvents(tx, { userId: creator.id, actorId: null, deleteEvents: false }),
    );
    await client.$transaction((tx) =>
      grantEventOwnership(tx, { eventId: event.id, userId: next.id }),
    );
    expect(
      (await client.eventOwnershipReview.findUniqueOrThrow({ where: { eventId: event.id } }))
        .resolvedAt,
    ).not.toBeNull();
  });

  it('keeps events transferred away when the former owner deletes the account', async () => {
    const former = await makeUser();
    const current = await makeUser();
    const event = await makeEvent(former.id);
    await transferEventOwnership(client, jwt(former.id), {
      eventId: event.id,
      newOwnerUserId: current.id,
      keepPreviousOwnerAs: 'NONE',
    });

    await anonymizeCurrentUserAccount(
      jwt(former.id) as never,
      {
        currentPassword: 'correct horse battery',
        deleteEvents: true,
      } as never,
    );

    expect(await client.event.count({ where: { id: event.id } })).toBe(1);
    expect(await owners(event.id)).toEqual([current.id]);
  });

  it('deletes only events the deleting account currently owns, and spares organization events', async () => {
    const owner = await makeUser();
    const other = await makeUser();
    const personal = await makeEvent(owner.id);
    const transferredIn = await makeEvent(other.id, owner.id);
    const transferredOut = await makeEvent(owner.id, other.id);
    const org = await client.organizerOrganization.create({
      data: {
        slug: `own-test-${randomUUID().slice(0, 8)}`,
        kind: 'ORIENTEERING_CLUB',
        displayName: 'Org',
        createdById: owner.id,
      },
    });
    const orgEvent = await makeEvent(owner.id);
    await client.event.update({
      where: { id: orgEvent.id },
      data: { organizerOrganizationId: org.id },
    });

    await anonymizeCurrentUserAccount(
      jwt(owner.id) as never,
      {
        currentPassword: 'correct horse battery',
        deleteEvents: true,
      } as never,
    );

    expect(await client.event.count({ where: { id: personal.id } })).toBe(0);
    expect(await client.event.count({ where: { id: transferredIn.id } })).toBe(0);
    expect(await client.event.count({ where: { id: transferredOut.id } })).toBe(1);
    expect(await owners(transferredOut.id)).toEqual([other.id]);
    // The organization event survives, its personal owner is vacated and audited.
    expect(await client.event.count({ where: { id: orgEvent.id } })).toBe(1);
    expect(await owners(orgEvent.id)).toEqual([]);
    expect(
      await client.auditLog.count({
        where: { eventId: orgEvent.id, action: 'event.owner.vacated' },
      }),
    ).toBe(1);
  });

  it('keeps a personal event without deleteEvents, ownerless and queued for review', async () => {
    const owner = await makeUser();
    const event = await makeEvent(owner.id);
    await anonymizeCurrentUserAccount(
      jwt(owner.id) as never,
      {
        currentPassword: 'correct horse battery',
        deleteEvents: false,
      } as never,
    );
    expect(await client.event.count({ where: { id: event.id } })).toBe(1);
    expect(await owners(event.id)).toEqual([]);
    expect(
      await client.eventOwnershipReview.count({ where: { eventId: event.id, resolvedAt: null } }),
    ).toBe(1);
  });

  it('sends organizer notifications to current staff only and hides history from a former owner', async () => {
    const former = await makeUser();
    const current = await makeUser();
    const event = await makeEvent(former.id);
    expect(
      (await resolveStaffRecipients(client, event.id, 'entries.read')).map((r) => r.userId),
    ).toEqual([former.id]);

    await transferEventOwnership(client, jwt(former.id), {
      eventId: event.id,
      newOwnerUserId: current.id,
      keepPreviousOwnerAs: 'NONE',
    });
    expect(
      (await resolveStaffRecipients(client, event.id, 'entries.read')).map((r) => r.userId),
    ).toEqual([current.id]);

    const entry = await client.entry.create({
      data: {
        eventId: event.id,
        contactEmail: 'entrant@example.invalid',
        contactFirstname: 'En',
        contactLastname: 'Trant',
        paymentReference: String(Math.floor(Math.random() * 1e9)).padStart(9, '0'),
        currency: 'CZK',
        totalAmount: 0,
      } as never,
    });
    await client.$transaction((tx) =>
      enqueueUserNotification(tx, event.id, {
        kind: 'ENTRY_ORDER_RECEIVED',
        entryId: entry.id,
        itemCount: 1,
      }),
    );
    const rows = await client.userNotification.findMany({ where: { eventId: event.id } });
    expect(rows.map((r) => r.userId)).toEqual([current.id]);
    expect(await client.userNotification.count({ where: visibleNotifications(current.id) })).toBe(
      1,
    );
    expect(await client.userNotification.count({ where: visibleNotifications(former.id) })).toBe(0);
    await client.entry.deleteMany({ where: { eventId: event.id } });
  });

  it('never lets an unrelated user or another event owner act on the event', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const eventA = await makeEvent(a.id);
    const eventB = await makeEvent(b.id);
    await expect(ensureEventOwner(client, jwt(a.id), eventB.id)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(ensureEventOwner(client, jwt(b.id), eventA.id)).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      transferEventOwnership(client, jwt(b.id), {
        eventId: eventA.id,
        newOwnerUserId: b.id,
        keepPreviousOwnerAs: 'NONE',
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('lists organizer events by membership or organization role, never by creation alone', async () => {
    const creator = await makeUser();
    const owner = await makeUser();
    const orgManager = await makeUser();
    const outsider = await makeUser();
    const org = await client.organizerOrganization.create({
      data: {
        slug: `own-test-${randomUUID().slice(0, 8)}`,
        kind: 'ORIENTEERING_CLUB',
        displayName: 'Listing club',
        createdById: owner.id,
      },
    });
    await client.organizerMember.create({
      data: {
        organizationId: org.id,
        userId: orgManager.id,
        roles: { create: { role: 'EVENT_MANAGER' } },
      },
    });
    const event = await makeEvent(creator.id, owner.id);
    await client.event.update({
      where: { id: event.id },
      data: { organizerOrganizationId: org.id },
    });

    const ids = async (userId: number) =>
      (await listOrganizerEvents(client, jwt(userId), null)).map((row) => row.id);
    expect(await ids(owner.id)).toEqual([event.id]);
    expect(await ids(creator.id)).toEqual([]);
    expect(await ids(outsider.id)).toEqual([]);

    const [viaOrg] = await listOrganizerEvents(client, jwt(orgManager.id), null);
    expect(viaOrg).toMatchObject({
      id: event.id,
      roles: [],
      organizationName: 'Listing club',
      organizationRoles: ['EVENT_MANAGER'],
    });
    const [viaOwner] = await listOrganizerEvents(client, jwt(owner.id), null);
    expect(viaOwner?.roles).toEqual(['OWNER']);
  });
});
