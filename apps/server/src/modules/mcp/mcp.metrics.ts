import { Counter, Gauge, Histogram, register } from 'prom-client';

/**
 * Low-cardinality MCP metrics. Labels are bounded: tool names come from the
 * static registry, outcome/category/error from fixed enums. Never label by
 * user, event, grant, client, request id or any user-supplied value.
 */
function counter<L extends string>(name: string, help: string, labelNames: readonly L[]) {
  return (
    (register.getSingleMetric(name) as Counter<L> | undefined) ??
    new Counter<L>({ name, help, labelNames: [...labelNames] })
  );
}

export const mcpRequests = counter(
  'mcp_requests_total',
  'MCP HTTP requests by protocol method and outcome',
  ['method', 'outcome'] as const,
);

export const mcpToolCalls = counter('mcp_tool_calls_total', 'MCP tool invocations', [
  'tool',
  'category',
  'outcome',
] as const);

export const mcpUsageUnits = counter('mcp_usage_units_total', 'Weighted MCP usage units charged', [
  'tool',
] as const);

export const mcpRateLimitRejections = counter(
  'mcp_rate_limit_rejections_total',
  'MCP requests rejected by a rate limit',
  ['rule'] as const,
);

export const mcpQuotaRejections = counter(
  'mcp_quota_rejections_total',
  'MCP calls rejected by a usage quota',
  ['rule'] as const,
);

export const mcpAuthorizationDenied = counter(
  'mcp_authorization_denied_total',
  'MCP requests or calls denied by authentication or authorization',
  ['reason'] as const,
);

export const mcpRedisFailures =
  (register.getSingleMetric('mcp_redis_enforcement_failures_total') as Counter | undefined) ??
  new Counter({
    name: 'mcp_redis_enforcement_failures_total',
    help: 'Redis errors while enforcing MCP limits (fallback or fail-closed applied)',
  });

export const mcpRequestDuration =
  (register.getSingleMetric('mcp_request_duration_seconds') as Histogram<'kind'> | undefined) ??
  new Histogram({
    name: 'mcp_request_duration_seconds',
    help: 'MCP request and tool execution duration',
    labelNames: ['kind'],
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 20, 60],
  });

export const mcpResponseSize =
  (register.getSingleMetric('mcp_response_size_bytes') as Histogram<'kind'> | undefined) ??
  new Histogram({
    name: 'mcp_response_size_bytes',
    help: 'MCP response payload size',
    labelNames: ['kind'],
    buckets: [256, 1024, 4096, 16384, 65536, 262144, 1048576],
  });

export const mcpActiveExecutions =
  (register.getSingleMetric('mcp_active_executions') as Gauge | undefined) ??
  new Gauge({
    name: 'mcp_active_executions',
    help: 'MCP tool executions in progress on this replica',
  });

export const mcpGrantsActive =
  (register.getSingleMetric('mcp_oauth_grants_active') as Gauge | undefined) ??
  new Gauge({
    name: 'mcp_oauth_grants_active',
    help: 'Active connector grants (refreshed periodically)',
  });
