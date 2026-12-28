import { clientLimitOverridesSchema, isConnectorScope, type ConnectorScope } from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { writeAudit } from '../organizer/audit.js';
import {
  getUserPolicy,
  invalidateMcpPolicy,
  onMcpInvalidation,
} from '../mcp/mcp-policy.service.js';
import type { ConnectorAccessClaims } from './connector.token.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

export type PrincipalFailure =
  'grant_revoked' | 'grant_mismatch' | 'user_inactive' | 'user_suspended' | 'client_disabled';

export class PrincipalError extends Error {
  constructor(readonly reason: PrincipalFailure) {
    super('Connector authorization is no longer valid');
    this.name = 'PrincipalError';
  }
}

export interface ConnectorPrincipal {
  userId: number;
  clientRowId: string;
  clientId: string;
  clientName: string;
  grantId: string;
  /** Token scopes intersected with the grant's current scopes. */
  scopes: ReadonlySet<ConnectorScope>;
  /** Administrator override of the per-application request limit, if any. */
  clientPerMinute?: number;
}

interface GrantState {
  userId: number;
  clientRowId: string;
  clientId: string;
  clientName: string;
  scopes: ConnectorScope[];
  revoked: boolean;
  clientDisabled: boolean;
  clientPerMinute: number | undefined;
  userActive: boolean;
}

const GRANT_CACHE_MS = 15_000;
const grantCache = new Map<string, { value: GrantState; at: number }>();
const lastTouched = new Map<string, number>();

onMcpInvalidation((message) => {
  if (message.type === 'grant') grantCache.delete(message.grantId);
  if (message.type === 'client' || message.type === 'user') grantCache.clear();
});

export const splitScopes = (raw: string): ConnectorScope[] =>
  raw
    .split(/\s+/)
    .filter((token) => token.length > 0)
    .filter(isConnectorScope);

async function loadGrantState(db: Db, grantId: string, now: number): Promise<GrantState | null> {
  const cached = grantCache.get(grantId);
  if (cached && now - cached.at < GRANT_CACHE_MS) return cached.value;
  const grant = await db.connectorGrant.findUnique({
    where: { id: grantId },
    select: {
      userId: true,
      scopes: true,
      revokedAt: true,
      clientRowId: true,
      client: { select: { clientId: true, name: true, disabledAt: true, limitOverrides: true } },
      user: { select: { active: true, deletedAt: true } },
    },
  });
  if (!grant) return null;
  const value: GrantState = {
    userId: grant.userId,
    clientRowId: grant.clientRowId,
    clientId: grant.client.clientId,
    clientName: grant.client.name,
    scopes: splitScopes(grant.scopes),
    revoked: grant.revokedAt !== null,
    clientDisabled: grant.client.disabledAt !== null,
    // Invalid stored JSON falls back to the global default instead of failing requests.
    clientPerMinute: clientLimitOverridesSchema.safeParse(grant.client.limitOverrides ?? {}).data
      ?.clientPerMinute,
    userActive: grant.user.active && grant.user.deletedAt === null,
  };
  if (grantCache.size > 50_000) grantCache.clear();
  grantCache.set(grantId, { value, at: now });
  return value;
}

/**
 * Turns verified token claims into the effective principal. Revocation, client
 * disablement, account deactivation and MCP suspension take effect within the
 * cache window (immediately on the replica that made the change).
 */
export async function resolveConnectorPrincipal(
  db: Db,
  claims: ConnectorAccessClaims,
  now = Date.now(),
): Promise<ConnectorPrincipal> {
  const state = await loadGrantState(db, claims.gid, now);
  if (!state || state.revoked) throw new PrincipalError('grant_revoked');
  if (String(state.userId) !== claims.sub || state.clientId !== claims.client_id) {
    throw new PrincipalError('grant_mismatch');
  }
  if (!state.userActive) throw new PrincipalError('user_inactive');
  if (state.clientDisabled) throw new PrincipalError('client_disabled');
  const policy = await getUserPolicy(db, state.userId, now);
  if (policy.suspended) throw new PrincipalError('user_suspended');

  const tokenScopes = new Set(splitScopes(claims.scope));
  const scopes = new Set(state.scopes.filter((scope) => tokenScopes.has(scope)));
  return {
    userId: state.userId,
    clientRowId: state.clientRowId,
    clientId: state.clientId,
    clientName: state.clientName,
    grantId: claims.gid,
    scopes,
    ...(state.clientPerMinute !== undefined ? { clientPerMinute: state.clientPerMinute } : {}),
  };
}

