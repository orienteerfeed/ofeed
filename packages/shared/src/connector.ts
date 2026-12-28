import { z } from 'zod';

/**
 * Delegated OAuth scopes for AI connectors (MCP). A scope is an upper bound on
 * what a connected application may do on the user's behalf; the server still
 * checks ownership, event permissions and publication on every call.
 */
export const CONNECTOR_SCOPES = [
  'profile:read',
  'events:read',
  'results:read',
  'analytics:read',
  'personal:read',
  'personal:write',
  'entries:read',
  'entries:write',
  'entries:cancel',
  'payments:read',
  'organizer:read',
  'events:write',
  'classes:write',
  'courses:write',
  'organizer:entries:read',
  'organizer:startlists:write',
  'organizer:operations:read',
] as const;

export type ConnectorScope = (typeof CONNECTOR_SCOPES)[number];

export const connectorScopeSchema = z.enum(CONNECTOR_SCOPES);

export type ConnectorScopeGroup = 'public' | 'personal' | 'registration' | 'organizer';

export interface ConnectorScopeDefinition {
  scope: ConnectorScope;
  group: ConnectorScopeGroup;
  /** Grants changes, not only reads. */
  write: boolean;
  /** Can lead to money being owed or refunded (always behind an extra approval in OFeed). */
  financial: boolean;
  /** Offered by the connector today; others are reserved for later tool groups. */
  available: boolean;
}

export const CONNECTOR_SCOPE_DEFINITIONS: Readonly<
  Record<ConnectorScope, ConnectorScopeDefinition>
> = {
  'profile:read': {
    scope: 'profile:read',
    group: 'personal',
    write: false,
    financial: false,
    available: true,
  },
  'events:read': {
    scope: 'events:read',
    group: 'public',
    write: false,
    financial: false,
    available: true,
  },
  'results:read': {
    scope: 'results:read',
    group: 'public',
    write: false,
    financial: false,
    available: true,
  },
  'analytics:read': {
    scope: 'analytics:read',
    group: 'public',
    write: false,
    financial: false,
    available: true,
  },
  'personal:read': {
    scope: 'personal:read',
    group: 'personal',
    write: false,
    financial: false,
    available: true,
  },
  'personal:write': {
    scope: 'personal:write',
    group: 'personal',
    write: true,
    financial: false,
    available: true,
  },
  'entries:read': {
    scope: 'entries:read',
    group: 'registration',
    write: false,
    financial: false,
    available: true,
  },
  'entries:write': {
    scope: 'entries:write',
    group: 'registration',
    write: true,
    financial: true,
    available: true,
  },
  'entries:cancel': {
    scope: 'entries:cancel',
    group: 'registration',
    write: true,
    financial: true,
    available: true,
  },
  'payments:read': {
    scope: 'payments:read',
    group: 'registration',
    write: false,
    financial: false,
    available: true,
  },
  'organizer:read': {
    scope: 'organizer:read',
    group: 'organizer',
    write: false,
    financial: false,
    available: true,
  },
  'events:write': {
    scope: 'events:write',
    group: 'organizer',
    write: true,
    financial: false,
    available: true,
  },
  'classes:write': {
    scope: 'classes:write',
    group: 'organizer',
    write: true,
    financial: true,
    available: false,
  },
  'courses:write': {
    scope: 'courses:write',
    group: 'organizer',
    write: true,
    financial: false,
    available: false,
  },
  'organizer:entries:read': {
    scope: 'organizer:entries:read',
    group: 'organizer',
    write: false,
    financial: false,
    available: false,
  },
  'organizer:startlists:write': {
    scope: 'organizer:startlists:write',
    group: 'organizer',
    write: true,
    financial: false,
    available: false,
  },
  'organizer:operations:read': {
    scope: 'organizer:operations:read',
    group: 'organizer',
    write: false,
    financial: false,
    available: false,
  },
};

/** Scopes a client may request today. Unknown or reserved scopes are refused at /oauth/authorize. */
export const AVAILABLE_CONNECTOR_SCOPES: readonly ConnectorScope[] = CONNECTOR_SCOPES.filter(
  scope => CONNECTOR_SCOPE_DEFINITIONS[scope].available
);

/** Default when a client omits `scope`: read-only public and personal data. */
export const DEFAULT_CONNECTOR_SCOPES: readonly ConnectorScope[] = [
  'profile:read',
  'events:read',
  'results:read',
];

export function isConnectorScope(value: string): value is ConnectorScope {
  return (CONNECTOR_SCOPES as readonly string[]).includes(value);
}

/** Parses a space-delimited OAuth scope string; returns null when any token is unknown. */
export function parseConnectorScopes(raw: string | null | undefined): ConnectorScope[] | null {
  if (raw === null || raw === undefined || raw.trim() === '') return [...DEFAULT_CONNECTOR_SCOPES];
  const tokens = raw.trim().split(/\s+/);
  const scopes = new Set<ConnectorScope>();
  for (const token of tokens) {
    if (!isConnectorScope(token)) return null;
    scopes.add(token);
  }
  return CONNECTOR_SCOPES.filter(scope => scopes.has(scope));
}

export const formatConnectorScopes = (scopes: readonly ConnectorScope[]) => scopes.join(' ');

export const MCP_PROPOSAL_KINDS = [
  'ENTRY_ORDER_SUBMIT',
  'ENTRY_ORDER_CANCEL',
  'EVENT_UPDATE',
] as const;
export type McpProposalKind = (typeof MCP_PROPOSAL_KINDS)[number];

