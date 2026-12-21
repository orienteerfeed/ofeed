import { randomUUID } from 'node:crypto';
import {
  CONNECTOR_SCOPE_DEFINITIONS,
  formatConnectorScopes,
  parseConnectorScopes,
  type ConnectorScope,
} from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { writeAudit } from '../organizer/audit.js';
import {
  effectiveFeatures,
  getMcpSettings,
  getUserPolicy,
  invalidateMcpPolicy,
} from '../mcp/mcp-policy.service.js';
import {
  CONNECTOR_AUTH_REQUEST_TTL_MS,
  CONNECTOR_CODE_TTL_MS,
  connectorUrls,
  isConfiguredResource,
} from './connector.config.js';
import { hashSecret, isValidCodeChallenge, newOpaqueSecret } from './connector.crypto.js';
import {
  ConnectorClientError,
  matchRedirectUri,
  redirectUrisOf,
  resolveConnectorClient,
  type ResolveClientDeps,
} from './connector-client.service.js';
import { splitScopes } from './connector-grant.service.js';

/** Errors shown on an OFeed page: the redirect URI is not trusted yet, so never redirect. */
export class AuthorizeDisplayError extends Error {
  constructor(
    readonly code:
      'invalid_client' | 'invalid_redirect_uri' | 'invalid_request' | 'temporarily_unavailable',
    message: string,
  ) {
    super(message);
    this.name = 'AuthorizeDisplayError';
  }
}

export type AuthorizeOutcome =
  { kind: 'consent'; location: string } | { kind: 'redirect_error'; location: string };

export interface AuthorizeQuery {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  scope?: string;
  state?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  resource?: string;
}

function errorRedirect(
  redirectUri: string,
  error: string,
  state: string | undefined,
  description?: string,
) {
  const url = new URL(redirectUri);
  url.searchParams.set('error', error);
  if (description) url.searchParams.set('error_description', description);
  if (state) url.searchParams.set('state', state);
  url.searchParams.set('iss', connectorUrls().issuer);
  return url.toString();
}

/**
 * Validates an authorization request (OAuth 2.1 + PKCE S256 + RFC 8707) and
 * parks it for the consent page. Client and redirect problems are displayed;
 * everything after a trusted redirect URI is reported back to the client.
 */
export async function startAuthorization(
  db: AppPrismaClient,
  query: AuthorizeQuery,
  deps: ResolveClientDeps = {},
): Promise<AuthorizeOutcome> {
  const settings = await getMcpSettings(db);
  if (!effectiveFeatures(settings).enabled) {
    throw new AuthorizeDisplayError(
      'temporarily_unavailable',
      'The OFeed connector is not available',
    );
  }
  if (!query.client_id) throw new AuthorizeDisplayError('invalid_client', 'Missing client_id');
  if (!query.redirect_uri) {
    throw new AuthorizeDisplayError('invalid_redirect_uri', 'Missing redirect_uri');
  }

  let client;
  try {
    client = await resolveConnectorClient(db, query.client_id, deps);
  } catch (error) {
    if (error instanceof ConnectorClientError) {
      throw new AuthorizeDisplayError('invalid_client', error.message);
    }
    throw error;
  }
  if (!matchRedirectUri(redirectUrisOf(client), query.redirect_uri)) {
    throw new AuthorizeDisplayError('invalid_redirect_uri', 'redirect_uri is not registered');
  }
  const redirectUri = query.redirect_uri;
  const state = query.state && query.state.length <= 512 ? query.state : undefined;
  if (query.state && !state) {
    return {
      kind: 'redirect_error',
      location: errorRedirect(redirectUri, 'invalid_request', undefined, 'state too long'),
    };
  }
  if (client.disabledAt) {
    return {
      kind: 'redirect_error',
      location: errorRedirect(redirectUri, 'unauthorized_client', state),
    };
  }
  if (query.response_type !== 'code') {
    return {
      kind: 'redirect_error',
      location: errorRedirect(redirectUri, 'unsupported_response_type', state),
    };
  }
  if (
    query.code_challenge_method !== 'S256' ||
    !query.code_challenge ||
    !isValidCodeChallenge(query.code_challenge)
  ) {
    return {
      kind: 'redirect_error',
      location: errorRedirect(redirectUri, 'invalid_request', state, 'PKCE with S256 is required'),
    };
  }
  if (!isConfiguredResource(query.resource)) {
    return {
      kind: 'redirect_error',
      location: errorRedirect(
        redirectUri,
        'invalid_target',
        state,
        'resource must be the OFeed MCP server',
      ),
    };
  }
  const scopes = parseConnectorScopes(query.scope);
  if (!scopes || scopes.some((scope) => !CONNECTOR_SCOPE_DEFINITIONS[scope].available)) {
    return { kind: 'redirect_error', location: errorRedirect(redirectUri, 'invalid_scope', state) };
  }

  const id = randomUUID();
  await db.connectorAuthRequest.create({
    data: {
      id,
      clientRowId: client.id,
      redirectUri,
      scopes: formatConnectorScopes(scopes),
      state: state ?? null,
      codeChallenge: query.code_challenge,
      resource: connectorUrls().resource,
      expiresAt: new Date(Date.now() + CONNECTOR_AUTH_REQUEST_TTL_MS),
    },
  });
  const consent = new URL(connectorUrls().consentPageUrl);
  consent.searchParams.set('request', id);
  return { kind: 'consent', location: consent.toString() };
}

