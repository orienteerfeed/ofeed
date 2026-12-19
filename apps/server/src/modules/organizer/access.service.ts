import {
  canInEvent,
  canInOrganization,
  eventPermissionsFor,
  type AuthorizationSubject,
  type EventPermission,
  type EventRole,
  type OrganizationPermission,
  type OrganizationRole,
} from '@repo/event-core';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AuthzError, isDelegatedAuth, type AuthzAuthContext } from '../../utils/authz.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

export interface EventAccess {
  userId: number;
  eventId: string;
  organizationId: string | null;
  subject: AuthorizationSubject;
  permissions: ReadonlySet<EventPermission>;
}

/**
 * Only user (JWT) sessions are evaluated here. Event basic credentials
 * (`eventBasic`, used by QuickEvent/MeOS uploads) keep their existing,
 * narrower checks in the upload modules and never reach staff permissions.
 */
export function requireUserId(auth: AuthzAuthContext | null | undefined): number {
  if (!auth || !auth.isAuthenticated) {
    throw new AuthzError('Unauthorized: No credentials provided', 401);
  }
  if (auth.type === 'eventBasic') {
    throw new AuthzError('Event credentials cannot manage staff or organizations', 403);
  }
  const raw = auth.userId;
  const userId = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof userId !== 'number' || !Number.isSafeInteger(userId) || userId <= 0) {
    throw new AuthzError('Unauthorized: No credentials provided', 401);
  }
  return userId;
}

async function platformRole(
  db: Db,
  userId: number,
  auth: AuthzAuthContext | null | undefined,
): Promise<'USER' | 'ADMIN'> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true, deletedAt: true },
  });
  if (!user || user.deletedAt) throw new AuthzError('User unavailable', 401);
  // A connected application never acts with platform administration (ADR 0035).
  if (isDelegatedAuth(auth)) return 'USER';
  return user.role === 'ADMIN' ? 'ADMIN' : 'USER';
}

/**
 * Loads the subject's roles for one event (and its owning organization only).
 * Events without any OWNER membership (created before the backfill or by
 * legacy paths) treat `authorId` as owner so existing workflows keep working.
 */
export async function loadEventAccess(
  db: Db,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
): Promise<EventAccess> {
  const userId = requireUserId(auth);
  const event = await db.event.findUnique({
    where: { id: eventId },
    select: {
      id: true,
      authorId: true,
      organizerOrganizationId: true,
      members: {
        where: { OR: [{ userId }, { roles: { some: { role: 'OWNER' } } }] },
        select: { userId: true, roles: { select: { role: true } } },
      },
    },
  });
  if (!event) throw new AuthzError('Event not found', 404);

  const hasOwnerMembership = event.members.some((member) =>
    member.roles.some((role) => role.role === 'OWNER'),
  );
  const eventRoles = new Set<EventRole>(
    event.members
      .filter((member) => member.userId === userId)
      .flatMap((member) => member.roles.map((role) => role.role as EventRole)),
  );
  if (!hasOwnerMembership && event.authorId === userId) eventRoles.add('OWNER');

  const organizationRoles: Record<string, OrganizationRole[]> = {};
  if (event.organizerOrganizationId) {
    const membership = await db.organizerMember.findUnique({
      where: { organizationId_userId: { organizationId: event.organizerOrganizationId, userId } },
      select: { roles: { select: { role: true } } },
    });
    if (membership) {
      organizationRoles[event.organizerOrganizationId] = membership.roles.map(
        (role) => role.role as OrganizationRole,
      );
    }
  }

  const subject: AuthorizationSubject = {
    userId,
    platformRole: await platformRole(db, userId, auth),
    organizationRoles,
    eventRoles: { [event.id]: [...eventRoles] },
  };
  const scope = { eventId: event.id, organizationId: event.organizerOrganizationId };
  return {
    userId,
    eventId: event.id,
    organizationId: event.organizerOrganizationId,
    subject,
    permissions: eventPermissionsFor(subject, scope),
  };
}

export async function requireEventPermission(
  db: Db,
  auth: AuthzAuthContext | null | undefined,
  eventId: string,
  permission: EventPermission,
): Promise<EventAccess> {
  const access = await loadEventAccess(db, auth, eventId);
  const decision = canInEvent(
    access.subject,
    { eventId: access.eventId, organizationId: access.organizationId },
    permission,
  );
  if (!decision.allowed) {
    // Hide existence from users with no relation to the event at all.
    const status = access.permissions.size === 0 ? 404 : 403;
    throw new AuthzError(
      status === 404 ? 'Event not found' : 'Not authorized for this event',
      status,
    );
  }
  return access;
}

export interface OrganizationAccess {
  userId: number;
  organizationId: string;
  subject: AuthorizationSubject;
  roles: readonly OrganizationRole[];
}

export async function loadOrganizationAccess(
  db: Db,
  auth: AuthzAuthContext | null | undefined,
  organizationId: string,
): Promise<OrganizationAccess> {
  const userId = requireUserId(auth);
  const organization = await db.organizerOrganization.findUnique({
    where: { id: organizationId },
    select: {
      id: true,
      archivedAt: true,
      members: { where: { userId }, select: { roles: { select: { role: true } } } },
    },
  });
  if (!organization) throw new AuthzError('Organization not found', 404);
  const roles = (organization.members[0]?.roles ?? []).map((role) => role.role as OrganizationRole);
  const subject: AuthorizationSubject = {
    userId,
    platformRole: await platformRole(db, userId, auth),
    organizationRoles: { [organization.id]: roles },
    eventRoles: {},
  };
  return { userId, organizationId: organization.id, subject, roles };
}

export async function requireOrganizationPermission(
  db: Db,
  auth: AuthzAuthContext | null | undefined,
  organizationId: string,
  permission: OrganizationPermission,
): Promise<OrganizationAccess> {
  const access = await loadOrganizationAccess(db, auth, organizationId);
  const decision = canInOrganization(access.subject, access.organizationId, permission);
  if (!decision.allowed) {
    const status = access.roles.length === 0 && access.subject.platformRole !== 'ADMIN' ? 404 : 403;
    throw new AuthzError(
      status === 404 ? 'Organization not found' : 'Not authorized for this organization',
      status,
    );
  }
  return access;
}
