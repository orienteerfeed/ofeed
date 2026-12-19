import { AVAILABLE_CONNECTOR_SCOPES } from '@repo/shared';
import { Hono, type Context } from 'hono';
import env from '../../config/env.js';
import prisma from '../../db/prisma.js';
import { logger } from '../../lib/logging.js';
import type { AppBindings } from '../../types/index.js';
import {
  EnforcementUnavailableError,
  LimitExceededError,
  enforceOAuthEndpointLimit,
  type OAuthEndpoint,
} from '../mcp/mcp-limits.service.js';
import { mcpRateLimitRejections } from '../mcp/mcp.metrics.js';
import { connectorClientIp } from '../mcp/request-ip.js';
import {
  AuthorizeDisplayError,
  startAuthorization,
  type AuthorizeQuery,
} from './connector-authorization.service.js';
import { ConnectorClientError, registerDynamicClient } from './connector-client.service.js';
import { connectorUrls, protectedResourceMetadataPath } from './connector.config.js';
import {
  TokenEndpointError,
  exchangeAuthorizationCode,
  refreshConnectorTokens,
  revokeConnectorToken,
} from './connector-token.service.js';

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' } as const;

export function authorizationServerMetadata() {
  const urls = connectorUrls();
  return {
    issuer: urls.issuer,
    authorization_endpoint: urls.authorizationEndpoint,
    token_endpoint: urls.tokenEndpoint,
    ...(env.MCP_FEATURE_DCR ? { registration_endpoint: urls.registrationEndpoint } : {}),
    revocation_endpoint: urls.revocationEndpoint,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...AVAILABLE_CONNECTOR_SCOPES],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: env.MCP_FEATURE_CIMD,
    service_documentation: urls.connectionsPageUrl,
  };
}

export function protectedResourceMetadata() {
  const urls = connectorUrls();
  return {
    resource: urls.resource,
    authorization_servers: [urls.issuer],
    scopes_supported: [...AVAILABLE_CONNECTOR_SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'OFeed',
    resource_documentation: urls.connectionsPageUrl,
  };
}

async function formBody(c: Context): Promise<Record<string, string>> {
  const type = c.req.header('content-type') ?? '';
  if (!type.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
    throw new TokenEndpointError('invalid_request', 'Use application/x-www-form-urlencoded');
  }
  const body = await c.req.parseBody();
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

function limitResponse(c: Context, error: unknown) {
  if (error instanceof LimitExceededError) {
    mcpRateLimitRejections.inc({ rule: error.ruleId });
    c.header('Retry-After', String(Math.ceil(error.retryAfterMs / 1000)));
    return c.json({ error: 'slow_down', error_description: 'Too many requests' }, 429, NO_STORE);
  }
  if (error instanceof EnforcementUnavailableError) {
    c.header('Retry-After', '30');
    return c.json(
      { error: 'temporarily_unavailable', error_description: 'Try again shortly' },
      503,
      NO_STORE,
    );
  }
  return null;
}

async function guard(c: Context, endpoint: OAuthEndpoint, clientId: string | null) {
  await enforceOAuthEndpointLimit(endpoint, connectorClientIp(c), clientId);
}

function displayErrorRedirect(code: string) {
  const url = new URL(connectorUrls().consentPageUrl);
  url.searchParams.set('error', code);
  return url.toString();
}

const router = new Hono<AppBindings>();

router.use('*', async (c, next) => {
  if (!env.MCP_ENABLED) return c.notFound();
  await next();
});

router.get('/.well-known/oauth-authorization-server', (c) =>
  c.json(authorizationServerMetadata(), 200, { 'Cache-Control': 'public, max-age=300' }),
);

const resourceMetadataHandler = (c: Context) =>
  c.json(protectedResourceMetadata(), 200, { 'Cache-Control': 'public, max-age=300' });
router.get('/.well-known/oauth-protected-resource', resourceMetadataHandler);
router.get(protectedResourceMetadataPath(env.MCP_RESOURCE_URL), resourceMetadataHandler);

router.get('/oauth/authorize', async (c) => {
  const query = c.req.query() as AuthorizeQuery;
  try {
    await guard(c, 'authorize', query.client_id ?? null);
    const outcome = await startAuthorization(prisma, query);
    return c.redirect(outcome.location, 302);
  } catch (error) {
    const limited = limitResponse(c, error);
    if (limited) return limited;
    if (error instanceof AuthorizeDisplayError) {
      return c.redirect(displayErrorRedirect(error.code), 302);
    }
    logger.error('Connector authorize failed', {
      error: { message: error instanceof Error ? error.message : 'unknown' },
    });
    return c.redirect(displayErrorRedirect('server_error'), 302);
  }
});

router.post('/oauth/token', async (c) => {
  try {
    const body = await formBody(c);
    await guard(c, 'token', body.client_id ?? null);
    if (body.grant_type === 'authorization_code') {
      return c.json(await exchangeAuthorizationCode(prisma, body), 200, NO_STORE);
    }
    if (body.grant_type === 'refresh_token') {
      return c.json(await refreshConnectorTokens(prisma, body), 200, NO_STORE);
    }
    throw new TokenEndpointError('unsupported_grant_type', 'Unsupported grant_type');
  } catch (error) {
    const limited = limitResponse(c, error);
    if (limited) return limited;
    if (error instanceof TokenEndpointError) {
      return c.json(
        { error: error.error, error_description: error.description },
        error.status as 400 | 401,
        NO_STORE,
      );
    }
    logger.error('Connector token endpoint failed', {
      error: { message: error instanceof Error ? error.message : 'unknown' },
    });
    return c.json({ error: 'server_error' }, 500, NO_STORE);
  }
});

router.post('/oauth/register', async (c) => {
  try {
    await guard(c, 'register', null);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw new ConnectorClientError('invalid_client_metadata', 'Body must be JSON');
    }
    return c.json(await registerDynamicClient(prisma, body), 201, NO_STORE);
  } catch (error) {
    const limited = limitResponse(c, error);
    if (limited) return limited;
    if (error instanceof ConnectorClientError) {
      const status = error.code === 'unauthorized_client' ? 403 : 400;
      const code = error.code === 'unauthorized_client' ? 'access_denied' : error.code;
      return c.json({ error: code, error_description: error.message }, status, NO_STORE);
    }
    logger.error('Connector registration failed', {
      error: { message: error instanceof Error ? error.message : 'unknown' },
    });
    return c.json({ error: 'server_error' }, 500, NO_STORE);
  }
});

router.post('/oauth/revoke', async (c) => {
  try {
    const body = await formBody(c);
    await guard(c, 'revoke', body.client_id ?? null);
    await revokeConnectorToken(prisma, body);
    return c.body(null, 200, NO_STORE);
  } catch (error) {
    const limited = limitResponse(c, error);
    if (limited) return limited;
    if (error instanceof TokenEndpointError) {
      return c.json({ error: error.error, error_description: error.description }, 400, NO_STORE);
    }
    logger.error('Connector revocation failed', {
      error: { message: error instanceof Error ? error.message : 'unknown' },
    });
    return c.json({ error: 'server_error' }, 500, NO_STORE);
  }
});

export default router;