export class ConsentError extends Error {
  constructor(
    readonly code: 'NOT_FOUND' | 'SUSPENDED' | 'UNAVAILABLE',
    message: string,
  ) {
    super(message);
    this.name = 'ConsentError';
  }
}

async function loadPendingRequest(db: AppPrismaClient, requestId: string, now: Date) {
  const request = await db.connectorAuthRequest.findUnique({
    where: { id: requestId },
    include: { client: true },
  });
  if (!request || request.consumedAt || request.expiresAt <= now) {
    throw new ConsentError(
      'NOT_FOUND',
      'This authorization request expired. Start the connection again.',
    );
  }
  return request;
}

export interface ConsentView {
  requestId: string;
  client: {
    name: string;
    clientUri: string | null;
    logoUri: string | null;
    registrationType: 'CIMD' | 'DCR' | 'PRE';
    verified: boolean;
    redirectHost: string;
  };
  scopes: ConnectorScope[];
  previouslyGrantedScopes: ConnectorScope[];
  expiresAt: Date;
}

export async function getConsentView(
  db: AppPrismaClient,
  userId: number,
  requestId: string,
  now = new Date(),
): Promise<ConsentView> {
  const request = await loadPendingRequest(db, requestId, now);
  const existing = await db.connectorGrant.findFirst({
    where: { userId, clientRowId: request.clientRowId, revokedAt: null },
    select: { scopes: true },
  });
  let redirectHost: string;
  try {
    const url = new URL(request.redirectUri);
    redirectHost = url.host || url.protocol;
  } catch {
    redirectHost = 'unknown';
  }
  return {
    requestId: request.id,
    client: {
      name: request.client.name,
      clientUri: request.client.clientUri,
      logoUri: request.client.logoUri,
      registrationType: request.client.registrationType,
      verified: request.client.registrationType === 'PRE',
      redirectHost,
    },
    scopes: splitScopes(request.scopes),
    previouslyGrantedScopes: existing ? splitScopes(existing.scopes) : [],
    expiresAt: request.expiresAt,
  };
}

/** Consumes the request exactly once; a second approval or denial gets NOT_FOUND. */
async function consumeRequest(db: AppPrismaClient, requestId: string, now: Date) {
  const request = await loadPendingRequest(db, requestId, now);
  const consumed = await db.connectorAuthRequest.updateMany({
    where: { id: requestId, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now },
  });
  if (consumed.count !== 1) {
    throw new ConsentError('NOT_FOUND', 'This authorization request was already used.');
  }
  return request;
}

export async function approveAuthorization(
  db: AppPrismaClient,
  userId: number,
  requestId: string,
  now = new Date(),
): Promise<{ redirectUrl: string }> {
  const settings = await getMcpSettings(db);
  if (!effectiveFeatures(settings).enabled) {
    throw new ConsentError('UNAVAILABLE', 'The OFeed connector is not available');
  }
  const policy = await getUserPolicy(db, userId);
  if (policy.suspended) {
    throw new ConsentError('SUSPENDED', 'AI connections are suspended for this account.');
  }
  const request = await consumeRequest(db, requestId, now);
  if (request.client.disabledAt) {
    return {
      redirectUrl: errorRedirect(
        request.redirectUri,
        'unauthorized_client',
        request.state ?? undefined,
      ),
    };
  }
  const code = newOpaqueSecret();
  const updatedGrantId = await db.$transaction(async (tx) => {
    const existing = await tx.connectorGrant.findFirst({
      where: { userId, clientRowId: request.clientRowId, revokedAt: null },
      select: { id: true },
    });
    // Re-consent replaces the scopes of the active grant; it never widens silently.
    const grant = existing
      ? await tx.connectorGrant.update({
          where: { id: existing.id },
          data: { scopes: request.scopes, resource: request.resource },
        })
      : await tx.connectorGrant.create({
          data: {
            userId,
            clientRowId: request.clientRowId,
            scopes: request.scopes,
            resource: request.resource,
          },
        });
    await tx.connectorAuthCode.create({
      data: {
        codeHash: hashSecret(code),
        grantId: grant.id,
        redirectUri: request.redirectUri,
        codeChallenge: request.codeChallenge,
        scopes: request.scopes,
        resource: request.resource,
        expiresAt: new Date(now.getTime() + CONNECTOR_CODE_TTL_MS),
      },
    });
    await writeAudit(tx, {
      actorId: userId,
      action: existing ? 'connector.grant.update' : 'connector.grant.create',
      targetType: 'ConnectorGrant',
      targetId: grant.id,
      details: { clientRowId: request.clientRowId, scopes: splitScopes(request.scopes) },
    });
    return existing?.id ?? null;
  });
  // Re-consent may narrow the scopes; cached grant state on every replica must
  // pick that up now, not when its cache entry expires.
  if (updatedGrantId) await invalidateMcpPolicy({ type: 'grant', grantId: updatedGrantId });
  const url = new URL(request.redirectUri);
  url.searchParams.set('code', code);
  if (request.state) url.searchParams.set('state', request.state);
  url.searchParams.set('iss', connectorUrls().issuer);
  return { redirectUrl: url.toString() };
}

export async function denyAuthorization(
  db: AppPrismaClient,
  _userId: number,
  requestId: string,
  now = new Date(),
): Promise<{ redirectUrl: string }> {
  const request = await consumeRequest(db, requestId, now);
  return {
    redirectUrl: errorRedirect(request.redirectUri, 'access_denied', request.state ?? undefined),
  };
}
