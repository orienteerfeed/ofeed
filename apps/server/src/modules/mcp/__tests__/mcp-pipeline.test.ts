import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.mock('../../../lib/logging.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import env from '../../../config/env.js';
import { MemoryMultiLimiter } from '../../../lib/redis-rate-limit.js';
import { setLimiterForTests } from '../mcp-limits.service.js';
import { executeTool, unitsFor } from '../mcp-pipeline.js';
import { defaultMcpSettings } from '../mcp-policy.service.js';
import { McpToolError, defineTool, type AnyMcpTool } from '../mcp-tool.js';
import { drainUsageBufferForTests } from '../mcp-usage.service.js';

const originalTimeout = env.MCP_TOOL_TIMEOUT_MS;
const originalMax = env.MCP_MAX_RESPONSE_BYTES;
afterAll(() => {
  env.MCP_TOOL_TIMEOUT_MS = originalTimeout;
  env.MCP_MAX_RESPONSE_BYTES = originalMax;
  setLimiterForTests(undefined);
});

const features = {
  enabled: true,
  personalWrites: true,
  registration: true,
  organizerWrites: true,
  analytics: true,
};

function context(scopes: string[] = ['events:read']) {
  const set = new Set(scopes);
  return {
    db: {} as never,
    principal: {
      userId: 7,
      clientRowId: 'c1',
      clientId: 'ofc_test',
      clientName: 'Test',
      grantId: 'g1',
      scopes: set as never,
    },
    auth: { isAuthenticated: true, type: 'jwt', userId: 7 } as never,
    correlationId: 'corr-1',
    features,
    now: new Date(),
    hasScope: (scope: string) => set.has(scope),
  };
}

function environment(overrides: Partial<ReturnType<typeof defaultMcpSettings>> = {}) {
  return {
    settings: { ...defaultMcpSettings(), ...overrides },
    toolPolicy: undefined,
    userPolicy: { suspended: false, overrides: {} },
  };
}

const echo = defineTool({
  name: 'echo_tool',
  title: 'Echo',
  description: 'test',
  risk: 'R0',
  category: 'read',
  scopes: ['events:read'],
  weight: 3,
  input: z.object({ text: z.string() }),
  output: z.object({ text: z.string() }),
  handler: async (_ctx, input) => ({ text: input.text }),
});

const run = (tool: AnyMcpTool, input: unknown, scopes?: string[], env_ = environment()) =>
  executeTool(tool, context(scopes), env_, input, new AbortController().signal, 100);

const payload = (result: Awaited<ReturnType<typeof run>>) =>
  JSON.parse((result.content[0] as { text: string }).text) as Record<string, unknown> & {
    error?: { code: string; requiredScopes?: string[] };
  };

beforeEach(() => {
  setLimiterForTests({ limiter: new MemoryMultiLimiter(), distributed: true });
  drainUsageBufferForTests();
  env.MCP_TOOL_TIMEOUT_MS = 20000;
  env.MCP_MAX_RESPONSE_BYTES = 262144;
});

describe('executeTool', () => {
  it('runs a permitted tool, returns structured content and charges its weight', async () => {
    const result = await run(echo, { text: 'secret-argument-value' });
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ text: 'secret-argument-value' });
    const [record] = drainUsageBufferForTests();
    expect(record).toMatchObject({
      toolName: 'echo_tool',
      outcome: 'success',
      units: 3,
      userId: 7,
    });
    // Usage records hold metadata only: never arguments or results.
    expect(JSON.stringify(record)).not.toContain('secret-argument-value');
  });

  it('denies a missing scope with a reconnect hint and charges nothing', async () => {
    const result = await run(echo, { text: 'x' }, ['results:read']);
    expect(result.isError).toBe(true);
    expect(payload(result).error).toMatchObject({
      code: 'FORBIDDEN',
      requiredScopes: ['events:read'],
    });
    expect(drainUsageBufferForTests()[0]).toMatchObject({ outcome: 'denied', units: 0 });
  });

  it('refuses writes in read-only mode and disabled features', async () => {
    const write = { ...echo, name: 'write_tool', category: 'write' as const, risk: 'R2' as const };
    expect(
      payload(await run(write, { text: 'x' }, undefined, environment({ readOnly: true }))).error,
    ).toMatchObject({
      code: 'UNAVAILABLE',
    });
    const gated = { ...echo, feature: 'analytics' as const };
    const result = await executeTool(
      gated,
      { ...context(), features: { ...features, analytics: false } },
      environment(),
      { text: 'x' },
      new AbortController().signal,
      1,
    );
    expect(payload(result).error).toMatchObject({ code: 'UNAVAILABLE' });
  });

  it('fails closed for writes when distributed enforcement is unavailable, reads keep working', async () => {
    setLimiterForTests({ limiter: new MemoryMultiLimiter(), distributed: false });
    const write = { ...echo, name: 'write_tool', category: 'write' as const, risk: 'R2' as const };
    expect(payload(await run(write, { text: 'x' })).error).toMatchObject({ code: 'UNAVAILABLE' });
    expect((await run(echo, { text: 'x' })).isError).toBeUndefined();
  });

  it('rejects calls beyond the daily quota without charging them', async () => {
    const env_ = environment({ limits: { ...defaultMcpSettings().limits, dailyUnits: 5 } });
    expect((await run(echo, { text: 'a' }, undefined, env_)).isError).toBeUndefined();
    const rejected = await run(echo, { text: 'b' }, undefined, env_);
    expect(payload(rejected).error).toMatchObject({ code: 'QUOTA_EXCEEDED' });
    expect(drainUsageBufferForTests().map((record) => [record.outcome, record.units])).toEqual([
      ['success', 3],
      ['quota_exceeded', 0],
    ]);
  });

  it('charges 1 unit for not-found and validation failures', async () => {
    const missing = {
      ...echo,
      handler: async () => {
        throw new McpToolError('NOT_FOUND', 'nope');
      },
    };
    expect(payload(await run(missing, { text: 'x' })).error).toMatchObject({ code: 'NOT_FOUND' });
    expect(drainUsageBufferForTests()[0]).toMatchObject({ outcome: 'not_found', units: 1 });
  });

  it('hides internal errors and output that violates the declared schema', async () => {
    const broken = { ...echo, handler: async () => ({ wrong: 'shape', password: 'x' }) as never };
    const result = await run(broken, { text: 'x' });
    expect(payload(result).error).toMatchObject({ code: 'INTERNAL' });
    expect(JSON.stringify(result)).not.toContain('password');
    const crash = {
      ...echo,
      handler: async () => {
        throw new Error('db host 10.0.0.5 refused');
      },
    };
    const crashed = await run(crash, { text: 'x' });
    expect(JSON.stringify(crashed)).not.toContain('10.0.0.5');
    expect(payload(crashed).error).toMatchObject({ code: 'INTERNAL' });
  });

  it('bounds the response size with a pagination hint', async () => {
    env.MCP_MAX_RESPONSE_BYTES = 4096;
    const big = { ...echo, handler: async () => ({ text: 'x'.repeat(10_000) }) };
    expect(payload(await run(big, { text: 'x' })).error).toMatchObject({
      code: 'RESULT_TOO_LARGE',
    });
  });

  it('times out slow tools', async () => {
    env.MCP_TOOL_TIMEOUT_MS = 1000;
    const slow = {
      ...echo,
      handler: () =>
        new Promise<{ text: string }>((resolve) =>
          setTimeout(() => resolve({ text: 'late' }), 3000),
        ),
    };
    expect(payload(await run(slow, { text: 'x' })).error).toMatchObject({ code: 'TIMEOUT' });
  });

  it('bounds complexity surcharges to three times the weight', () => {
    const costly = { ...echo, complexity: () => 1000 };
    expect(unitsFor(costly, undefined, {})).toBe(9);
    expect(unitsFor(costly, { enabled: true, weight: 1, perMinuteLimit: null }, {})).toBe(3);
  });
});
