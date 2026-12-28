import { mcpAdminSettingsUpdateSchema, mcpRetentionUpdateSchema } from '@repo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../lib/logging.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() },
}));

import { MCP_ADMIN_OPENAPI_PATHS } from '../mcp-admin.openapi.js';
import { updateMcpClient, updateMcpUser } from '../mcp-admin.service.js';
import { methodsOf } from '../mcp.routes.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { createFakeDb } from '../../connector-oauth/__tests__/fake-db.js';

describe('connector administration', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps omitted limits and retention out of a partial update', () => {
    expect(
      mcpAdminSettingsUpdateSchema.parse({
        limits: { userPerMinute: 5 },
        retention: { auditDays: 730 },
      }),
    ).toEqual({ limits: { userPerMinute: 5 }, retention: { auditDays: 730 } });
  });

  it('refuses a daily retention that would truncate the previous month', () => {
    expect(mcpRetentionUpdateSchema.safeParse({ dailyAggregateDays: 61 }).success).toBe(false);
    expect(mcpRetentionUpdateSchema.safeParse({ dailyAggregateDays: 62 }).success).toBe(true);
  });

  it('clears per-user and per-application overrides with a database null', async () => {
    const db = createFakeDb({
      user: [{ id: 7 }],
      connectorClient: [{ id: 'c1' }],
    });

    await updateMcpUser(db as never, 1, 7, { overrides: null });
    await updateMcpClient(db as never, 1, 'c1', { overrides: null });

    expect(db.rows('mcpUserPolicy')[0]!.limitOverrides).toBe(Prisma.DbNull);
    expect(db.rows('connectorClient')[0]!.limitOverrides).toBe(Prisma.DbNull);
  });

  it('maps unknown JSON-RPC methods to one bounded label', () => {
    expect(methodsOf([{ method: 'tools/list' }, { method: 'random-123' }, {}])).toEqual([
      'tools/list',
      'other',
      'response',
    ]);
  });

  it('documents every admin route', () => {
    expect(Object.keys(MCP_ADMIN_OPENAPI_PATHS)).toHaveLength(11);
  });
});
