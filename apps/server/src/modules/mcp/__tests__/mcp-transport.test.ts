import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/logging.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import env from '../../../config/env.js';
import { MemoryMultiLimiter } from '../../../lib/redis-rate-limit.js';
import { signAccessToken } from '../../auth/access-token.js';
import { resetGrantCaches } from '../../connector-oauth/connector-grant.service.js';
import { signConnectorAccessToken } from '../../connector-oauth/connector.token.js';
import { createFakeDb } from '../../connector-oauth/__tests__/fake-db.js';
import { setLimiterForTests } from '../mcp-limits.service.js';
import { resetMcpPolicyCaches } from '../mcp-policy.service.js';
import { drainUsageBufferForTests } from '../mcp-usage.service.js';
import { createMcpRouter } from '../mcp.routes.js';

const original = {
  enabled: env.MCP_ENABLED,
  origins: env.MCP_ALLOWED_ORIGINS,
  analytics: env.MCP_FEATURE_ANALYTICS,
};
beforeAll(() => {
  env.MCP_ENABLED = true;
  env.MCP_ALLOWED_ORIGINS = 'https://assistant.example';
  env.MCP_FEATURE_ANALYTICS = false;
});
afterAll(() => {
  env.MCP_ENABLED = original.enabled;
  env.MCP_ALLOWED_ORIGINS = original.origins;
  env.MCP_FEATURE_ANALYTICS = original.analytics;
  setLimiterForTests(undefined);
});

function setup(scopes = 'events:read results:read', extra: Record<string, unknown[]> = {}) {
  resetGrantCaches();
  resetMcpPolicyCaches();
  drainUsageBufferForTests();
  setLimiterForTests({ limiter: new MemoryMultiLimiter(), distributed: true });
  const db = createFakeDb({
    user: [{ id: 7, active: true, deletedAt: null }],
    connectorClient: [{ id: 'c1', clientId: 'ofc_test', name: 'Test', disabledAt: null }],
    connectorGrant: [
      { id: 'g1', userId: 7, clientRowId: 'c1', scopes, revokedAt: null, lastUsedAt: null },
    ],
    ...(extra as Record<string, Record<string, unknown>[]>),
  });
  const router = createMcpRouter({ db: db as never });
  const token = signConnectorAccessToken({
    userId: 7,
    clientId: 'ofc_test',
    grantId: 'g1',
    scopes: scopes.split(' '),
  });
  return { db, router, token };
}

let nextId = 1;
function rpc(
  router: ReturnType<typeof createMcpRouter>,
  method: string,
  params: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) {
  return router.request('/mcp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': '2025-06-18',
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  });
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

