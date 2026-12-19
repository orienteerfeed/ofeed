import type {
  McpAdminClientUpdate,
  McpAdminSettingsUpdate,
  McpAdminToolUpdate,
  McpAdminUserUpdate,
} from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { NotFoundError } from '../../exceptions/index.js';
import {
  revokeAllUserGrants,
  revokeConnectorGrant,
  splitScopes,
} from '../connector-oauth/connector-grant.service.js';
import { writeAudit } from '../organizer/audit.js';
import { readQuotaUsage } from './mcp-limits.service.js';
import { effectiveFeatures, getMcpSettings, invalidateMcpPolicy } from './mcp-policy.service.js';
import { MCP_TOOLS } from './tools/index.js';

/**
 * Platform administration of the MCP connector (brief §20). Every change is
 * audited (`mcp.admin.*`) and propagated to all replicas. Usage values are
 * metadata only; token figures are estimates.
 */
const DAY = 86_400_000;
const num = (value: bigint | number | null | undefined) => Number(value ?? 0);

function sinceDays(days: number, now: Date) {
  const start = new Date(now.getTime() - days * DAY);
  start.setUTCHours(0, 0, 0, 0);
  return start;
}

export async function mcpAdminOverview(db: AppPrismaClient, days = 30, now = new Date()) {
  const from = sinceDays(days, now);
  const settings = await getMcpSettings(db);
  const [series, byTool, byUser, byClient, activeGrants, activeClients, last24h] =
    await Promise.all([
      db.mcpUsageDaily.groupBy({
        by: ['day'],
        where: { day: { gte: from } },
        _sum: { calls: true, units: true, estInputTokens: true, estOutputTokens: true },
        orderBy: { day: 'asc' },
      }),
      db.mcpUsageDaily.groupBy({
        by: ['toolName'],
        where: { day: { gte: from } },
        _sum: { calls: true, units: true, durationMsSum: true },
        _max: { durationMsMax: true },
        orderBy: { _sum: { units: 'desc' } },
        take: 50,
      }),
      db.mcpUsageDaily.groupBy({
        by: ['userId'],
        where: { day: { gte: from } },
        _sum: { calls: true, units: true },
        orderBy: { _sum: { units: 'desc' } },
        take: 10,
      }),
      db.mcpUsageDaily.groupBy({
        by: ['clientRowId'],
        where: { day: { gte: from } },
        _sum: { calls: true, units: true },
        orderBy: { _sum: { units: 'desc' } },
        take: 10,
      }),
      db.connectorGrant.count({ where: { revokedAt: null } }),
      db.connectorClient.count({
        where: { disabledAt: null, grants: { some: { revokedAt: null } } },
      }),
      db.mcpUsageRecord.groupBy({
        by: ['outcome'],
        where: { occurredAt: { gte: new Date(now.getTime() - DAY) }, kind: 'TOOL' },
        _count: { _all: true },
      }),
    ]);
  const errorsByOutcome = await db.mcpUsageDaily.groupBy({
    by: ['outcome'],
    where: { day: { gte: from } },
    _sum: { calls: true },
  });
  const [users, clients] = await Promise.all([
    db.user.findMany({
      where: { id: { in: byUser.map((row) => row.userId) } },
      select: { id: true, firstname: true, lastname: true },
    }),
    db.connectorClient.findMany({
      where: { id: { in: byClient.map((row) => row.clientRowId) } },
      select: { id: true, name: true },
    }),
  ]);
  const userNames = new Map(users.map((user) => [user.id, `${user.firstname} ${user.lastname}`]));
  const clientNames = new Map(clients.map((client) => [client.id, client.name]));
  return {
    settings,
    features: effectiveFeatures(settings),
    activeGrants,
    activeClients,
    last24h: Object.fromEntries(last24h.map((row) => [row.outcome, row._count._all])),
    outcomes: Object.fromEntries(errorsByOutcome.map((row) => [row.outcome, row._sum.calls ?? 0])),
    series: series.map((row) => ({
      day: row.day.toISOString().slice(0, 10),
      calls: row._sum.calls ?? 0,
      units: row._sum.units ?? 0,
      estTokens: num(row._sum.estInputTokens) + num(row._sum.estOutputTokens),
    })),
    tools: byTool.map((row) => ({
      toolName: row.toolName,
      calls: row._sum.calls ?? 0,
      units: row._sum.units ?? 0,
      avgDurationMs: row._sum.calls ? Math.round(num(row._sum.durationMsSum) / row._sum.calls) : 0,
      maxDurationMs: row._max.durationMsMax ?? 0,
    })),
    topUsers: byUser.map((row) => ({
      userId: row.userId,
      name: userNames.get(row.userId) ?? null,
      calls: row._sum.calls ?? 0,
      units: row._sum.units ?? 0,
    })),
    topClients: byClient.map((row) => ({
      clientRowId: row.clientRowId,
      name: clientNames.get(row.clientRowId) ?? null,
      calls: row._sum.calls ?? 0,
      units: row._sum.units ?? 0,
    })),
    estimateNotice:
      "Token figures are estimates from payload size; the assistant's real token usage is not visible to OFeed.",
  };
}

