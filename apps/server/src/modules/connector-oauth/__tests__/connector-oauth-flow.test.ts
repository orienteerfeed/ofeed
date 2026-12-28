import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/logging.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import env from '../../../config/env.js';
import { signAccessToken, verifyAccessToken } from '../../auth/access-token.js';
import { resetMcpPolicyCaches } from '../../mcp/mcp-policy.service.js';
import {
  approveAuthorization,
  denyAuthorization,
  getConsentView,
  startAuthorization,
} from '../connector-authorization.service.js';
import { registerDynamicClient } from '../connector-client.service.js';
import {
  PrincipalError,
  resetGrantCaches,
  resolveConnectorPrincipal,
  revokeConnectorGrant,
} from '../connector-grant.service.js';
import {
  TokenEndpointError,
  exchangeAuthorizationCode,
  refreshConnectorTokens,
  revokeConnectorToken,
} from '../connector-token.service.js';
import { verifyConnectorAccessToken } from '../connector.token.js';
import { createFakeDb } from './fake-db.js';

const REDIRECT = 'http://127.0.0.1:33418/callback';
const original = { enabled: env.MCP_ENABLED };

beforeAll(() => {
  env.MCP_ENABLED = true;
});
afterAll(() => {
  env.MCP_ENABLED = original.enabled;
});

