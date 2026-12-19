import {
  mcpLimitsSchema,
  mcpRetentionSchema,
  userLimitOverridesSchema,
  type McpLimits,
  type McpRetention,
  type UserLimitOverrides,
} from '@repo/shared';
import { z } from 'zod';
import env from '../../config/env.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { publishShared, subscribeShared } from '../../lib/redis.js';

type Db = AppPrismaClient | Prisma.TransactionClient;

/**
 * Runtime MCP configuration (ADR 0037). Environment flags are the upper bound;
 * database settings can only narrow them. Values are cached per replica for a
 * short time and invalidated across replicas through Redis pub/sub.
 */
export {
  clientLimitOverridesSchema,
  mcpLimitsSchema,
  mcpRetentionSchema,
  userLimitOverridesSchema,
  type McpLimits,
  type McpRetention,
  type UserLimitOverrides,
} from '@repo/shared';

export interface McpRuntimeSettings {
  enabled: boolean;
  readOnly: boolean;
  writesEnabled: boolean;
  registrationEnabled: boolean;
  organizerWritesEnabled: boolean;
  analyticsEnabled: boolean;
  limits: McpLimits;
  retention: McpRetention;
}

export interface McpToolPolicyValue {
  enabled: boolean;
  weight: number | null;
  perMinuteLimit: number | null;
}

const CACHE_MS = 15_000;
const CHANNEL = 'ofeed:mcp:config';

let settingsCache: { value: McpRuntimeSettings; at: number } | undefined;
let toolCache: { value: Map<string, McpToolPolicyValue>; at: number } | undefined;
const userCache = new Map<number, { value: UserPolicyValue; at: number }>();

export interface UserPolicyValue {
  suspended: boolean;
  overrides: UserLimitOverrides;
}

export function defaultMcpSettings(): McpRuntimeSettings {
  return {
    enabled: true,
    readOnly: false,
    writesEnabled: true,
    registrationEnabled: true,
    organizerWritesEnabled: true,
    analyticsEnabled: true,
    limits: mcpLimitsSchema.parse({}),
    retention: mcpRetentionSchema.parse({}),
  };
}

function parseJson<T>(schema: z.ZodType<T>, value: unknown, fallback: T): T {
  const parsed = schema.safeParse(value ?? {});
  return parsed.success ? parsed.data : fallback;
}

export async function getMcpSettings(db: Db, now = Date.now()): Promise<McpRuntimeSettings> {
  if (settingsCache && now - settingsCache.at < CACHE_MS) return settingsCache.value;
  const row = await db.mcpSettings.findUnique({ where: { id: 1 } });
  const defaults = defaultMcpSettings();
  const value: McpRuntimeSettings = row
    ? {
        enabled: row.enabled,
        readOnly: row.readOnly,
        writesEnabled: row.writesEnabled,
        registrationEnabled: row.registrationEnabled,
        organizerWritesEnabled: row.organizerWritesEnabled,
        analyticsEnabled: row.analyticsEnabled,
        limits: parseJson(mcpLimitsSchema, row.limits, defaults.limits),
        retention: parseJson(mcpRetentionSchema, row.retention, defaults.retention),
      }
    : defaults;
  settingsCache = { value, at: now };
  return value;
}

export async function getToolPolicies(
  db: Db,
  now = Date.now(),
): Promise<Map<string, McpToolPolicyValue>> {
  if (toolCache && now - toolCache.at < CACHE_MS) return toolCache.value;
  const rows = await db.mcpToolPolicy.findMany();
  const value = new Map(
    rows.map((row) => [
      row.toolName,
      { enabled: row.enabled, weight: row.weight, perMinuteLimit: row.perMinuteLimit },
    ]),
  );
  toolCache = { value, at: now };
  return value;
}

export async function getUserPolicy(
  db: Db,
  userId: number,
  now = Date.now(),
): Promise<UserPolicyValue> {
  const cached = userCache.get(userId);
  if (cached && now - cached.at < CACHE_MS) return cached.value;
  const row = await db.mcpUserPolicy.findUnique({ where: { userId } });
  const value: UserPolicyValue = {
    suspended: Boolean(row?.suspendedAt),
    overrides: parseJson(userLimitOverridesSchema, row?.limitOverrides, {}),
  };
  if (userCache.size > 10_000) userCache.clear();
  userCache.set(userId, { value, at: now });
  return value;
}

/** Effective feature switches: environment AND database. */
export function effectiveFeatures(settings: McpRuntimeSettings) {
  const writes = settings.enabled && settings.writesEnabled && !settings.readOnly;
  return {
    enabled: env.MCP_ENABLED && settings.enabled,
    personalWrites: writes,
    registration: writes && env.MCP_FEATURE_REGISTRATION && settings.registrationEnabled,
    organizerWrites: writes && env.MCP_FEATURE_ORGANIZER_WRITES && settings.organizerWritesEnabled,
    analytics: env.MCP_FEATURE_ANALYTICS && settings.analyticsEnabled,
  };
}

export type McpInvalidation =
  | { type: 'settings' }
  | { type: 'tools' }
  | { type: 'user'; userId: number }
  | { type: 'grant'; grantId: string }
  | { type: 'client'; clientRowId: string };

const invalidationListeners = new Set<(message: McpInvalidation) => void>();

export function onMcpInvalidation(listener: (message: McpInvalidation) => void): () => void {
  invalidationListeners.add(listener);
  return () => invalidationListeners.delete(listener);
}

function applyInvalidation(message: McpInvalidation) {
  if (message.type === 'settings') settingsCache = undefined;
  if (message.type === 'tools') toolCache = undefined;
  if (message.type === 'user') userCache.delete(message.userId);
  for (const listener of invalidationListeners) listener(message);
}

const invalidationSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('settings') }),
  z.object({ type: z.literal('tools') }),
  z.object({ type: z.literal('user'), userId: z.number().int().positive() }),
  z.object({ type: z.literal('grant'), grantId: z.string().max(64) }),
  z.object({ type: z.literal('client'), clientRowId: z.string().max(64) }),
]);

/** Applies locally at once and broadcasts to other replicas (best effort; caches also expire). */
export async function invalidateMcpPolicy(message: McpInvalidation): Promise<void> {
  applyInvalidation(message);
  await publishShared(CHANNEL, JSON.stringify(message));
}

export async function startMcpPolicySubscription(): Promise<() => void> {
  return subscribeShared(CHANNEL, (raw) => {
    try {
      const parsed = invalidationSchema.safeParse(JSON.parse(raw));
      if (parsed.success) applyInvalidation(parsed.data);
    } catch {
      /* Ignore malformed messages; caches expire on their own. */
    }
  });
}

/** Test seam. */
export function resetMcpPolicyCaches() {
  settingsCache = undefined;
  toolCache = undefined;
  userCache.clear();
}
