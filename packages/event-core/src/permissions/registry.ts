/**
 * Typed permission registry and role matrix.
 *
 * Authorization is evaluated in three scopes: platform, organization and
 * event. Every check is default-deny: a permission is granted only when a role
 * held by the subject in a matching scope lists it. Frontend use of these
 * helpers is for user experience only; servers must evaluate them again.
 */

export const ORGANIZATION_PERMISSIONS = [
  'organization.read',
  'organization.update',
  'organization.delete',
  'organization.members.read',
  'organization.members.manage',
  'organization.integrations.manage',
  'organization.finance.read',
  'organization.finance.manage',
  'organization.events.create',
  'organization.audit.read',
] as const;

export const EVENT_PERMISSIONS = [
  'event.read',
  'event.update',
  'event.delete',
  'event.members.read',
  'event.members.manage',
  'event.ownership.transfer',
  'event.integrations.manage',
  'entries.read',
  'entries.create',
  'entries.update',
  'entries.import',
  'competitors.read',
  'competitors.update',
  'competitors.cards.assign',
  'courses.read',
  'courses.manage',
  'startlist.read',
  'startlist.generate',
  'startlist.modify',
  'startlist.publish',
  'startlist.lock',
  'start.record',
  'timing.readout',
  'timing.punch.ingest',
  'devices.manage',
  'results.read',
  'results.correct',
  'results.approve',
  'results.publish',
  'payments.read',
  'payments.collect',
  'payments.refund',
  /** Refunds up to the cash desk limit of the event; `payments.refund` has no limit. */
  'payments.refund.limited',
  'cashdesk.close',
  /**
   * Works in the race office without an open cash desk and may waive the fee.
   * Cash always needs an open cash desk, also with this permission.
   */
  'cashdesk.optional',
  'reports.print',
  'offline.prepare',
  'audit.read',
] as const;

export type OrganizationPermission = (typeof ORGANIZATION_PERMISSIONS)[number];
export type EventPermission = (typeof EVENT_PERMISSIONS)[number];
export type Permission = OrganizationPermission | EventPermission;

export const ORGANIZATION_ROLES = [
  'OWNER',
  'ADMINISTRATOR',
  'EVENT_MANAGER',
  'FINANCE_MANAGER',
  'MEMBER',
] as const;
export type OrganizationRole = (typeof ORGANIZATION_ROLES)[number];

export const EVENT_ROLES = [
  'OWNER',
  'EVENT_DIRECTOR',
  'REFEREE',
  'TIMING',
  'STARTER',
  'FINISH_OPERATOR',
  'EVENT_OFFICE',
  'CASHDESK_OPERATOR',
  'COURSE_SETTER',
  'COMMENTATOR',
  'VIEWER',
] as const;
export type EventRole = (typeof EVENT_ROLES)[number];

const ALL_EVENT: readonly EventPermission[] = EVENT_PERMISSIONS;

const READ_EVENT: readonly EventPermission[] = [
  'event.read',
  'competitors.read',
  'courses.read',
  'startlist.read',
  'results.read',
];

/**
 * Event role matrix. `event.ownership.transfer` and `event.delete` belong to
 * the owner only; the event director runs operations but cannot remove the
 * owner or delete the event.
 */
export const EVENT_ROLE_PERMISSIONS: Readonly<Record<EventRole, readonly EventPermission[]>> = {
  OWNER: ALL_EVENT,
  EVENT_DIRECTOR: ALL_EVENT.filter(
    permission => permission !== 'event.ownership.transfer' && permission !== 'event.delete'
  ),
  REFEREE: [
    ...READ_EVENT,
    'entries.read',
    'event.members.read',
    'results.correct',
    'results.approve',
    'results.publish',
    'startlist.lock',
    'reports.print',
    'audit.read',
  ],
  TIMING: [
    ...READ_EVENT,
    'entries.read',
    'competitors.update',
    'competitors.cards.assign',
    'startlist.generate',
    'startlist.modify',
    'startlist.publish',
    'start.record',
    'timing.readout',
    'timing.punch.ingest',
    'devices.manage',
    'cashdesk.optional',
    'reports.print',
    'offline.prepare',
  ],
  STARTER: [...READ_EVENT, 'start.record', 'reports.print'],
  FINISH_OPERATOR: [...READ_EVENT, 'timing.readout', 'timing.punch.ingest', 'reports.print'],
  EVENT_OFFICE: [
    ...READ_EVENT,
    'entries.read',
    'entries.create',
    'entries.update',
    'competitors.update',
    'competitors.cards.assign',
    'payments.read',
    // The office opens the cash desk before it enters anybody (ADR 0029).
    'payments.collect',
    'cashdesk.close',
    'reports.print',
  ],
  CASHDESK_OPERATOR: [
    'event.read',
    'competitors.read',
    'competitors.update',
    'competitors.cards.assign',
    'entries.read',
    'entries.create',
    'entries.update',
    'payments.read',
    'payments.collect',
    'payments.refund.limited',
    'cashdesk.close',
    'reports.print',
  ],
  COURSE_SETTER: [...READ_EVENT, 'courses.manage'],
  COMMENTATOR: [...READ_EVENT],
  VIEWER: [...READ_EVENT],
};

export const ORGANIZATION_ROLE_PERMISSIONS: Readonly<
  Record<OrganizationRole, readonly OrganizationPermission[]>
> = {
  OWNER: ORGANIZATION_PERMISSIONS,
  ADMINISTRATOR: ORGANIZATION_PERMISSIONS.filter(
    permission => permission !== 'organization.delete'
  ),
  EVENT_MANAGER: ['organization.read', 'organization.members.read', 'organization.events.create'],
  FINANCE_MANAGER: [
    'organization.read',
    'organization.members.read',
    'organization.finance.read',
    'organization.finance.manage',
  ],
  MEMBER: ['organization.read'],
};

/**
 * Event permissions an organization role carries into events owned by that
 * organization. Membership alone (MEMBER) grants nothing inside events;
 * operational, financial and result permissions always require an event role.
 */
export const ORGANIZATION_ROLE_EVENT_PERMISSIONS: Readonly<
  Record<OrganizationRole, readonly EventPermission[]>
> = {
  OWNER: ['event.read', 'event.update', 'event.members.read', 'event.members.manage', 'audit.read'],
  ADMINISTRATOR: [
    'event.read',
    'event.update',
    'event.members.read',
    'event.members.manage',
    'audit.read',
  ],
  EVENT_MANAGER: ['event.read', 'event.update', 'event.members.read', 'event.members.manage'],
  FINANCE_MANAGER: ['event.read', 'payments.read'],
  MEMBER: [],
};

export function isEventPermission(value: string): value is EventPermission {
  return (EVENT_PERMISSIONS as readonly string[]).includes(value);
}

export function isOrganizationPermission(value: string): value is OrganizationPermission {
  return (ORGANIZATION_PERMISSIONS as readonly string[]).includes(value);
}

export function isEventRole(value: string): value is EventRole {
  return (EVENT_ROLES as readonly string[]).includes(value);
}

export function isOrganizationRole(value: string): value is OrganizationRole {
  return (ORGANIZATION_ROLES as readonly string[]).includes(value);
}
