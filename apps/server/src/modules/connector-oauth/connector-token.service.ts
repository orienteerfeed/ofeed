import { randomUUID } from 'node:crypto';
import { formatConnectorScopes, parseConnectorScopes, type ConnectorScope } from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { getUserPolicy } from '../mcp/mcp-policy.service.js';
import {
  CONNECTOR_ACCESS_TTL_SECONDS,
  CONNECTOR_REFRESH_TTL_MS,
  isConfiguredResource,
} from './connector.config.js';
import { hashSecret, newOpaqueSecret, verifyPkceS256 } from './connector.crypto.js';
import { revokeConnectorGrant, splitScopes } from './connector-grant.service.js';
import { signConnectorAccessToken, verifyConnectorAccessToken } from './connector.token.js';

export class TokenEndpointError extends Error {
  constructor(
    readonly error:
      | 'invalid_request'
      | 'invalid_grant'
      | 'invalid_client'
      | 'unsupported_grant_type'
      | 'invalid_scope'
      | 'invalid_target',
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
    this.name = 'TokenEndpointError';
  }
}

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

type Tx = Prisma.TransactionClient;

/**
 * A code or refresh token presented a second time is treated as stolen and the
 * whole grant is revoked (RFC 9700 §4.5, §4.14.2). Must run outside the
 * exchange transaction, which would roll the revocation back.
 */
async function rejectReuse(
  db: AppPrismaClient,
  grantId: string,
  reason: 'code_replay' | 'refresh_reuse',
): Promise<never> {
  await revokeConnectorGrant(db, { grantId, by: 'SYSTEM', reason, actorId: null });
  throw new TokenEndpointError(
    'invalid_grant',
    reason === 'code_replay' ? 'Authorization code already used' : 'Refresh token already used',
  );
}

async function assertGrantUsable(db: AppPrismaClient | Tx, grantId: string) {
  const grant = await db.connectorGrant.findUnique({
    where: { id: grantId },
    include: {
      client: { select: { clientId: true, disabledAt: true } },
      user: { select: { active: true, deletedAt: true } },
    },
  });
  if (!grant || grant.revokedAt) throw new TokenEndpointError('invalid_grant', 'Grant revoked');
  if (!grant.user.active || grant.user.deletedAt) {
    throw new TokenEndpointError('invalid_grant', 'Account unavailable');
  }
  if (grant.client.disabledAt)
    throw new TokenEndpointError('invalid_client', 'Client disabled', 401);
  return grant;
}

async function issueTokens(
  tx: Tx,
  input: {
    grantId: string;
    userId: number;
    clientId: string;
    scopes: ConnectorScope[];
    /** Scopes the new refresh token keeps; defaults to those of the access token. */
    refreshScopes?: ConnectorScope[];
    familyId: string;
    generation: number;
  },
): Promise<{ response: TokenResponse; refreshId: string }> {
  const refreshToken = newOpaqueSecret();
  const row = await tx.connectorRefreshToken.create({
    data: {
      tokenHash: hashSecret(refreshToken),
      grantId: input.grantId,
      familyId: input.familyId,
      generation: input.generation,
      scopes: formatConnectorScopes(input.refreshScopes ?? input.scopes),
      expiresAt: new Date(Date.now() + CONNECTOR_REFRESH_TTL_MS),
    },
  });
  const accessToken = signConnectorAccessToken({
    userId: input.userId,
    clientId: input.clientId,
    grantId: input.grantId,
    scopes: input.scopes,
  });
  return {
    refreshId: row.id,
    response: {
      access_token: accessToken,
      token_type: 'Bearer',
      expires_in: CONNECTOR_ACCESS_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: formatConnectorScopes(input.scopes),
    },
  };
}

export interface CodeExchangeInput {
  code?: string;
  redirect_uri?: string;
  client_id?: string;
  code_verifier?: string;
  resource?: string;
}

export async function exchangeAuthorizationCode(
  db: AppPrismaClient,
  input: CodeExchangeInput,
  now = new Date(),
): Promise<TokenResponse> {
  if (!input.code || !input.redirect_uri || !input.client_id || !input.code_verifier) {
    throw new TokenEndpointError(
      'invalid_request',
      'code, redirect_uri, client_id and code_verifier are required',
    );
  }
  if (input.resource !== undefined && !isConfiguredResource(input.resource)) {
    throw new TokenEndpointError('invalid_target', 'Unknown resource');
  }
  const codeRow = await db.connectorAuthCode.findUnique({
    where: { codeHash: hashSecret(input.code) },
    include: { grant: { include: { client: { select: { clientId: true } } } } },
  });
  if (!codeRow) throw new TokenEndpointError('invalid_grant', 'Invalid authorization code');

  if (codeRow.consumedAt) await rejectReuse(db, codeRow.grantId, 'code_replay');
  if (codeRow.expiresAt <= now)
    throw new TokenEndpointError('invalid_grant', 'Authorization code expired');
  if (codeRow.grant.client.clientId !== input.client_id) {
    throw new TokenEndpointError('invalid_grant', 'Code was issued to another client');
  }
  // RFC 6749 §4.1.3: identical to the authorization request. The loopback
  // port flexibility of RFC 8252 applies only when matching registrations.
  if (input.redirect_uri !== codeRow.redirectUri) {
    throw new TokenEndpointError('invalid_grant', 'redirect_uri mismatch');
  }
  if (!verifyPkceS256(input.code_verifier, codeRow.codeChallenge)) {
    throw new TokenEndpointError('invalid_grant', 'PKCE verification failed');
  }

  const issued = await db.$transaction(async (tx) => {
    const consumed = await tx.connectorAuthCode.updateMany({
      where: { id: codeRow.id, consumedAt: null },
      data: { consumedAt: now },
    });
    // Lost a concurrent exchange of the same code.
    if (consumed.count !== 1) return null;
    const grant = await assertGrantUsable(tx, codeRow.grantId);
    if ((await getUserPolicy(tx, grant.userId)).suspended) {
      throw new TokenEndpointError(
        'invalid_grant',
        'AI connections are suspended for this account',
      );
    }
    const grantScopes = new Set(splitScopes(grant.scopes));
    const scopes = splitScopes(codeRow.scopes).filter((scope) => grantScopes.has(scope));
    const { response } = await issueTokens(tx, {
      grantId: grant.id,
      userId: grant.userId,
      clientId: grant.client.clientId,
      scopes,
      familyId: randomUUID(),
      generation: 1,
    });
    return response;
  });
  return issued ?? rejectReuse(db, codeRow.grantId, 'code_replay');
}

