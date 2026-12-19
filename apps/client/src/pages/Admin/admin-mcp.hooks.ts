import {
  mcpLimitsSchema,
  mcpRetentionSchema,
  type McpAdminClientUpdate,
  type McpAdminSettingsUpdate,
  type McpAdminToolUpdate,
  type McpAdminUserUpdate,
} from '@repo/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';

import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';

/* Admin-only response shapes of /rest/v1/admin/mcp/*; validated at the boundary. */

const count = z.number().int().nonnegative();

export const mcpOverviewSchema = z.object({
  settings: z.object({
    enabled: z.boolean(),
    readOnly: z.boolean(),
    writesEnabled: z.boolean(),
    registrationEnabled: z.boolean(),
    organizerWritesEnabled: z.boolean(),
    analyticsEnabled: z.boolean(),
    limits: mcpLimitsSchema,
    retention: mcpRetentionSchema,
  }),
  features: z.record(z.string(), z.boolean()),
  activeGrants: count,
  activeClients: count,
  last24h: z.record(z.string(), count),
  outcomes: z.record(z.string(), count),
  series: z.array(
    z.object({ day: z.string(), calls: count, units: count, estTokens: count })
  ),
  tools: z.array(
    z.object({
      toolName: z.string(),
      calls: count,
      units: count,
      avgDurationMs: count,
      maxDurationMs: count,
    })
  ),
  topUsers: z.array(
    z.object({
      userId: z.number(),
      name: z.string().nullable(),
      calls: count,
      units: count,
    })
  ),
  topClients: z.array(
    z.object({
      clientRowId: z.string(),
      name: z.string().nullable(),
      calls: count,
      units: count,
    })
  ),
  estimateNotice: z.string(),
});
export type McpOverview = z.infer<typeof mcpOverviewSchema>;

export const mcpUsersSchema = z.object({
  total: count,
  items: z.array(
    z.object({
      userId: z.number(),
      email: z.string(),
      name: z.string(),
      suspended: z.boolean(),
      suspendReason: z.string().nullable(),
      overrides: z.record(z.string(), z.unknown()).nullable(),
      monthCalls: count,
      monthUnits: count,
      grants: z.array(
        z.object({
          id: z.string(),
          clientName: z.string(),
          scopes: z.array(z.string()),
          createdAt: z.string(),
          lastUsedAt: z.string().nullable(),
        })
      ),
    })
  ),
});
export type McpAdminUser = z.infer<typeof mcpUsersSchema>['items'][number];

export const mcpClientsSchema = z.array(
  z.object({
    id: z.string(),
    clientId: z.string(),
    registrationType: z.string(),
    name: z.string(),
    clientUri: z.string().nullable(),
    redirectUris: z.unknown(),
    disabled: z.boolean(),
    disabledReason: z.string().nullable(),
    overrides: z.unknown().nullable(),
    createdAt: z.string(),
    lastUsedAt: z.string().nullable(),
    activeGrants: count,
    calls30d: count,
    units30d: count,
    errorRate30d: z.number(),
  })
);
export type McpAdminClient = z.infer<typeof mcpClientsSchema>[number];

export const mcpToolsSchema = z.array(
  z.object({
    name: z.string(),
    title: z.string(),
    risk: z.string(),
    category: z.string(),
    scopes: z.array(z.string()),
    feature: z.string().nullable(),
    defaultWeight: count,
    enabled: z.boolean(),
    weight: z.number().nullable(),
    perMinuteLimit: z.number().nullable(),
    calls30d: count,
    units30d: count,
    errorRate30d: z.number(),
    avgDurationMs: count,
  })
);
export type McpAdminTool = z.infer<typeof mcpToolsSchema>[number];

const KEY = ['admin', 'mcp'] as const;

export function useMcpOverviewQuery(days: number) {
  const api = useApi();
  return useQuery({
    queryKey: [...KEY, 'overview', days],
    queryFn: async () =>
      mcpOverviewSchema.parse(await api.get(ENDPOINTS.adminMcpOverview(days))),
  });
}

export function useMcpUsersQuery(query: string) {
  const api = useApi();
  return useQuery({
    queryKey: [...KEY, 'users', query],
    queryFn: async () =>
      mcpUsersSchema.parse(
        await api.get(
          ENDPOINTS.adminMcpUsers({
            query: query || undefined,
            limit: 50,
            offset: 0,
          })
        )
      ),
  });
}

export function useMcpClientsQuery() {
  const api = useApi();
  return useQuery({
    queryKey: [...KEY, 'clients'],
    queryFn: async () =>
      mcpClientsSchema.parse(await api.get(ENDPOINTS.adminMcpClients())),
  });
}

export function useMcpToolsQuery() {
  const api = useApi();
  return useQuery({
    queryKey: [...KEY, 'tools'],
    queryFn: async () =>
      mcpToolsSchema.parse(await api.get(ENDPOINTS.adminMcpTools())),
  });
}

/** Every admin change invalidates all MCP admin queries (they share aggregates). */
function useMcpMutation<TInput>(send: (input: TInput) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: send,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

export function useMcpUserUpdate() {
  const api = useApi();
  return useMcpMutation((input: { userId: number; body: McpAdminUserUpdate }) =>
    api.patch(ENDPOINTS.adminMcpUser(input.userId), input.body)
  );
}

export function useMcpUserRevokeGrants() {
  const api = useApi();
  return useMcpMutation((userId: number) =>
    api.post(ENDPOINTS.adminMcpUserRevokeGrants(userId), {})
  );
}

export function useMcpGrantRevoke() {
  const api = useApi();
  return useMcpMutation((grantId: string) =>
    api.post(ENDPOINTS.adminMcpGrantRevoke(grantId), {})
  );
}

export function useMcpClientUpdate() {
  const api = useApi();
  return useMcpMutation((input: { id: string; body: McpAdminClientUpdate }) =>
    api.patch(ENDPOINTS.adminMcpClient(input.id), input.body)
  );
}

export function useMcpToolUpdate() {
  const api = useApi();
  return useMcpMutation((input: { name: string; body: McpAdminToolUpdate }) =>
    api.patch(ENDPOINTS.adminMcpTool(input.name), input.body)
  );
}

export function useMcpSettingsUpdate() {
  const api = useApi();
  return useMcpMutation((body: McpAdminSettingsUpdate) =>
    api.patch(ENDPOINTS.adminMcpSettings(), body)
  );
}