export async function mcpAdminUsers(
  db: AppPrismaClient,
  input: { query?: string; limit: number; offset: number },
  now = new Date(),
) {
  const where: Prisma.UserWhereInput = {
    OR: [{ connectorGrants: { some: {} } }, { mcpPolicy: { isNot: null } }],
    ...(input.query
      ? {
          AND: [
            {
              OR: [
                { email: { contains: input.query } },
                { firstname: { contains: input.query } },
                { lastname: { contains: input.query } },
              ],
            },
          ],
        }
      : {}),
  };
  const [total, users] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      orderBy: { id: 'asc' },
      skip: input.offset,
      take: input.limit,
      select: {
        id: true,
        email: true,
        firstname: true,
        lastname: true,
        mcpPolicy: { select: { suspendedAt: true, suspendReason: true, limitOverrides: true } },
        connectorGrants: {
          where: { revokedAt: null },
          select: {
            id: true,
            scopes: true,
            createdAt: true,
            lastUsedAt: true,
            client: { select: { name: true } },
          },
        },
      },
    }),
  ]);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const usage = await db.mcpUsageDaily.groupBy({
    by: ['userId'],
    where: { userId: { in: users.map((user) => user.id) }, day: { gte: monthStart } },
    _sum: { calls: true, units: true },
  });
  const usageByUser = new Map(usage.map((row) => [row.userId, row._sum]));
  return {
    total,
    items: users.map((user) => ({
      userId: user.id,
      email: user.email,
      name: `${user.firstname} ${user.lastname}`,
      suspended: Boolean(user.mcpPolicy?.suspendedAt),
      suspendReason: user.mcpPolicy?.suspendReason ?? null,
      overrides: user.mcpPolicy?.limitOverrides ?? null,
      monthCalls: usageByUser.get(user.id)?.calls ?? 0,
      monthUnits: usageByUser.get(user.id)?.units ?? 0,
      grants: user.connectorGrants.map((grant) => ({
        id: grant.id,
        clientName: grant.client.name,
        scopes: splitScopes(grant.scopes),
        createdAt: grant.createdAt.toISOString(),
        lastUsedAt: grant.lastUsedAt?.toISOString() ?? null,
      })),
    })),
  };
}

export async function mcpAdminUserQuota(userId: number) {
  return readQuotaUsage(userId);
}

export async function updateMcpUser(
  db: AppPrismaClient,
  actorId: number,
  userId: number,
  input: McpAdminUserUpdate,
) {
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) throw new NotFoundError('User not found');
  const data: Prisma.McpUserPolicyUncheckedUpdateInput = { updatedById: actorId };
  if (input.suspended !== undefined) {
    data.suspendedAt = input.suspended ? new Date() : null;
    data.suspendReason = input.suspended ? (input.reason ?? null) : null;
  }
  if (input.overrides !== undefined) {
    data.limitOverrides = input.overrides === null ? (null as never) : input.overrides;
  }
  await db.$transaction(async (tx) => {
    await tx.mcpUserPolicy.upsert({
      where: { userId },
      create: { userId, ...(data as Prisma.McpUserPolicyUncheckedCreateInput) },
      update: data,
    });
    await writeAudit(tx, {
      actorId,
      action:
        input.suspended === true
          ? 'mcp.admin.user.suspend'
          : input.suspended === false
            ? 'mcp.admin.user.restore'
            : 'mcp.admin.user.limits',
      targetType: 'User',
      targetId: String(userId),
      details: { fields: Object.keys(input) },
    });
  });
  await invalidateMcpPolicy({ type: 'user', userId });
  return { userId };
}