describe('/mcp transport security', () => {
  beforeEach(() => vi.useRealTimers());

  it('answers 401 with a resource_metadata challenge when no token is sent', async () => {
    const { router } = setup();
    const response = await rpc(router, 'tools/list');
    expect(response.status).toBe(401);
    const challenge = response.headers.get('www-authenticate') ?? '';
    expect(challenge).toContain('Bearer');
    expect(challenge).toContain('resource_metadata="');
    expect(challenge).toContain('/.well-known/oauth-protected-resource/mcp');
  });

  it('rejects first-party user access tokens (token confusion)', async () => {
    const { router } = setup();
    const response = await rpc(router, 'tools/list', {}, bearer(signAccessToken(7, randomUUID())));
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toContain('error="invalid_token"');
  });

  it('rejects browser origins that are not allowed (DNS rebinding guard)', async () => {
    const { router, token } = setup();
    const response = await rpc(
      router,
      'tools/list',
      {},
      { ...bearer(token), origin: 'https://evil.example' },
    );
    expect(response.status).toBe(403);
    const allowed = await rpc(
      router,
      'tools/list',
      {},
      { ...bearer(token), origin: 'https://assistant.example' },
    );
    expect(allowed.status).toBe(200);
  });

  it('lists only tools allowed by the granted scopes and enabled features', async () => {
    const { router, token } = setup();
    const response = await rpc(router, 'tools/list', {}, bearer(token));
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      result: { tools: Array<{ name: string; annotations?: Record<string, unknown> }> };
    };
    const names = body.result.tools.map((tool) => tool.name);
    expect(names).toContain('search_events');
    expect(names).toContain('get_class_results');
    expect(names).not.toContain('create_entry_draft');
    expect(names).not.toContain('submit_entry_order');
    expect(names).not.toContain('list_my_events');
    expect(names).not.toContain('analyze_race_performance');
    expect(names).not.toContain('get_my_profile');
    const search = body.result.tools.find((tool) => tool.name === 'search_events')!;
    expect(search.annotations).toMatchObject({ readOnlyHint: true });
  });

  it('cannot call a tool outside the granted scopes', async () => {
    const { router, token, db } = setup();
    const response = await rpc(
      router,
      'tools/call',
      { name: 'create_entry_draft', arguments: { eventId: 'e1', draft: { items: [] } } },
      bearer(token),
    );
    const body = (await response.json()) as { result?: { isError?: boolean }; error?: unknown };
    expect(body.error ?? body.result?.isError).toBeTruthy();
    expect(db.rows('entryDraft')).toHaveLength(0);
  });

  it('stops a revoked grant on the next request', async () => {
    const { router, token, db } = setup();
    expect((await rpc(router, 'tools/list', {}, bearer(token))).status).toBe(200);
    db.rows('connectorGrant')[0]!.revokedAt = new Date();
    resetGrantCaches();
    const response = await rpc(router, 'tools/list', {}, bearer(token));
    expect(response.status).toBe(401);
  });

  it('honours the database kill switch with 503', async () => {
    const { router, token } = setup('events:read', {
      mcpSettings: [
        {
          id: 1,
          enabled: false,
          readOnly: false,
          writesEnabled: true,
          registrationEnabled: true,
          organizerWritesEnabled: true,
          analyticsEnabled: true,
          limits: null,
          retention: null,
        },
      ],
    });
    const response = await rpc(router, 'tools/list', {}, bearer(token));
    expect(response.status).toBe(503);
  });

  it('returns 429 with Retry-After when the per-user limit is exhausted', async () => {
    const { router, token } = setup('events:read', {
      mcpSettings: [
        {
          id: 1,
          enabled: true,
          readOnly: false,
          writesEnabled: true,
          registrationEnabled: true,
          organizerWritesEnabled: true,
          analyticsEnabled: true,
          limits: { userPerMinute: 2 },
          retention: null,
        },
      ],
    });
    expect((await rpc(router, 'tools/list', {}, bearer(token))).status).toBe(200);
    expect((await rpc(router, 'tools/list', {}, bearer(token))).status).toBe(200);
    const limited = await rpc(router, 'tools/list', {}, bearer(token));
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    const usage = drainUsageBufferForTests();
    expect(usage.some((record) => record.outcome === 'rate_limited')).toBe(true);
  });

  it('applies an administrator limit override for the application', async () => {
    const { router, token, db } = setup();
    db.rows('connectorClient')[0]!.limitOverrides = { clientPerMinute: 1 };
    resetGrantCaches();
    expect((await rpc(router, 'tools/list', {}, bearer(token))).status).toBe(200);
    const limited = await rpc(router, 'tools/list', {}, bearer(token));
    expect(limited.status).toBe(429);
  });

  it('is stateless: GET and DELETE are 405', async () => {
    const { router } = setup();
    expect((await router.request('/mcp', { method: 'GET' })).status).toBe(405);
    expect((await router.request('/mcp', { method: 'DELETE' })).status).toBe(405);
  });

  it('answers 404 while the connector is disabled by configuration', async () => {
    const { router, token } = setup();
    env.MCP_ENABLED = false;
    try {
      expect((await rpc(router, 'tools/list', {}, bearer(token))).status).toBe(404);
    } finally {
      env.MCP_ENABLED = true;
    }
  });
});
