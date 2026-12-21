import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mcpRetentionSchema } from '@repo/shared';
import { z } from 'zod';

vi.mock('../../../lib/logging.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import env from '../../../config/env.js';
import { MemoryMultiLimiter } from '../../../lib/redis-rate-limit.js';
import { readQuotaUsage, setLimiterForTests } from '../mcp-limits.service.js';
import { executeTool, unitsFor } from '../mcp-pipeline.js';
import { defaultMcpSettings, resetMcpPolicyCaches } from '../mcp-policy.service.js';
import { McpToolError, defineTool, type AnyMcpTool } from '../mcp-tool.js';
import {
  drainUsageBufferForTests,
  flushUsage,
  recordUsage,
  runUsageMaintenance,
} from '../mcp-usage.service.js';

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

  it('refunds the quota reservation when the concurrency limit refuses the call', async () => {
    const env_ = environment({
      limits: { ...defaultMcpSettings().limits, concurrencyPerUser: 1 },
    });
    let releaseSlow: () => void = () => undefined;
    const slow = {
      ...echo,
      handler: async (_ctx: unknown, input: { text: string }) => {
        await new Promise<void>((resolve) => {
          releaseSlow = resolve;
        });
        return { text: input.text };
      },
    } as AnyMcpTool;
    const first = run(slow, { text: 'a' }, undefined, env_);
    await vi.waitFor(() => expect(readQuotaUsage(7)).resolves.toMatchObject({ day: 3 }));
    const refused = await run(echo, { text: 'b' }, undefined, env_);
    expect(payload(refused).error).toMatchObject({ code: 'RATE_LIMITED' });
    // Only the running call holds units; the refused one was given back.
    expect(await readQuotaUsage(7)).toMatchObject({ day: 3, month: 3 });
    releaseSlow();
    expect((await first).isError).toBeUndefined();
    expect(drainUsageBufferForTests().map((record) => [record.outcome, record.units])).toEqual([
      ['rate_limited', 0],
      ['success', 3],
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

describe('flushUsage', () => {
  it('drops buffered records of accounts erased after the call', async () => {
    const usage = (userId: number) => ({
      userId,
      clientRowId: 'c1',
      grantId: 'g1',
      kind: 'TOOL' as const,
      method: 'tools/call',
      toolName: 'echo_tool',
      outcome: 'success' as const,
      errorCategory: null,
      correlationId: null,
      durationMs: 1,
      requestBytes: 10,
      responseBytes: 10,
      units: 1,
    });
    recordUsage(usage(7));
    recordUsage(usage(42));
    const written: Array<{ userId?: number | null }> = [];
    const db = {
      user: {
        findMany: vi.fn(async () => [{ id: 42 }]),
      },
      mcpUsageRecord: {
        createMany: vi.fn(async ({ data }: { data: Array<{ userId?: number | null }> }) => {
          written.push(...data);
          return { count: data.length };
        }),
      },
    };
    await flushUsage(db as never);
    expect(db.user.findMany).toHaveBeenCalledWith({
      where: { id: { in: [7, 42] }, deletedAt: { not: null } },
      select: { id: true },
    });
    expect(written.map((record) => record.userId)).toEqual([7]);
  });
});

describe('usage maintenance and retention', () => {
  it('requires usage records to outlive the day they belong to', () => {
    expect(mcpRetentionSchema.shape.usageRecordDays.safeParse(1).success).toBe(false);
    expect(mcpRetentionSchema.shape.usageRecordDays.safeParse(2).success).toBe(true);
  });

  it('rebuilds yesterday only while its raw records are complete', async () => {
    resetMcpPolicyCaches();
    const rolledUp: string[] = [];
    const deletedBefore: Date[] = [];
    const model = new Proxy(
      {},
      {
        get: (_target, method: string) =>
          vi.fn(async (args?: { where?: Record<string, unknown> }) => {
            if (method === 'groupBy') {
              const occurredAt = args?.where?.occurredAt as { gte?: Date } | undefined;
              if (occurredAt?.gte) rolledUp.push(occurredAt.gte.toISOString().slice(0, 10));
              return [];
            }
            if (method === 'deleteMany') {
              const occurredAt = args?.where?.occurredAt as { lt?: Date } | undefined;
              if (occurredAt?.lt) deletedBefore.push(occurredAt.lt);
            }
            if (method === 'findUnique') return null;
            if (method === 'count') return 0;
            return { count: 0 };
          }),
      },
    );
    const db = new Proxy({} as Record<string, unknown>, {
      get: (_target, prop: string) =>
        prop === '$transaction' ? async (fn: (tx: unknown) => Promise<unknown>) => fn(db) : model,
    });
    // Five minutes past midnight UTC with the default 30-day record retention.
    await runUsageMaintenance(db as never, Date.UTC(2026, 11, 20, 0, 5));
    expect(rolledUp).toEqual(['2026-12-19', '2026-12-20']);
    expect(deletedBefore[0]!.toISOString()).toBe('2026-11-20T00:05:00.000Z');
  });
});