function pkce() {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

async function setup(userOverrides: Record<string, unknown> = {}) {
  resetMcpPolicyCaches();
  resetGrantCaches();
  const db = createFakeDb({
    user: [{ id: 7, active: true, deletedAt: null, role: 'ADMIN', ...userOverrides }],
  });
  const client = await registerDynamicClient(db as never, {
    client_name: 'Test Assistant',
    redirect_uris: [REDIRECT],
    token_endpoint_auth_method: 'none',
  });
  return { db, clientId: client.client_id };
}

async function authorize(
  db: ReturnType<typeof createFakeDb>,
  clientId: string,
  scope = 'events:read results:read',
) {
  const { verifier, challenge } = pkce();
  const outcome = await startAuthorization(db as never, {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    resource: env.MCP_RESOURCE_URL,
    scope,
    state: 'xyz',
  });
  expect(outcome.kind).toBe('consent');
  const requestId = new URL(outcome.location).searchParams.get('request')!;
  const { redirectUrl } = await approveAuthorization(db as never, 7, requestId);
  const url = new URL(redirectUrl);
  return { verifier, code: url.searchParams.get('code')!, redirect: url };
}

describe('connector OAuth authorization code + PKCE flow', () => {
  beforeEach(() => vi.useRealTimers());

  it('issues an MCP-audience token that user-token verification rejects, and vice versa', async () => {
    const { db, clientId } = await setup();
    const { verifier, code, redirect } = await authorize(db, clientId);
    expect(redirect.searchParams.get('state')).toBe('xyz');
    expect(redirect.searchParams.get('iss')).toBe(
      new URL(env.OAUTH_ISSUER).toString().replace(/\/$/, ''),
    );

    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
      resource: env.MCP_RESOURCE_URL,
    });
    expect(tokens.token_type).toBe('Bearer');
    expect(tokens.scope).toBe('events:read results:read');
    const claims = verifyConnectorAccessToken(tokens.access_token);
    expect(claims.aud).toBe(env.MCP_RESOURCE_URL);
    expect(claims.sub).toBe('7');
    expect(() => verifyAccessToken(tokens.access_token)).toThrow();

    const userToken = signAccessToken(7, randomUUID());
    expect(() => verifyConnectorAccessToken(userToken)).toThrow();

    const principal = await resolveConnectorPrincipal(db as never, claims);
    expect([...principal.scopes]).toEqual(['events:read', 'results:read']);
    // Refresh tokens are stored hashed only.
    const stored = db.rows('connectorRefreshToken')[0]!;
    expect(stored.tokenHash).not.toBe(tokens.refresh_token);
    expect(JSON.stringify(db.rows('connectorAuthCode'))).not.toContain(code);
  });

  it('rejects a wrong PKCE verifier and a different redirect URI', async () => {
    const { db, clientId } = await setup();
    const first = await authorize(db, clientId);
    await expect(
      exchangeAuthorizationCode(db as never, {
        code: first.code,
        redirect_uri: REDIRECT,
        client_id: clientId,
        code_verifier: pkce().verifier,
      }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });

    const second = await authorize(db, clientId);
    await expect(
      exchangeAuthorizationCode(db as never, {
        code: second.code,
        redirect_uri: 'http://127.0.0.1:33418/other',
        client_id: clientId,
        code_verifier: second.verifier,
      }),
    ).rejects.toBeInstanceOf(TokenEndpointError);
  });

  it('revokes the grant when an authorization code is replayed', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const input = { code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier };
    const tokens = await exchangeAuthorizationCode(db as never, input);
    await expect(exchangeAuthorizationCode(db as never, input)).rejects.toMatchObject({
      error: 'invalid_grant',
    });
    resetGrantCaches();
    await expect(
      resolveConnectorPrincipal(db as never, verifyConnectorAccessToken(tokens.access_token)),
    ).rejects.toBeInstanceOf(PrincipalError);
  });

  it('rotates refresh tokens and revokes the grant on refresh token reuse', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const first = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    const second = await refreshConnectorTokens(db as never, {
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    expect(second.refresh_token).not.toBe(first.refresh_token);
    await expect(
      refreshConnectorTokens(db as never, {
        refresh_token: first.refresh_token,
        client_id: clientId,
      }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
    // The whole family is dead after reuse, including the legitimately rotated token.
    await expect(
      refreshConnectorTokens(db as never, {
        refresh_token: second.refresh_token,
        client_id: clientId,
      }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
    expect(db.rows('connectorGrant')[0]!.revokedAt).toBeInstanceOf(Date);
  });

  it('revokes the grant when the same refresh token is exchanged concurrently', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const first = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    const input = { refresh_token: first.refresh_token, client_id: clientId };
    const results = await Promise.allSettled([
      refreshConnectorTokens(db as never, input),
      refreshConnectorTokens(db as never, input),
    ]);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(db.rows('connectorGrant')[0]).toMatchObject({ revocationReason: 'refresh_reuse' });
  });

  it('revokes the grant when the same authorization code is exchanged concurrently', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const input = { code, redirect_uri: REDIRECT, client_id: clientId, code_verifier: verifier };
    const results = await Promise.allSettled([
      exchangeAuthorizationCode(db as never, input),
      exchangeAuthorizationCode(db as never, input),
    ]);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(db.rows('connectorGrant')[0]).toMatchObject({ revocationReason: 'code_replay' });
  });

  it('narrowing scopes by re-consent takes effect at once despite the grant cache', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId, 'events:read results:read');
    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    const claims = verifyConnectorAccessToken(tokens.access_token);
    // Warm the grant cache with the wider scopes.
    expect([...(await resolveConnectorPrincipal(db as never, claims)).scopes]).toEqual([
      'events:read',
      'results:read',
    ]);
    await authorize(db, clientId, 'events:read');
    // The old token still claims results:read; the narrowed grant must win.
    expect([...(await resolveConnectorPrincipal(db as never, claims)).scopes]).toEqual([
      'events:read',
    ]);
  });

  it('requires the exact redirect URI at the token endpoint, including the loopback port', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    await expect(
      exchangeAuthorizationCode(db as never, {
        code,
        redirect_uri: 'http://127.0.0.1:40000/callback',
        client_id: clientId,
        code_verifier: verifier,
      }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  it('never widens scopes on refresh', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId, 'events:read');
    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    await expect(
      refreshConnectorTokens(db as never, {
        refresh_token: tokens.refresh_token,
        client_id: clientId,
        scope: 'events:read entries:write',
      }),
    ).rejects.toMatchObject({ error: 'invalid_scope' });
  });

  it('narrows only the access token when a refresh asks for fewer scopes', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const first = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    const narrowed = await refreshConnectorTokens(db as never, {
      refresh_token: first.refresh_token,
      client_id: clientId,
      scope: 'events:read',
    });
    expect(narrowed.scope).toBe('events:read');

    const full = await refreshConnectorTokens(db as never, {
      refresh_token: narrowed.refresh_token,
      client_id: clientId,
    });
    expect(full.scope).toBe('events:read results:read');
  });

  it('rejects a refresh token presented by another client', async () => {
    const { db, clientId } = await setup();
    const other = await registerDynamicClient(db as never, {
      client_name: 'Other',
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
    });
    const { verifier, code } = await authorize(db, clientId);
    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    await expect(
      refreshConnectorTokens(db as never, {
        refresh_token: tokens.refresh_token,
        client_id: other.client_id,
      }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
  });

  it('revocation by the user, an admin or RFC 7009 ends access on the next request', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    const claims = verifyConnectorAccessToken(tokens.access_token);
    await resolveConnectorPrincipal(db as never, claims);
    await revokeConnectorToken(db as never, { token: tokens.refresh_token, client_id: clientId });
    await expect(resolveConnectorPrincipal(db as never, claims)).rejects.toBeInstanceOf(
      PrincipalError,
    );
    await expect(
      refreshConnectorTokens(db as never, {
        refresh_token: tokens.refresh_token,
        client_id: clientId,
      }),
    ).rejects.toMatchObject({ error: 'invalid_grant' });
    // A second revoke of an already revoked grant is a no-op.
    expect(
      await revokeConnectorGrant(db as never, {
        grantId: claims.gid,
        by: 'ADMIN',
        reason: 'test',
        actorId: 1,
      }),
    ).toBe(false);
  });

  it('blocks a suspended or deactivated user even with a valid token', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    const claims = verifyConnectorAccessToken(tokens.access_token);
    db.rows('user')[0]!.active = false;
    resetGrantCaches();
    await expect(resolveConnectorPrincipal(db as never, claims)).rejects.toMatchObject({
      reason: 'user_inactive',
    });
    db.rows('user')[0]!.active = true;
    db.rows('mcpUserPolicy').push({ userId: 7, suspendedAt: new Date(), limitOverrides: null });
    resetGrantCaches();
    resetMcpPolicyCaches();
    await expect(resolveConnectorPrincipal(db as never, claims)).rejects.toMatchObject({
      reason: 'user_suspended',
    });
  });

  it('a disabled client loses access and cannot start new authorizations', async () => {
    const { db, clientId } = await setup();
    const { verifier, code } = await authorize(db, clientId);
    const tokens = await exchangeAuthorizationCode(db as never, {
      code,
      redirect_uri: REDIRECT,
      client_id: clientId,
      code_verifier: verifier,
    });
    db.rows('connectorClient')[0]!.disabledAt = new Date();
    resetGrantCaches();
    await expect(
      resolveConnectorPrincipal(db as never, verifyConnectorAccessToken(tokens.access_token)),
    ).rejects.toMatchObject({ reason: 'client_disabled' });
    const outcome = await startAuthorization(db as never, {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
      resource: env.MCP_RESOURCE_URL,
    });
    expect(outcome.kind).toBe('redirect_error');
    expect(new URL(outcome.location).searchParams.get('error')).toBe('unauthorized_client');
  });
});

