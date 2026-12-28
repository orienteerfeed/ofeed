import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { ConnectorScope } from '@repo/shared';
import { Hono, type Context } from 'hono';
import env from '../../config/env.js';
import prisma from '../../db/prisma.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import { logger } from '../../lib/logging.js';
import { connectorUrls } from '../connector-oauth/connector.config.js';
import {
  PrincipalError,
  resolveConnectorPrincipal,
  touchGrant,
  type ConnectorPrincipal,
} from '../connector-oauth/connector-grant.service.js';
import { verifyConnectorAccessToken } from '../connector-oauth/connector.token.js';
import {
  EnforcementUnavailableError,
  LimitExceededError,
  enforceTransportLimits,
  seedQuotaFromDatabase,
} from './mcp-limits.service.js';
import { executeTool } from './mcp-pipeline.js';
import {
  effectiveFeatures,
  getMcpSettings,
  getToolPolicies,
  getUserPolicy,
  type McpRuntimeSettings,
  type McpToolPolicyValue,
} from './mcp-policy.service.js';
import { annotationsFor, type AnyMcpTool, type McpFeatures } from './mcp-tool.js';
import {
  mcpAuthorizationDenied,
  mcpRateLimitRejections,
  mcpRequestDuration,
  mcpRequests,
  mcpRedisFailures,
} from './mcp.metrics.js';
import { recordUsage } from './mcp-usage.service.js';
import { connectorClientIp } from './request-ip.js';
import { MCP_TOOLS } from './tools/index.js';

export const MCP_MAX_BODY_BYTES = 1024 * 1024;

const SERVER_INSTRUCTIONS = [
  'OFeed connector for orienteering events: discovery, results, split analysis, registration and event management.',
  'Use only data returned by the tools; results may be provisional until marked official.',
  'Never present estimated time losses as facts about mistakes.',
  'Binding operations (entries, cancellations) are only prepared here: give the user the confirmation link and let them approve in OFeed.',
  'If a tool reports a missing permission, ask the user to reconnect OFeed and grant it; do not try other tools to get around it.',
].join(' ');

/** Tools visible to this principal: enabled, feature on and all scopes granted. */
export function visibleTools(
  principal: Pick<ConnectorPrincipal, 'scopes'>,
  features: McpFeatures,
  policies: ReadonlyMap<string, McpToolPolicyValue>,
  settings: Pick<McpRuntimeSettings, 'readOnly' | 'writesEnabled'>,
  catalog: readonly AnyMcpTool[] = MCP_TOOLS,
): AnyMcpTool[] {
  return catalog.filter((tool) => {
    if (policies.get(tool.name)?.enabled === false) return false;
    if (tool.feature && !features[tool.feature]) return false;
    if (tool.category === 'write' && (settings.readOnly || !settings.writesEnabled)) return false;
    return tool.scopes.every((scope) => principal.scopes.has(scope));
  });
}

function originAllowed(origin: string | undefined): boolean {
  if (!origin) return true; // Non-browser clients send no Origin.
  const allowed = env.MCP_ALLOWED_ORIGINS.split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return allowed.includes(origin);
}

function jsonRpcError(
  status: number,
  code: number,
  message: string,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', error: { code, message }, id: null }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
  });
}

function challenge(error?: 'invalid_token' | 'insufficient_scope', description?: string) {
  const parts = [`resource_metadata="${connectorUrls().resourceMetadataUrl}"`];
  if (error) parts.push(`error="${error}"`);
  if (description) parts.push(`error_description="${description}"`);
  return `Bearer ${parts.join(', ')}`;
}

function unauthorized(error?: 'invalid_token', description?: string) {
  mcpAuthorizationDenied.inc({ reason: error ?? 'missing_token' });
  return jsonRpcError(401, -32001, 'Authentication required', {
    'www-authenticate': challenge(error, description),
  });
}

const bearerOf = (header: string | undefined) => {
  const match = header?.match(/^Bearer\s+([A-Za-z0-9._~+/=-]+)$/i);
  return match ? match[1] : null;
};

/**
 * The method is client input. Only known names become metric labels and usage
 * records, otherwise a client could create unbounded Prometheus series.
 */
const KNOWN_METHODS: ReadonlySet<string> = new Set([
  'initialize',
  'ping',
  'tools/list',
  'tools/call',
  'notifications/initialized',
  'notifications/cancelled',
]);

export function methodsOf(body: unknown): string[] {
  const messages = Array.isArray(body) ? body : [body];
  return messages
    .map((message) =>
      message &&
      typeof message === 'object' &&
      typeof (message as { method?: unknown }).method === 'string'
        ? KNOWN_METHODS.has((message as { method: string }).method)
          ? (message as { method: string }).method
          : 'other'
        : 'response',
    )
    .slice(0, 20);
}

export interface McpRouteDeps {
  db: AppPrismaClient;
}