export async function revokeMcpUserGrants(db: AppPrismaClient, actorId: number, userId: number) {
  const revoked = await revokeAllUserGrants(db, {
    userId,
    by: 'ADMIN',
    reason: 'admin_revoked_all',
    actorId,
  });
  return { revoked };
}

export async function revokeMcpGrant(db: AppPrismaClient, actorId: number, grantId: string) {
  const revoked = await revokeConnectorGrant(db, {
    grantId,
    by: 'ADMIN',
    reason: 'admin_revoked',
    actorId,
  });
  if (!revoked) throw new NotFoundError('Active grant not found');
  return { revoked };
}

export async function mcpAdminClients(db: AppPrismaClient, now = new Date()) {
  const from = sinceDays(30, now);
  const clients = await db.connectorClient.findMany({
    orderBy: [{ lastUsedAt: 'desc' }, { createdAt: 'desc' }],
    take: 500,
    select: {
      id: true,
      clientId: true,
      registrationType: true,
      name: true,
      clientUri: true,
      redirectUris: true,
      disabledAt: true,
      disabledReason: true,
      limitOverrides: true,
      createdAt: true,
      lastUsedAt: true,
      _count: { select: { grants: { where: { revokedAt: null } } } },
    },
  });
  const usage = await db.mcpUsageDaily.groupBy({
    by: ['clientRowId', 'outcome'],
    where: { day: { gte: from }, clientRowId: { in: clients.map((client) => client.id) } },
    _sum: { calls: true, units: true },
  });
  const stats = new Map<string, { calls: number; units: number; errors: number }>();
  for (const row of usage) {
    const entry = stats.get(row.clientRowId) ?? { calls: 0, units: 0, errors: 0 };
    entry.calls += row._sum.calls ?? 0;
    entry.units += row._sum.units ?? 0;
    if (row.outcome !== 'success') entry.errors += row._sum.calls ?? 0;
    stats.set(row.clientRowId, entry);
  }
  return clients.map((client) => {
    const entry = stats.get(client.id) ?? { calls: 0, units: 0, errors: 0 };
    return {
      id: client.id,
      clientId: client.clientId,
      registrationType: client.registrationType,
      name: client.name,
      clientUri: client.clientUri,
      redirectUris: client.redirectUris,
      disabled: client.disabledAt !== null,
      disabledReason: client.disabledReason,
      overrides: client.limitOverrides,
      createdAt: client.createdAt.toISOString(),
      lastUsedAt: client.lastUsedAt?.toISOString() ?? null,
      activeGrants: client._count.grants,
      calls30d: entry.calls,
      units30d: entry.units,
      errorRate30d: entry.calls ? Math.round((entry.errors / entry.calls) * 1000) / 1000 : 0,
    };
  });
}

export async function updateMcpClient(
  db: AppPrismaClient,
  actorId: number,
  clientRowId: string,
  input: McpAdminClientUpdate,
) {
  const client = await db.connectorClient.findUnique({
    where: { id: clientRowId },
    select: { id: true },
  });
  if (!client) throw new NotFoundError('Client not found');
  const data: Prisma.ConnectorClientUpdateInput = {};
  if (input.disabled !== undefined) {
    data.disabledAt = input.disabled ? new Date() : null;
    data.disabledReason = input.disabled ? (input.reason ?? null) : null;
  }
  if (input.overrides !== undefined) {
    data.limitOverrides = input.overrides === null ? (null as never) : input.overrides;
  }
  await db.$transaction(async (tx) => {
    await tx.connectorClient.update({ where: { id: clientRowId }, data });
    await writeAudit(tx, {
      actorId,
      action:
        input.disabled === true
          ? 'mcp.admin.client.disable'
          : input.disabled === false
            ? 'mcp.admin.client.enable'
            : 'mcp.admin.client.limits',
      targetType: 'ConnectorClient',
      targetId: clientRowId,
      details: { fields: Object.keys(input) },
    });
  });
  await invalidateMcpPolicy({ type: 'client', clientRowId });
  return { id: clientRowId };
}

