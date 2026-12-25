import type { EventPermission } from '../permissions/registry.js';

/**
 * Event-scoped, time-limited offline authorization. The server issues and
 * signs grants while online; the workstation uses them to decide locally what
 * the operator may do while disconnected. The server re-validates every
 * command against the grant (signature, expiry, revocation, authority epoch)
 * during reconciliation, so a tampered local grant cannot authorize anything.
 */
export interface OfflineGrant {
  grantId: string;
  actorId: number;
  deviceId: string;
  eventId: string;
  organizationId: string | null;
  permissions: readonly EventPermission[];
  issuedAt: string;
  expiresAt: string;
  /** Increments when event authority moves (e.g. to an Edge runtime); fences stale grants. */
  authorityEpoch: number;
  /** Server signature over the canonical payload; opaque to clients. */
  signature: string;
}

/** Longest offline window the server will issue. */
export const MAX_OFFLINE_GRANT_HOURS = 72;

export type GrantCheck =
  | { ok: true }
  | {
      ok: false;
      reason: 'EXPIRED' | 'NOT_YET_VALID' | 'WRONG_EVENT' | 'WRONG_DEVICE' | 'MISSING_PERMISSION';
    };

export function checkGrant(
  grant: OfflineGrant,
  request: { eventId: string; deviceId: string; permission: EventPermission; atMs: number }
): GrantCheck {
  if (grant.eventId !== request.eventId) return { ok: false, reason: 'WRONG_EVENT' };
  if (grant.deviceId !== request.deviceId) return { ok: false, reason: 'WRONG_DEVICE' };
  const issued = Date.parse(grant.issuedAt);
  const expires = Date.parse(grant.expiresAt);
  if (Number.isNaN(issued) || request.atMs < issued) return { ok: false, reason: 'NOT_YET_VALID' };
  if (Number.isNaN(expires) || request.atMs >= expires) return { ok: false, reason: 'EXPIRED' };
  if (!grant.permissions.includes(request.permission)) {
    return { ok: false, reason: 'MISSING_PERMISSION' };
  }
  return { ok: true };
}

/** Canonical string the server signs and verifies (stable key order). */
export function canonicalGrantPayload(grant: Omit<OfflineGrant, 'signature'>): string {
  return JSON.stringify([
    grant.grantId,
    grant.actorId,
    grant.deviceId,
    grant.eventId,
    grant.organizationId,
    [...grant.permissions].sort(),
    grant.issuedAt,
    grant.expiresAt,
    grant.authorityEpoch,
  ]);
}