export const MCP_PROPOSAL_STATUSES = [
  'PENDING',
  'APPROVED',
  'EXECUTED',
  'REJECTED',
  'EXPIRED',
  'INVALIDATED',
  'FAILED',
] as const;
export type McpProposalStatus = (typeof MCP_PROPOSAL_STATUSES)[number];

/*
 * Field rules without defaults. Partial updates are built from these: a
 * `.default()` survives `.partial()` and would reset every omitted value.
 */
const limitFields = {
  globalPerMinute: z.number().int().min(1).max(1_000_000),
  userPerMinute: z.number().int().min(1).max(100_000),
  grantPerMinute: z.number().int().min(1).max(100_000),
  clientPerMinute: z.number().int().min(1).max(1_000_000),
  ipPerMinute: z.number().int().min(1).max(100_000),
  analyticsPerUserPerMinute: z.number().int().min(1).max(10_000),
  writesPerUserPerMinute: z.number().int().min(1).max(10_000),
  concurrencyPerUser: z.number().int().min(1).max(100),
  dailyUnits: z.number().int().min(1).max(10_000_000),
  monthlyUnits: z.number().int().min(1).max(100_000_000),
  fallbackUserPerMinute: z.number().int().min(1).max(10_000),
};

/** Runtime MCP limits (per minute unless named otherwise). Quotas are weighted units per UTC day/month. */
export const mcpLimitsSchema = z.object({
  globalPerMinute: limitFields.globalPerMinute.default(600),
  userPerMinute: limitFields.userPerMinute.default(60),
  grantPerMinute: limitFields.grantPerMinute.default(40),
  clientPerMinute: limitFields.clientPerMinute.default(300),
  ipPerMinute: limitFields.ipPerMinute.default(120),
  analyticsPerUserPerMinute: limitFields.analyticsPerUserPerMinute.default(10),
  writesPerUserPerMinute: limitFields.writesPerUserPerMinute.default(15),
  concurrencyPerUser: limitFields.concurrencyPerUser.default(5),
  dailyUnits: limitFields.dailyUnits.default(2000),
  monthlyUnits: limitFields.monthlyUnits.default(30000),
  /** Per-replica user limit while Redis is unavailable (reads only). */
  fallbackUserPerMinute: limitFields.fallbackUserPerMinute.default(20),
});
export type McpLimits = z.infer<typeof mcpLimitsSchema>;
export const mcpLimitsUpdateSchema = z.object(limitFields).partial();

const retentionFields = {
  /**
   * At least 2 days: the daily rollup rebuilds yesterday from raw records, so
   * they must outlive the day they belong to.
   */
  usageRecordDays: z.number().int().min(2).max(365),
  /**
   * At least 62 days: monthly totals of the current and previous month are
   * rebuilt from daily rows, so both months must still be complete.
   */
  dailyAggregateDays: z.number().int().min(62).max(3650),
  monthlyAggregateMonths: z.number().int().min(1).max(120),
  auditDays: z.number().int().min(30).max(3650),
};

/** Retention of MCP data (GDPR data minimisation). */
export const mcpRetentionSchema = z.object({
  usageRecordDays: retentionFields.usageRecordDays.default(30),
  dailyAggregateDays: retentionFields.dailyAggregateDays.default(365),
  monthlyAggregateMonths: retentionFields.monthlyAggregateMonths.default(24),
  auditDays: retentionFields.auditDays.default(365),
});
export type McpRetention = z.infer<typeof mcpRetentionSchema>;
export const mcpRetentionUpdateSchema = z.object(retentionFields).partial();

export const userLimitOverridesSchema = z
  .object({
    userPerMinute: z.number().int().min(1).max(100_000),
    dailyUnits: z.number().int().min(1).max(10_000_000),
    monthlyUnits: z.number().int().min(1).max(100_000_000),
    concurrencyPerUser: z.number().int().min(1).max(100),
  })
  .partial();
export type UserLimitOverrides = z.infer<typeof userLimitOverridesSchema>;

export const clientLimitOverridesSchema = z
  .object({ clientPerMinute: z.number().int().min(1).max(1_000_000) })
  .partial();
export type ClientLimitOverrides = z.infer<typeof clientLimitOverridesSchema>;

export const mcpAdminSettingsUpdateSchema = z
  .object({
    enabled: z.boolean(),
    readOnly: z.boolean(),
    writesEnabled: z.boolean(),
    registrationEnabled: z.boolean(),
    organizerWritesEnabled: z.boolean(),
    analyticsEnabled: z.boolean(),
    limits: mcpLimitsUpdateSchema,
    retention: mcpRetentionUpdateSchema,
  })
  .partial()
  .strict();
export type McpAdminSettingsUpdate = z.infer<typeof mcpAdminSettingsUpdateSchema>;

export const mcpAdminUserUpdateSchema = z
  .object({
    suspended: z.boolean(),
    reason: z.string().trim().max(191).nullable(),
    overrides: userLimitOverridesSchema.nullable(),
  })
  .partial()
  .strict();
export type McpAdminUserUpdate = z.infer<typeof mcpAdminUserUpdateSchema>;

export const mcpAdminClientUpdateSchema = z
  .object({
    disabled: z.boolean(),
    reason: z.string().trim().max(191).nullable(),
    overrides: clientLimitOverridesSchema.nullable(),
  })
  .partial()
  .strict();
export type McpAdminClientUpdate = z.infer<typeof mcpAdminClientUpdateSchema>;

export const mcpAdminToolUpdateSchema = z
  .object({
    enabled: z.boolean(),
    weight: z.number().int().min(1).max(1000).nullable(),
    perMinuteLimit: z.number().int().min(1).max(100_000).nullable(),
  })
  .partial()
  .strict();
export type McpAdminToolUpdate = z.infer<typeof mcpAdminToolUpdateSchema>;