describe('authorization request validation', () => {
  it('rejects plain PKCE, a foreign resource and unknown or unavailable scopes', async () => {
    const { db, clientId } = await setup();
    const base = {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
      resource: env.MCP_RESOURCE_URL,
    };
    const errorOf = async (query: Record<string, string | undefined>) => {
      const outcome = await startAuthorization(db as never, query);
      return outcome.kind === 'redirect_error'
        ? new URL(outcome.location).searchParams.get('error')
        : outcome.kind;
    };
    expect(await errorOf({ ...base, code_challenge_method: 'plain' })).toBe('invalid_request');
    expect(await errorOf({ ...base, code_challenge: undefined })).toBe('invalid_request');
    expect(await errorOf({ ...base, resource: 'https://evil.example/mcp' })).toBe('invalid_target');
    expect(await errorOf({ ...base, resource: undefined })).toBe('invalid_target');
    expect(await errorOf({ ...base, scope: 'events:read admin:all' })).toBe('invalid_scope');
    expect(await errorOf({ ...base, scope: 'classes:write' })).toBe('invalid_scope');
    expect(await errorOf({ ...base, response_type: 'token' })).toBe('unsupported_response_type');
    expect(await errorOf(base)).toBe('consent');
  });

  it('never redirects to an unregistered redirect URI', async () => {
    const { db, clientId } = await setup();
    await expect(
      startAuthorization(db as never, {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: 'https://attacker.example/cb',
        code_challenge: pkce().challenge,
        code_challenge_method: 'S256',
        resource: env.MCP_RESOURCE_URL,
      }),
    ).rejects.toMatchObject({ name: 'AuthorizeDisplayError' });
    await expect(
      startAuthorization(db as never, { client_id: 'ofc_unknown', redirect_uri: REDIRECT }),
    ).rejects.toMatchObject({ name: 'AuthorizeDisplayError' });
  });

  it('consumes an authorization request once; deny returns access_denied', async () => {
    const { db, clientId } = await setup();
    const outcome = await startAuthorization(db as never, {
      response_type: 'code',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_challenge: pkce().challenge,
      code_challenge_method: 'S256',
      resource: env.MCP_RESOURCE_URL,
      state: 's1',
    });
    const requestId = new URL(outcome.location).searchParams.get('request')!;
    const view = await getConsentView(db as never, 7, requestId);
    expect(view.client.verified).toBe(false);
    expect(view.scopes).toEqual(['profile:read', 'events:read', 'results:read']);
    const { redirectUrl } = await denyAuthorization(db as never, 7, requestId);
    expect(new URL(redirectUrl).searchParams.get('error')).toBe('access_denied');
    await expect(approveAuthorization(db as never, 7, requestId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