export async function mcpAdminTools(db: AppPrismaClient, now = new Date()) {
  const [policies, usage] = await Promise.all([
    db.mcpToolPolicy.findMany(),
    db.mcpUsageDaily.groupBy({
      by: ['toolName', 'outcome'],
      where: { day: { gte: sinceDays(30, now) } },
      _sum: { calls: true, units: true, durationMsSum: true },
    }),
  ]);
  const policyByName = new Map(policies.map((policy) => [policy.toolName, policy]));
  return MCP_TOOLS.map((tool) => {
    const rows = usage.filter((row) => row.toolName === tool.name);
    const calls = rows.reduce((sum, row) => sum + (row._sum.calls ?? 0), 0);
    const errors = rows
      .filter((row) => row.outcome !== 'success')
      .reduce((sum, row) => sum + (row._sum.calls ?? 0), 0);
    const policy = policyByName.get(tool.name);
    return {
      name: tool.name,
      title: tool.title,
      risk: tool.risk,
      category: tool.category,
      scopes: [...tool.scopes],
      feature: tool.feature ?? null,
      defaultWeight: tool.weight,
      enabled: policy?.enabled ?? true,
      weight: policy?.weight ?? null,
      perMinuteLimit: policy?.perMinuteLimit ?? null,
      calls30d: calls,
      units30d: rows.reduce((sum, row) => sum + (row._sum.units ?? 0), 0),
      errorRate30d: calls ? Math.round((errors / calls) * 1000) / 1000 : 0,
      avgDurationMs: calls
        ? Math.round(rows.reduce((sum, row) => sum + num(row._sum.durationMsSum), 0) / calls)
        : 0,
    };
  });
}

export async function updateMcpTool(
  db: AppPrismaClient,
  actorId: number,
  toolName: string,
  input: McpAdminToolUpdate,
) {
  if (!MCP_TOOLS.some((tool) => tool.name === toolName)) throw new NotFoundError('Tool not found');
  await db.$transaction(async (tx) => {
    await tx.mcpToolPolicy.upsert({
      where: { toolName },
      create: {
        toolName,
        enabled: input.enabled ?? true,
        weight: input.weight ?? null,
        perMinuteLimit: input.perMinuteLimit ?? null,
        updatedById: actorId,
      },
      update: { ...input, updatedById: actorId },
    });
    await writeAudit(tx, {
      actorId,
      action: 'mcp.admin.tool.update',
      targetType: 'McpTool',
      targetId: toolName,
      details: input as Prisma.InputJsonValue,
    });
  });
  await invalidateMcpPolicy({ type: 'tools' });
  return { toolName };
}

export async function updateMcpSettings(
  db: AppPrismaClient,
  actorId: number,
  input: McpAdminSettingsUpdate,
) {
  const current = await getMcpSettings(db, 0);
  const { limits, retention, ...flags } = input;
  const merged = {
    ...flags,
    limits: { ...current.limits, ...(limits ?? {}) },
    retention: { ...current.retention, ...(retention ?? {}) },
  };
  await db.$transaction(async (tx) => {
    await tx.mcpSettings.upsert({
      where: { id: 1 },
      create: {
        id: 1,
        enabled: flags.enabled ?? current.enabled,
        readOnly: flags.readOnly ?? current.readOnly,
        writesEnabled: flags.writesEnabled ?? current.writesEnabled,
        registrationEnabled: flags.registrationEnabled ?? current.registrationEnabled,
        organizerWritesEnabled: flags.organizerWritesEnabled ?? current.organizerWritesEnabled,
        analyticsEnabled: flags.analyticsEnabled ?? current.analyticsEnabled,
        limits: merged.limits,
        retention: merged.retention,
        updatedById: actorId,
      },
      update: { ...merged, updatedById: actorId },
    });
    await writeAudit(tx, {
      actorId,
      action: 'mcp.admin.settings.update',
      targetType: 'McpSettings',
      targetId: '1',
      details: input as Prisma.InputJsonValue,
    });
  });
  await invalidateMcpPolicy({ type: 'settings' });
  return getMcpSettings(db, 0);
}
