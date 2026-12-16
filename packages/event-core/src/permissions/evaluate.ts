import {
  EVENT_ROLE_PERMISSIONS,
  ORGANIZATION_ROLE_EVENT_PERMISSIONS,
  ORGANIZATION_ROLE_PERMISSIONS,
  type EventPermission,
  type EventRole,
  type OrganizationPermission,
  type OrganizationRole,
} from './registry.js';

export type PlatformRole = 'USER' | 'ADMIN';

/** Everything the evaluator needs about the acting user, resolved by the caller. */
export interface AuthorizationSubject {
  userId: number;
  platformRole: PlatformRole;
  /** Organization id → roles held in that organization. */
  organizationRoles: Readonly<Record<string, readonly OrganizationRole[]>>;
  /** Event id → roles held in that event. */
  eventRoles: Readonly<Record<string, readonly EventRole[]>>;
}

/** The event being accessed: its owning organization, if any. */
export interface EventScope {
  eventId: string;
  organizationId: string | null;
}

export type Decision =
  | { allowed: true; via: 'platform-admin' | 'event-role' | 'organization-role'; role?: string }
  | { allowed: false; reason: 'no-matching-role' };

const DENY: Decision = { allowed: false, reason: 'no-matching-role' };

/**
 * Platform administrators keep the existing behavior of `ensureEventOwnerOrAdmin`:
 * they may read and support any event, but this evaluator does not let them
 * act as cashdesk or approve results unless they hold an event role.
 */
const PLATFORM_ADMIN_EVENT_PERMISSIONS: ReadonlySet<EventPermission> = new Set<EventPermission>([
  'event.read',
  'event.update',
  'event.delete',
  'event.members.read',
  'event.members.manage',
  'event.ownership.transfer',
  'event.integrations.manage',
  'entries.read',
  'competitors.read',
  'courses.read',
  'startlist.read',
  'results.read',
  'payments.read',
  'audit.read',
]);

export function eventPermissionsFor(
  subject: AuthorizationSubject,
  scope: EventScope
): ReadonlySet<EventPermission> {
  const granted = new Set<EventPermission>();
  for (const role of subject.eventRoles[scope.eventId] ?? []) {
    for (const permission of EVENT_ROLE_PERMISSIONS[role]) granted.add(permission);
  }
  if (scope.organizationId !== null) {
    for (const role of subject.organizationRoles[scope.organizationId] ?? []) {
      for (const permission of ORGANIZATION_ROLE_EVENT_PERMISSIONS[role]) granted.add(permission);
    }
  }
  if (subject.platformRole === 'ADMIN') {
    for (const permission of PLATFORM_ADMIN_EVENT_PERMISSIONS) granted.add(permission);
  }
  return granted;
}

export function canInEvent(
  subject: AuthorizationSubject,
  scope: EventScope,
  permission: EventPermission
): Decision {
  for (const role of subject.eventRoles[scope.eventId] ?? []) {
    if (EVENT_ROLE_PERMISSIONS[role].includes(permission)) {
      return { allowed: true, via: 'event-role', role };
    }
  }
  if (scope.organizationId !== null) {
    for (const role of subject.organizationRoles[scope.organizationId] ?? []) {
      if (ORGANIZATION_ROLE_EVENT_PERMISSIONS[role].includes(permission)) {
        return { allowed: true, via: 'organization-role', role };
      }
    }
  }
  if (subject.platformRole === 'ADMIN' && PLATFORM_ADMIN_EVENT_PERMISSIONS.has(permission)) {
    return { allowed: true, via: 'platform-admin' };
  }
  return DENY;
}

export function canInOrganization(
  subject: AuthorizationSubject,
  organizationId: string,
  permission: OrganizationPermission
): Decision {
  for (const role of subject.organizationRoles[organizationId] ?? []) {
    if (ORGANIZATION_ROLE_PERMISSIONS[role].includes(permission)) {
      return { allowed: true, via: 'organization-role', role };
    }
  }
  if (subject.platformRole === 'ADMIN' && permission === 'organization.read') {
    return { allowed: true, via: 'platform-admin' };
  }
  return DENY;
}

/**
 * Privilege-escalation guard: a member manager may grant an event role only
 * when every permission of that role is already held by the actor in the same
 * event. `OWNER` is never granted this way; it moves only through an
 * explicit ownership transfer.
 */
export function canAssignEventRole(
  actor: AuthorizationSubject,
  scope: EventScope,
  role: EventRole
): Decision {
  if (role === 'OWNER') return DENY;
  const manage = canInEvent(actor, scope, 'event.members.manage');
  if (!manage.allowed) return manage;
  const held = eventPermissionsFor(actor, scope);
  const isOwnerLike =
    (actor.eventRoles[scope.eventId] ?? []).some(
      candidate => candidate === 'OWNER' || candidate === 'EVENT_DIRECTOR'
    ) || isOrganizationManager(actor, scope);
  if (isOwnerLike) return manage;
  return EVENT_ROLE_PERMISSIONS[role].every(permission => held.has(permission)) ? manage : DENY;
}

/** Organization owners/administrators may staff any role except OWNER on their events. */
function isOrganizationManager(actor: AuthorizationSubject, scope: EventScope): boolean {
  if (scope.organizationId === null) return false;
  return (actor.organizationRoles[scope.organizationId] ?? []).some(
    role => role === 'OWNER' || role === 'ADMINISTRATOR' || role === 'EVENT_MANAGER'
  );
}

/** Same guard for organization roles: only owners create owners. */
export function canAssignOrganizationRole(
  actor: AuthorizationSubject,
  organizationId: string,
  role: OrganizationRole
): Decision {
  const manage = canInOrganization(actor, organizationId, 'organization.members.manage');
  if (!manage.allowed) return manage;
  if (role === 'OWNER') {
    const isOwner = (actor.organizationRoles[organizationId] ?? []).includes('OWNER');
    return isOwner ? manage : DENY;
  }
  return manage;
}
