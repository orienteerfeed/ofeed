import { CombinedGraphQLErrors } from '@apollo/client';
import {
  assignableEventStaffRoleSchema,
  organizerRoleSchema,
  type EventStaffRole,
  type OrganizerRole,
} from '@repo/shared';

export const ORGANIZER_ROLES: readonly OrganizerRole[] =
  organizerRoleSchema.options;
/** Event staff roles grantable by role edits and invitations (never OWNER). */
export const ASSIGNABLE_EVENT_STAFF_ROLES: readonly EventStaffRole[] =
  assignableEventStaffRoleSchema.options;

/** Sections of the organization detail page (`?tab=`). */
export const ORGANIZATION_TABS = [
  'details',
  'members',
  'bank-accounts',
  'events',
] as const;
export type OrganizationTab = (typeof ORGANIZATION_TABS)[number];

export type ApiErrorKind =
  'notFound' | 'forbidden' | 'unauthenticated' | 'conflict' | 'other';

export interface ApiErrorInfo {
  kind: ApiErrorKind;
  /** Best available server message; never contains request payloads. */
  message: string;
  status: number | null;
}

function readStatus(extensions: Record<string, unknown> | undefined) {
  const http = extensions?.['http'];
  if (http && typeof http === 'object' && 'status' in http) {
    const status = (http as { status: unknown }).status;
    return typeof status === 'number' ? status : null;
  }
  return null;
}

function readOriginalMessage(extensions: Record<string, unknown> | undefined) {
  const original = extensions?.['originalError'];
  if (original && typeof original === 'object' && 'message' in original) {
    const message = (original as { message: unknown }).message;
    return typeof message === 'string' && message ? message : null;
  }
  return null;
}

/**
 * Normalizes Apollo errors of the organizer API. Authorization errors carry
 * `extensions.code` + `extensions.http.status`; other service errors are
 * masked by the server outside development, where only the original message
 * in `extensions.originalError` (development) reveals the reason.
 */
export function describeApiError(error: unknown): ApiErrorInfo {
  if (CombinedGraphQLErrors.is(error)) {
    const first = error.errors[0];
    const extensions = first?.extensions as Record<string, unknown> | undefined;
    const code =
      typeof extensions?.['code'] === 'string' ? extensions['code'] : '';
    const status = readStatus(extensions);
    const message =
      readOriginalMessage(extensions) ?? first?.message ?? error.message;
    let kind: ApiErrorKind = 'other';
    if (code === 'NOT_FOUND' || status === 404) kind = 'notFound';
    else if (code === 'FORBIDDEN' || status === 403) kind = 'forbidden';
    else if (code === 'UNAUTHENTICATED' || status === 401)
      kind = 'unauthenticated';
    else if (code === 'CONFLICT' || status === 409) kind = 'conflict';
    return { kind, message, status };
  }
  if (error instanceof Error) {
    return { kind: 'other', message: error.message, status: null };
  }
  return { kind: 'other', message: String(error), status: null };
}

/** Server-side last-owner protection (`ConflictError`, HTTP 409). */
export function isLastOwnerError(info: ApiErrorInfo): boolean {
  return (
    info.kind === 'conflict' ||
    /at least one owner|last owner leaves/i.test(info.message)
  );
}

/** True when the member is the only organization owner. */
export function isSoleOwner(
  members: ReadonlyArray<{ userId: number; roles: readonly string[] }>,
  userId: number
): boolean {
  const owners = members.filter(member => member.roles.includes('OWNER'));
  return owners.length === 1 && owners[0]?.userId === userId;
}

/**
 * What the current user may do inside an organization, derived from
 * `myRoles`. Mirrors `ORGANIZATION_ROLE_PERMISSIONS` in `@repo/event-core`
 * for navigation only; the server evaluates every operation again.
 */
export interface OrganizationCapabilities {
  update: boolean;
  archive: boolean;
  readMembers: boolean;
  manageMembers: boolean;
  assignOwner: boolean;
  readFinance: boolean;
  manageFinance: boolean;
  createEvents: boolean;
}

export function organizationCapabilities(
  roles: readonly OrganizerRole[]
): OrganizationCapabilities {
  const has = (...wanted: OrganizerRole[]) =>
    wanted.some(role => roles.includes(role));
  return {
    update: has('OWNER', 'ADMINISTRATOR'),
    archive: has('OWNER'),
    readMembers: has(
      'OWNER',
      'ADMINISTRATOR',
      'EVENT_MANAGER',
      'FINANCE_MANAGER'
    ),
    manageMembers: has('OWNER', 'ADMINISTRATOR'),
    assignOwner: has('OWNER'),
    readFinance: has('OWNER', 'ADMINISTRATOR', 'FINANCE_MANAGER'),
    manageFinance: has('OWNER', 'ADMINISTRATOR', 'FINANCE_MANAGER'),
    createEvents: has('OWNER', 'ADMINISTRATOR', 'EVENT_MANAGER'),
  };
}

/** Absolute accept link for a one-time invitation token. */
export function invitationAcceptUrl(
  kind: 'organization' | 'event',
  token: string,
  origin: string = window.location.origin
): string {
  return `${origin}/organizer/invitations/${kind}/${encodeURIComponent(token)}`;
}

/** Orders roles by their registry order so labels stay stable. */
export function sortRoles<T extends string>(
  roles: readonly T[],
  order: readonly T[]
): T[] {
  return [...roles].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
