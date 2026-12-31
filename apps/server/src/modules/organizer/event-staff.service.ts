import { eventPermissionWhere } from './recipients.js';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { canAssignEventRole, type EventRole } from '@repo/event-core';
import {
  acceptInvitationInputSchema,
  eventInvitationInputSchema,
  setEventMemberRolesInputSchema,
  transferEventOwnershipInputSchema,
} from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ConflictError, ValidationError } from '../../exceptions/index.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import {
  loadEventAccess,
  requireEventPermission,
  requireOrganizationPermission,
  requireUserId,
} from './access.service.js';
import { writeAudit } from './audit.js';
import {
  bumpAuthorityEpoch,
  findEventOwnerUserId,
  grantEventOwnership,
  revokeEventOwnership,
  revokeUserOfflineGrants,
  staffEventWhere,
} from './ownership.js';
import { hashInvitationToken, INVITATION_TTL_MS } from './organizer.service.js';

type Tx = Prisma.TransactionClient;

function parse<T extends z.ZodType>(schema: T, input: unknown, label: string): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const detail = result.error.issues
    .map((issue) => `${issue.path.map(String).join('.') || label}: ${issue.message}`)
    .join('; ');
  throw new ValidationError(`Invalid ${label}: ${detail}`);
}

async function lockEvent(tx: Tx, eventId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM Event WHERE id = ${eventId} FOR UPDATE`;
}

/**
 * Staff mutations check permission before the transaction for a fast refusal,
 * but only this check counts: it runs after the event row lock, in a
 * READ COMMITTED transaction, so it sees every ownership or role change that
 * committed while this request waited for the lock (two concurrent transfers
 * from the same owner can no longer both succeed).
 */
const FRESH_READS = { isolationLevel: 'ReadCommitted' } as const;
async function reverifyUnderLock(
  tx: Tx,
  auth: AuthzAuthContext,
  eventId: string,
  permission: Parameters<typeof requireEventPermission>[3],
) {
  await lockEvent(tx, eventId);
  return requireEventPermission(tx, auth, eventId, permission);
}

/** Effective permissions for the current user; drives navigation, not security. */
export async function myEventPermissions(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
) {
  const access = await loadEventAccess(db, auth, eventId);
  if (access.permissions.size === 0) throw new AuthzError('Event not found', 404);
  return {
    eventId: access.eventId,
    organizationId: access.organizationId,
    roles: [...(access.subject.eventRoles[access.eventId] ?? [])],
    permissions: [...access.permissions].sort(),
  };
}

export async function listEventMembers(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
) {
  await requireEventPermission(db, auth, eventId, 'event.members.read');
  const members = await db.eventMember.findMany({
    where: { eventId },
    select: {
      userId: true,
      createdAt: true,
      roles: { select: { role: true } },
      user: { select: { firstname: true, lastname: true, email: true } },
    },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  return members.map((member) => ({
    userId: member.userId,
    firstname: member.user.firstname,
    lastname: member.user.lastname,
    email: member.user.email,
    roles: member.roles.map((role) => role.role),
    createdAt: member.createdAt,
  }));
}

export async function setEventMemberRoles(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
) {
  const data = parse(setEventMemberRolesInputSchema, input, 'event roles');
  const access = await requireEventPermission(db, auth, data.eventId, 'event.members.manage');
  const scope = { eventId: access.eventId, organizationId: access.organizationId };
  const roles = [...new Set(data.roles)] as EventRole[];
  for (const role of roles) {
    if (!canAssignEventRole(access.subject, scope, role).allowed) {
      throw new AuthzError(`You cannot assign the ${role} role`, 403);
    }
  }
  return db.$transaction(async (tx) => {
    const current = await reverifyUnderLock(tx, auth, data.eventId, 'event.members.manage');
    for (const role of roles) {
      if (!canAssignEventRole(current.subject, scope, role).allowed) {
        throw new AuthzError(`You cannot assign the ${role} role`, 403);
      }
    }
    const target = await tx.user.findUnique({
      where: { id: data.userId },
      select: { id: true, deletedAt: true, active: true },
    });
    if (!target || target.deletedAt) throw new AuthzError('User not found', 404);
    const member = await tx.eventMember.upsert({
      where: { eventId_userId: { eventId: data.eventId, userId: data.userId } },
      create: { eventId: data.eventId, userId: data.userId, invitedById: access.userId },
      update: {},
      select: { id: true, roles: { select: { role: true } } },
    });
    const keepsOwner = member.roles.some((role) => role.role === 'OWNER');
    await tx.eventMemberRole.deleteMany({ where: { memberId: member.id, role: { not: 'OWNER' } } });
    await tx.eventMemberRole.createMany({
      data: roles.map((role) => ({ memberId: member.id, role })),
      skipDuplicates: true,
    });
    await revokeUserOfflineGrants(tx, data.eventId, data.userId);
    await writeAudit(tx, {
      actorId: access.userId,
      eventId: data.eventId,
      organizationId: access.organizationId,
      action: 'event.member.roles',
      targetType: 'user',
      targetId: String(data.userId),
      details: { from: member.roles.map((role) => role.role), to: roles },
    });
    return { userId: data.userId, roles: keepsOwner ? (['OWNER', ...roles] as const) : roles };
  }, FRESH_READS);
}

export async function removeEventMember(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  userId: number,
) {
  const access = await requireEventPermission(db, auth, eventId, 'event.members.manage');
  return db.$transaction(async (tx) => {
    await reverifyUnderLock(tx, auth, eventId, 'event.members.manage');
    const member = await tx.eventMember.findUnique({
      where: { eventId_userId: { eventId, userId } },
      select: { id: true, roles: { select: { role: true } } },
    });
    if (!member) throw new AuthzError('Member not found', 404);
    if (member.roles.some((role) => role.role === 'OWNER')) {
      throw new ConflictError('Transfer ownership before removing the event owner.');
    }
    await tx.eventMember.delete({ where: { id: member.id } });
    await revokeUserOfflineGrants(tx, eventId, userId);
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: access.organizationId,
      action: 'event.member.remove',
      targetType: 'user',
      targetId: String(userId),
    });
    return true;
  }, FRESH_READS);
}

export async function transferEventOwnership(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
) {
  const data = parse(transferEventOwnershipInputSchema, input, 'ownership transfer');
  const access = await requireEventPermission(db, auth, data.eventId, 'event.ownership.transfer');
  if (data.newOwnerUserId === access.userId) {
    throw new ValidationError('You already own this event.');
  }
  return db.$transaction(async (tx) => {
    const current = await reverifyUnderLock(tx, auth, data.eventId, 'event.ownership.transfer');
    if (data.newOwnerUserId === current.userId) {
      throw new ValidationError('You already own this event.');
    }
    const target = await tx.user.findUnique({
      where: { id: data.newOwnerUserId },
      select: { id: true, deletedAt: true, active: true },
    });
    if (!target || target.deletedAt || !target.active) {
      throw new ValidationError('The new owner must be an active user.');
    }
    const currentOwnerId = await findEventOwnerUserId(tx, data.eventId);
    if (currentOwnerId === data.newOwnerUserId) {
      throw new ValidationError('The user already owns this event.');
    }
    // Both steps run under the event row lock in one transaction: there is no
    // ownerless window, and the unique ownerEventId column backs the lock up.
    const previousOwners = await revokeEventOwnership(tx, data.eventId, {
      ...(data.keepPreviousOwnerAs === 'EVENT_DIRECTOR'
        ? { retainAs: 'EVENT_DIRECTOR' as const }
        : {}),
    });
    await grantEventOwnership(tx, {
      eventId: data.eventId,
      userId: data.newOwnerUserId,
      invitedById: access.userId,
    });
    // The creator (`createdById`) is historical authorship and stays unchanged.
    await bumpAuthorityEpoch(tx, data.eventId);
    // Event Basic credentials (QuickEvent, MeOS) are known to the former owner.
    // They are revoked with the transfer; the new owner issues a fresh password
    // (the existing generate endpoint), which is the only way integrations
    // authenticate again. A revoked password is never valid again (ADR 0034).
    const revokedCredentials = await tx.eventPassword.deleteMany({
      where: { eventId: data.eventId },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId: data.eventId,
      organizationId: access.organizationId,
      action: 'event.ownership.transfer',
      targetType: 'user',
      targetId: String(data.newOwnerUserId),
      details: {
        previousOwners,
        keepPreviousOwnerAs: data.keepPreviousOwnerAs,
        basicCredentialsRevoked: revokedCredentials.count > 0,
      },
    });
    return {
      eventId: data.eventId,
      ownerUserId: data.newOwnerUserId,
      basicCredentialsRevoked: revokedCredentials.count > 0,
    };
  }, FRESH_READS);
}

/** Moves an event into (or out of) an organization workspace. */
export async function assignEventToOrganization(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  organizationId: string | null,
) {
  const access = await requireEventPermission(db, auth, eventId, 'event.ownership.transfer');
  if (organizationId !== null) {
    await requireOrganizationPermission(db, auth, organizationId, 'organization.events.create');
  }
  return db.$transaction(async (tx) => {
    const current = await reverifyUnderLock(tx, auth, eventId, 'event.ownership.transfer');
    if (organizationId !== null) {
      await requireOrganizationPermission(tx, auth, organizationId, 'organization.events.create');
    }
    await tx.event.update({
      where: { id: eventId },
      data: { organizerOrganizationId: organizationId },
    });
    // Organization roles stop or start applying: every offline grant derived
    // from the old organization context ends (ADR 0034).
    if (current.organizationId !== organizationId) await bumpAuthorityEpoch(tx, eventId);
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: organizationId ?? access.organizationId,
      action: 'event.organization.assign',
      targetType: 'event',
      targetId: eventId,
      details: { from: access.organizationId, to: organizationId },
    });
    return { eventId, organizationId };
  }, FRESH_READS);
}

export async function createEventInvitation(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
  nowMs: number = Date.now(),
) {
  const data = parse(eventInvitationInputSchema, input, 'invitation');
  const access = await requireEventPermission(db, auth, data.eventId, 'event.members.manage');
  const scope = { eventId: access.eventId, organizationId: access.organizationId };
  const roles = [...new Set(data.roles)] as EventRole[];
  for (const role of roles) {
    if (!canAssignEventRole(access.subject, scope, role).allowed) {
      throw new AuthzError(`You cannot invite with the ${role} role`, 403);
    }
  }
  const token = randomBytes(32).toString('base64url');
  const invitation = await db.$transaction(async (tx) => {
    const created = await tx.eventInvitation.create({
      data: {
        eventId: data.eventId,
        email: data.email,
        roles,
        tokenHash: hashInvitationToken(token),
        expiresAt: new Date(nowMs + INVITATION_TTL_MS),
        invitedById: access.userId,
      },
    });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId: data.eventId,
      organizationId: access.organizationId,
      action: 'event.invitation.create',
      targetType: 'invitation',
      targetId: created.id,
      details: { roles },
    });
    return created;
  });
  return {
    id: invitation.id,
    email: invitation.email,
    roles,
    expiresAt: invitation.expiresAt,
    token,
  };
}

export async function acceptEventInvitation(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  input: unknown,
  nowMs: number = Date.now(),
) {
  const userId = requireUserId(auth);
  const { token } = parse(acceptInvitationInputSchema, input, 'invitation token');
  return db.$transaction(async (tx) => {
    const invitation = await tx.eventInvitation.findUnique({
      where: { tokenHash: hashInvitationToken(token) },
    });
    if (!invitation || invitation.status !== 'PENDING') {
      throw new AuthzError('Invitation not found or no longer valid', 404);
    }
    if (invitation.expiresAt.getTime() <= nowMs)
      throw new AuthzError('Invitation has expired', 410);
    const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!user || user.email.toLowerCase() !== invitation.email.toLowerCase()) {
      throw new AuthzError('This invitation was sent to a different email address', 403);
    }
    await lockEvent(tx, invitation.eventId);
    const roles = (Array.isArray(invitation.roles) ? invitation.roles : []).filter(
      (role): role is Exclude<EventRole, 'OWNER'> => typeof role === 'string' && role !== 'OWNER',
    );
    const member = await tx.eventMember.upsert({
      where: { eventId_userId: { eventId: invitation.eventId, userId } },
      create: { eventId: invitation.eventId, userId, invitedById: invitation.invitedById },
      update: {},
      select: { id: true },
    });
    await tx.eventMemberRole.createMany({
      data: roles.map((role) => ({ memberId: member.id, role })),
      skipDuplicates: true,
    });
    await tx.eventInvitation.update({
      where: { id: invitation.id },
      data: { status: 'ACCEPTED', acceptedById: userId },
    });
    await writeAudit(tx, {
      actorId: userId,
      eventId: invitation.eventId,
      action: 'event.invitation.accept',
      targetType: 'invitation',
      targetId: invitation.id,
      details: { roles },
    });
    return { eventId: invitation.eventId, roles };
  });
}

/**
 * Events the user can open in the organizer area, with the roles that grant
 * the access. Personal workspace: events with a direct membership or on which
 * an organization role grants `event.read`. Organization workspace: events of
 * that organization (all for event managers, else only own memberships). The
 * historical creator alone never grants a listing (ADR 0034).
 */
export async function listOrganizerEvents(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  organizationId: string | null,
) {
  const userId = requireUserId(auth);
  const select = {
    id: true,
    name: true,
    date: true,
    timezone: true,
    location: true,
    published: true,
    managementMode: true,
    organizerOrganizationId: true,
    organizerOrganization: {
      select: {
        displayName: true,
        archivedAt: true,
        members: { where: { userId }, select: { roles: { select: { role: true } } } },
      },
    },
    members: { where: { userId }, select: { roles: { select: { role: true } } } },
  } as const;
  const withRoles = <
    T extends {
      members: Array<{ roles: Array<{ role: string }> }>;
      organizerOrganization: {
        displayName: string;
        archivedAt: Date | null;
        members: Array<{ roles: Array<{ role: string }> }>;
      } | null;
    },
  >(
    rows: T[],
  ) =>
    rows.map(({ members, organizerOrganization, ...event }) => ({
      ...event,
      roles: members.flatMap((member) => member.roles.map((role) => role.role)),
      organizationName: organizerOrganization?.displayName ?? null,
      // An archived organization no longer grants roles.
      organizationRoles: organizerOrganization?.archivedAt
        ? []
        : organizerOrganization?.members.flatMap((member) =>
            member.roles.map((role) => role.role),
          ) ?? [],
    }));
  if (organizationId) {
    const access = await requireOrganizationPermission(
      db,
      auth,
      organizationId,
      'organization.read',
    );
    const managesEvents = access.roles.some((role) =>
      ['OWNER', 'ADMINISTRATOR', 'EVENT_MANAGER', 'FINANCE_MANAGER'].includes(role),
    );
    return withRoles(
      await db.event.findMany({
        where: {
          organizerOrganizationId: organizationId,
          ...(managesEvents ? {} : { members: { some: { userId } } }),
        },
        select,
        orderBy: { date: 'desc' },
        take: 200,
      }),
    );
  }
  return withRoles(
    await db.event.findMany({
      where: { OR: [staffEventWhere(userId), eventPermissionWhere(userId, 'event.read')] },
      select,
      orderBy: { date: 'desc' },
      take: 200,
    }),
  );
}