export function createMcpRouter(deps: McpRouteDeps = { db: prisma }) {
  const router = new Hono();
  const { db } = deps;

  router.on(['GET', 'DELETE', 'PUT', 'PATCH'], '/mcp', (c) => {
    if (!env.MCP_ENABLED) return c.notFound();
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return new Response(null, { status: 405, headers: { allow: 'POST' } });
  });

  router.post('/mcp', async (c: Context) => {
    if (!env.MCP_ENABLED) return c.notFound();
    const started = Date.now();
    const correlationId = c.req.header('x-request-id')?.slice(0, 64) || randomUUID();

    if (!originAllowed(c.req.header('origin'))) {
      mcpRequests.inc({ method: 'transport', outcome: 'origin_rejected' });
      return jsonRpcError(403, -32000, 'Origin not allowed');
    }

    const token = bearerOf(c.req.header('authorization'));
    if (!token) {
      mcpRequests.inc({ method: 'transport', outcome: 'unauthenticated' });
      return unauthorized();
    }
    let principal: ConnectorPrincipal;
    try {
      const claims = verifyConnectorAccessToken(token);
      principal = await resolveConnectorPrincipal(db, claims);
    } catch (error) {
      mcpRequests.inc({ method: 'transport', outcome: 'unauthenticated' });
      if (error instanceof PrincipalError) {
        return unauthorized('invalid_token', 'The connection is no longer authorized');
      }
      return unauthorized('invalid_token');
    }

    const settings = await getMcpSettings(db);
    const features = effectiveFeatures(settings);
    if (!features.enabled) {
      mcpRequests.inc({ method: 'transport', outcome: 'disabled' });
      return jsonRpcError(503, -32000, 'The OFeed connector is temporarily disabled', {
        'retry-after': '300',
      });
    }

    const length = Number(c.req.header('content-length') ?? '0');
    if (Number.isFinite(length) && length > MCP_MAX_BODY_BYTES) {
      return jsonRpcError(413, -32600, 'Request too large');
    }
    const raw = await c.req.raw.text();
    const requestBytes = Buffer.byteLength(raw);
    if (requestBytes > MCP_MAX_BODY_BYTES) return jsonRpcError(413, -32600, 'Request too large');
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(raw);
    } catch {
      return jsonRpcError(400, -32700, 'Parse error');
    }

    const userPolicy = await getUserPolicy(db, principal.userId);
    try {
      await seedQuotaFromDatabase(db, principal.userId);
      await enforceTransportLimits({
        limits: settings.limits,
        userId: principal.userId,
        grantId: principal.grantId,
        clientRowId: principal.clientRowId,
        clientPerMinute: principal.clientPerMinute,
        userOverrides: userPolicy.overrides,
        ip: connectorClientIp(c),
      });
    } catch (error) {
      if (error instanceof LimitExceededError) {
        mcpRateLimitRejections.inc({ rule: error.ruleId });
        mcpRequests.inc({ method: 'transport', outcome: 'rate_limited' });
        recordUsage({
          userId: principal.userId,
          clientRowId: principal.clientRowId,
          grantId: principal.grantId,
          kind: 'PROTOCOL',
          method: 'transport',
          toolName: null,
          outcome: 'rate_limited',
          errorCategory: error.ruleId,
          durationMs: Date.now() - started,
          requestBytes,
          responseBytes: 0,
          units: 0,
          correlationId,
        });
        return jsonRpcError(429, -32000, 'Too many requests', {
          'retry-after': String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))),
        });
      }
      if (error instanceof EnforcementUnavailableError) {
        mcpRedisFailures.inc();
        return jsonRpcError(503, -32000, 'Temporarily unavailable', { 'retry-after': '30' });
      }
      throw error;
    }

    void touchGrant(db, principal.grantId, principal.clientRowId).catch((error: unknown) =>
      logger.warn('MCP grant touch failed', {
        error: { message: error instanceof Error ? error.message : 'unknown' },
      }),
    );

    const policies = await getToolPolicies(db);
    const tools = visibleTools(principal, features, policies, settings);
    const auth = {
      isAuthenticated: true as const,
      type: 'jwt' as const,
      userId: principal.userId,
      delegation: {
        channel: 'mcp' as const,
        clientId: principal.clientId,
        grantId: principal.grantId,
        scopes: [...principal.scopes],
      },
    };

    const server = new McpServer(
      { name: 'ofeed', title: 'OFeed', version: '1.0.0' },
      { capabilities: { tools: { listChanged: false } }, instructions: SERVER_INSTRUCTIONS },
    );
    for (const tool of tools) {
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema: tool.input,
          outputSchema: tool.output,
          annotations: annotationsFor(tool),
          _meta: { 'ofeed/risk': tool.risk, 'ofeed/scopes': [...tool.scopes] },
        },
        async (args: unknown, extra: { signal: AbortSignal }) =>
          executeTool(
            tool,
            {
              db,
              principal,
              auth,
              correlationId,
              features,
              now: new Date(),
              hasScope: (scope: ConnectorScope) => principal.scopes.has(scope),
            },
            { settings, toolPolicy: policies.get(tool.name), userPolicy },
            args,
            extra.signal,
            requestBytes,
          ),
      );
    }

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const methods = methodsOf(parsedBody);
    try {
      await server.connect(transport);
      const response = await transport.handleRequest(c.req.raw, {
        parsedBody,
        authInfo: {
          token: '[redacted]',
          clientId: principal.clientId,
          scopes: [...principal.scopes],
          extra: { userId: principal.userId, grantId: principal.grantId },
        },
      });
      for (const method of methods) {
        mcpRequests.inc({ method, outcome: String(response.status) });
        if (method !== 'tools/call') {
          recordUsage({
            userId: principal.userId,
            clientRowId: principal.clientRowId,
            grantId: principal.grantId,
            kind: 'PROTOCOL',
            method,
            toolName: null,
            outcome: response.status < 400 ? 'success' : 'tool_error',
            errorCategory: null,
            durationMs: Date.now() - started,
            requestBytes,
            responseBytes: Number(response.headers.get('content-length') ?? 0),
            units: 0,
            correlationId,
          });
        }
      }
      mcpRequestDuration.observe({ kind: 'transport' }, (Date.now() - started) / 1000);
      const headers = new Headers(response.headers);
      headers.set('cache-control', 'no-store');
      headers.set('x-request-id', correlationId);
      return new Response(response.body, { status: response.status, headers });
    } finally {
      await server.close().catch(() => undefined);
    }
  });

  return router;
}