export interface RefreshInput {
  refresh_token?: string;
  client_id?: string;
  scope?: string;
  resource?: string;
}

export async function refreshConnectorTokens(
  db: AppPrismaClient,
  input: RefreshInput,
  now = new Date(),
): Promise<TokenResponse> {
  if (!input.refresh_token || !input.client_id) {
    throw new TokenEndpointError('invalid_request', 'refresh_token and client_id are required');
  }
  if (input.resource !== undefined && !isConfiguredResource(input.resource)) {
    throw new TokenEndpointError('invalid_target', 'Unknown resource');
  }
  const token = await db.connectorRefreshToken.findUnique({
    where: { tokenHash: hashSecret(input.refresh_token) },
    include: { grant: { include: { client: { select: { clientId: true } } } } },
  });
  if (!token) throw new TokenEndpointError('invalid_grant', 'Invalid refresh token');
  if (token.grant.client.clientId !== input.client_id) {
    throw new TokenEndpointError('invalid_grant', 'Token was issued to another client');
  }
  if (token.consumedAt) await rejectReuse(db, token.grantId, 'refresh_reuse');
  if (token.expiresAt <= now)
    throw new TokenEndpointError('invalid_grant', 'Refresh token expired');

  let requested: ConnectorScope[] | null = null;
  if (input.scope !== undefined) {
    requested = parseConnectorScopes(input.scope);
    if (!requested) throw new TokenEndpointError('invalid_scope', 'Unknown scope');
  }

  const issued = await db.$transaction(async (tx) => {
    const consumed = await tx.connectorRefreshToken.updateMany({
      where: { id: token.id, consumedAt: null },
      data: { consumedAt: now },
    });
    // Lost a concurrent rotation of the same token.
    if (consumed.count !== 1) return null;
    const grant = await assertGrantUsable(tx, token.grantId);
    if ((await getUserPolicy(tx, grant.userId)).suspended) {
      throw new TokenEndpointError(
        'invalid_grant',
        'AI connections are suspended for this account',
      );
    }
    const allowed = new Set(
      splitScopes(token.scopes).filter((scope) => splitScopes(grant.scopes).includes(scope)),
    );
    if (requested && requested.some((scope) => !allowed.has(scope))) {
      throw new TokenEndpointError('invalid_scope', 'Requested scope exceeds the grant');
    }
    const scopes = requested ?? [...allowed];
    const { response, refreshId } = await issueTokens(tx, {
      grantId: grant.id,
      userId: grant.userId,
      clientId: grant.client.clientId,
      scopes,
      refreshScopes: [...allowed],
      familyId: token.familyId,
      generation: token.generation + 1,
    });
    await tx.connectorRefreshToken.update({
      where: { id: token.id },
      data: { replacementId: refreshId },
    });
    return response;
  });
  return issued ?? rejectReuse(db, token.grantId, 'refresh_reuse');
}

/**
 * RFC 7009. Revoking either token revokes the whole grant, because access
 * tokens are checked against the grant on every request. Unknown tokens are
 * ignored (always 200) so the endpoint cannot be used as an oracle.
 */
export async function revokeConnectorToken(
  db: AppPrismaClient,
  input: { token?: string; client_id?: string },
): Promise<void> {
  if (!input.token || !input.client_id) {
    throw new TokenEndpointError('invalid_request', 'token and client_id are required');
  }
  let grantId: string | null = null;
  const refresh = await db.connectorRefreshToken.findUnique({
    where: { tokenHash: hashSecret(input.token) },
    include: { grant: { include: { client: { select: { clientId: true } } } } },
  });
  if (refresh && refresh.grant.client.clientId === input.client_id) {
    grantId = refresh.grantId;
  } else {
    try {
      const claims = verifyConnectorAccessToken(input.token);
      if (claims.client_id === input.client_id) grantId = claims.gid;
    } catch {
      grantId = null;
    }
  }
  if (!grantId) return;
  await revokeConnectorGrant(db, {
    grantId,
    by: 'USER',
    reason: 'client_revocation',
    actorId: null,
  });
}