/** Records last activity at most every five minutes per grant. */
export async function touchGrant(db: Db, grantId: string, clientRowId: string, now = Date.now()) {
  const previous = lastTouched.get(grantId) ?? 0;
  if (now - previous < 5 * 60_000) return;
  lastTouched.set(grantId, now);
  if (lastTouched.size > 50_000) lastTouched.clear();
  const at = new Date(now);
  await Promise.all([
    db.connectorGrant.update({ where: { id: grantId }, data: { lastUsedAt: at } }),
    db.connectorClient.update({ where: { id: clientRowId }, data: { lastUsedAt: at } }),
  ]);
}

export type RevokedBy = 'USER' | 'ADMIN' | 'SYSTEM';

export async function revokeConnectorGrant(
  db: AppPrismaClient,
  input: {
    grantId: string;
    by: RevokedBy;
    reason: string;
    actorId: number | null;
    ownerUserId?: number;
  },
): Promise<boolean> {
  const now = new Date();
  const result = await db.$transaction(async (tx) => {
    const updated = await tx.connectorGrant.updateMany({
      where: {
        id: input.grantId,
        revokedAt: null,
        ...(input.ownerUserId === undefined ? {} : { userId: input.ownerUserId }),
      },
      data: { revokedAt: now, revokedBy: input.by, revocationReason: input.reason.slice(0, 64) },
    });
    if (updated.count === 0) return false;
    await tx.connectorRefreshToken.updateMany({
      where: { grantId: input.grantId, consumedAt: null },
      data: { consumedAt: now },
    });
    await tx.connectorAuthCode.updateMany({
      where: { grantId: input.grantId, consumedAt: null },
      data: { consumedAt: now },
    });
    await writeAudit(tx, {
      actorId: input.actorId,
      action: 'connector.grant.revoke',
      targetType: 'ConnectorGrant',
      targetId: input.grantId,
      details: { by: input.by, reason: input.reason.slice(0, 64) },
    });
    return true;
  });
  if (result) await invalidateMcpPolicy({ type: 'grant', grantId: input.grantId });
  return result;
}

export async function revokeAllUserGrants(
  db: AppPrismaClient,
  input: { userId: number; by: RevokedBy; reason: string; actorId: number | null },
): Promise<number> {
  const grants = await db.connectorGrant.findMany({
    where: { userId: input.userId, revokedAt: null },
    select: { id: true },
  });
  let count = 0;
  for (const grant of grants) {
    if (
      await revokeConnectorGrant(db, {
        grantId: grant.id,
        by: input.by,
        reason: input.reason,
        actorId: input.actorId,
        ownerUserId: input.userId,
      })
    ) {
      count += 1;
    }
  }
  return count;
}

export async function listUserGrants(db: Db, userId: number) {
  const grants = await db.connectorGrant.findMany({
    where: { userId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      scopes: true,
      createdAt: true,
      lastUsedAt: true,
      client: {
        select: {
          id: true,
          name: true,
          clientUri: true,
          logoUri: true,
          registrationType: true,
          disabledAt: true,
        },
      },
    },
  });
  return grants.map((grant) => ({
    id: grant.id,
    scopes: splitScopes(grant.scopes),
    createdAt: grant.createdAt,
    lastUsedAt: grant.lastUsedAt,
    client: {
      id: grant.client.id,
      name: grant.client.name,
      clientUri: grant.client.clientUri,
      logoUri: grant.client.logoUri,
      registrationType: grant.client.registrationType,
      disabled: grant.client.disabledAt !== null,
    },
  }));
}

/** Test seam. */
export function resetGrantCaches() {
  grantCache.clear();
  lastTouched.clear();
}
