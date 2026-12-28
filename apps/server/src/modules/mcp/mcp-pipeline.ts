import { randomUUID } from 'node:crypto';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ZodError } from 'zod';
import env from '../../config/env.js';
import { ConflictError, NotFoundError, ValidationError } from '../../exceptions/index.js';
import { logger } from '../../lib/logging.js';
import { isAuthzError } from '../../utils/authz.js';
import { EventNotVisibleError } from '../visibility/event-visibility.policy.js';
import {
  EnforcementUnavailableError,
  LimitExceededError,
  acquireConcurrencyLease,
  adjustQuota,
  enforceToolLimits,
} from './mcp-limits.service.js';
import {
  mcpActiveExecutions,
  mcpAuthorizationDenied,
  mcpQuotaRejections,
  mcpRateLimitRejections,
  mcpRequestDuration,
  mcpResponseSize,
  mcpToolCalls,
  mcpUsageUnits,
} from './mcp.metrics.js';
import type {
  McpRuntimeSettings,
  McpToolPolicyValue,
  UserPolicyValue,
} from './mcp-policy.service.js';
import { McpToolError, isFailClosed, type AnyMcpTool, type McpToolContext } from './mcp-tool.js';
import { recordUsage, type UsageOutcome } from './mcp-usage.service.js';

export interface PipelineEnvironment {
  settings: McpRuntimeSettings;
  toolPolicy: McpToolPolicyValue | undefined;
  userPolicy: UserPolicyValue;
}

const MAX_COMPLEXITY_MULTIPLIER = 3;

export function unitsFor(tool: AnyMcpTool, policy: McpToolPolicyValue | undefined, input: unknown) {
  const weight = Math.max(1, policy?.weight ?? tool.weight);
  let extra = 0;
  if (tool.complexity) {
    try {
      extra = Math.max(0, Math.floor(tool.complexity(input)));
    } catch {
      extra = 0;
    }
  }
  return Math.min(weight + extra, weight * MAX_COMPLEXITY_MULTIPLIER);
}

function errorResult(
  code: string,
  message: string,
  extra: Record<string, unknown> = {},
): CallToolResult {
  const payload = { error: { code, message, ...extra } };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload) }],
  };
}

interface Classified {
  outcome: UsageOutcome;
  code: string;
  message: string;
  details?: Record<string, unknown>;
  /** Charge the minimum (1 unit) instead of the full weight. */
  minimalCharge: boolean;
}

/** Maps domain errors to safe tool errors without leaking internals or existence. */
export function classifyError(error: unknown): Classified {
  if (error instanceof McpToolError) {
    const outcome: UsageOutcome =
      error.code === 'NOT_FOUND'
        ? 'not_found'
        : error.code === 'FORBIDDEN' || error.code === 'NOT_PUBLISHED'
          ? 'denied'
          : error.code === 'INVALID_INPUT'
            ? 'invalid_input'
            : error.code === 'TIMEOUT'
              ? 'timeout'
              : 'tool_error';
    return {
      outcome,
      code: error.code,
      message: error.message,
      details: error.details,
      minimalCharge: outcome !== 'tool_error' && outcome !== 'timeout',
    };
  }
  if (error instanceof EventNotVisibleError || error instanceof NotFoundError) {
    return {
      outcome: 'not_found',
      code: 'NOT_FOUND',
      message: 'Resource not found or not accessible',
      minimalCharge: true,
    };
  }
  if (isAuthzError(error)) {
    // 403 and 404 look the same to a connector so inaccessible objects are not enumerable.
    return {
      outcome: 'denied',
      code: 'NOT_FOUND',
      message: 'Resource not found or not accessible',
      minimalCharge: true,
    };
  }
  if (error instanceof ConflictError) {
    return {
      outcome: 'tool_error',
      code: 'CONFLICT',
      message: error.message,
      details: error.errorCode ? { reason: error.errorCode } : undefined,
      minimalCharge: false,
    };
  }
  if (error instanceof ValidationError || error instanceof ZodError) {
    return {
      outcome: 'invalid_input',
      code: 'INVALID_INPUT',
      message: error instanceof ValidationError ? error.message : 'Invalid input',
      minimalCharge: true,
    };
  }
  return {
    outcome: 'server_error',
    code: 'INTERNAL',
    message: 'The operation failed. Try again later.',
    minimalCharge: false,
  };
}

/** Returns units reserved by `enforceToolLimits` when a later step refused the call. */
async function refundReservation(userId: number, reserved: number): Promise<void> {
  if (reserved > 0) await adjustQuota(userId, -reserved);
}

function abortPromise(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    const fail = () =>
      reject(
        signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError'
          ? new McpToolError('TIMEOUT', 'The operation took too long. Narrow the request.')
          : new McpToolError('UNAVAILABLE', 'The request was cancelled.'),
      );
    if (signal.aborted) fail();
    else signal.addEventListener('abort', fail, { once: true });
  });
}

/**
 * Runs one tool call through the security and accounting pipeline:
 * enablement → feature → scope → limits/quota → concurrency → timeout →
 * handler → output validation and size bound → accounting.
 */
export async function executeTool(
  tool: AnyMcpTool,
  ctx: Omit<McpToolContext, 'signal'>,
  env_: PipelineEnvironment,
  input: unknown,
  requestSignal: AbortSignal,
  requestBytes: number,
): Promise<CallToolResult> {
  const started = Date.now();
  let units = 0;
  let outcome: UsageOutcome = 'success';
  let errorCategory: string | null = null;
  let responseBytes = 0;
  let release: (() => Promise<void>) | null = null;
  const correlationId = ctx.correlationId;
  const usageBase = {
    userId: ctx.principal.userId,
    clientRowId: ctx.principal.clientRowId,
    grantId: ctx.principal.grantId,
    kind: 'TOOL' as const,
    method: 'tools/call',
    toolName: tool.name,
    correlationId,
    requestBytes,
  };

  const finish = (result: CallToolResult): CallToolResult => {
    const durationMs = Date.now() - started;
    responseBytes = Buffer.byteLength(JSON.stringify(result));
    mcpToolCalls.inc({ tool: tool.name, category: tool.category, outcome });
    if (units > 0) mcpUsageUnits.inc({ tool: tool.name }, units);
    mcpRequestDuration.observe({ kind: 'tool' }, durationMs / 1000);
    mcpResponseSize.observe({ kind: 'tool' }, responseBytes);
    recordUsage({ ...usageBase, outcome, errorCategory, durationMs, responseBytes, units });
    return result;
  };

  try {
    // Enablement and feature flags (also enforced at listing time).
    if (env_.toolPolicy && !env_.toolPolicy.enabled) {
      outcome = 'denied';
      errorCategory = 'tool_disabled';
      return finish(errorResult('UNAVAILABLE', 'This tool is currently disabled.'));
    }
    if (tool.feature && !ctx.features[tool.feature]) {
      outcome = 'denied';
      errorCategory = 'feature_disabled';
      return finish(errorResult('UNAVAILABLE', 'This capability is currently not available.'));
    }
    if (tool.category === 'write' && (env_.settings.readOnly || !env_.settings.writesEnabled)) {
      outcome = 'denied';
      errorCategory = 'read_only';
      return finish(errorResult('UNAVAILABLE', 'OFeed is in read-only mode for AI assistants.'));
    }
    const missing = tool.scopes.filter((scope) => !ctx.principal.scopes.has(scope));
    if (missing.length > 0) {
      outcome = 'denied';
      errorCategory = 'insufficient_scope';
      mcpAuthorizationDenied.inc({ reason: 'insufficient_scope' });
      return finish(
        errorResult('FORBIDDEN', 'The connection was not granted the permission this tool needs.', {
          requiredScopes: missing,
          reconnectHint: 'Reconnect OFeed in your assistant and approve the additional permission.',
        }),
      );
    }

    const reserved = unitsFor(tool, env_.toolPolicy, input);
    const failClosed = isFailClosed(tool);
    await enforceToolLimits({
      limits: env_.settings.limits,
      userId: ctx.principal.userId,
      toolName: tool.name,
      category: tool.category,
      failClosed,
      units: reserved,
      toolPerMinute: env_.toolPolicy?.perMinuteLimit ?? null,
      userOverrides: env_.userPolicy.overrides,
    });
    units = reserved;

    const timeoutMs = env.MCP_TOOL_TIMEOUT_MS;
    release = await acquireConcurrencyLease(
      ctx.principal.userId,
      randomUUID(),
      env_.userPolicy.overrides.concurrencyPerUser ?? env_.settings.limits.concurrencyPerUser,
      timeoutMs + 5000,
      failClosed,
    );
    mcpActiveExecutions.inc();

    const signal = AbortSignal.any([requestSignal, AbortSignal.timeout(timeoutMs)]);
    const output = await Promise.race([
      tool.handler({ ...ctx, signal }, input),
      abortPromise(signal),
    ]);
    const checked = tool.output.safeParse(output);
    if (!checked.success) {
      // A server defect, not a client mistake; never echo the offending data.
      throw new Error(`Output of ${tool.name} violated its schema`);
    }
    const parsed = checked.data;
    const text = JSON.stringify(parsed);
    if (Buffer.byteLength(text) > env.MCP_MAX_RESPONSE_BYTES) {
      throw new McpToolError(
        'RESULT_TOO_LARGE',
        'The result is too large. Use a smaller limit, a narrower filter or pagination.',
      );
    }
    return finish({ content: [{ type: 'text', text }], structuredContent: parsed });
  } catch (error) {
    if (error instanceof LimitExceededError) {
      // A refusal after the quota reservation (concurrency) must give the
      // reserved units back; a refusal by the reservation itself charged none.
      await refundReservation(ctx.principal.userId, units);
      units = 0;
      const quota = error.kind === 'quota';
      outcome = quota ? 'quota_exceeded' : 'rate_limited';
      errorCategory = error.ruleId;
      if (quota) mcpQuotaRejections.inc({ rule: error.ruleId });
      else mcpRateLimitRejections.inc({ rule: error.ruleId });
      return finish(
        errorResult(
          quota ? 'QUOTA_EXCEEDED' : 'RATE_LIMITED',
          quota
            ? 'The usage quota for AI assistants is exhausted for this period.'
            : 'Too many requests. Wait before retrying.',
          { retryAfterSeconds: Math.max(1, Math.ceil(error.retryAfterMs / 1000)) },
        ),
      );
    }
    if (error instanceof EnforcementUnavailableError) {
      await refundReservation(ctx.principal.userId, units);
      units = 0;
      outcome = 'unavailable';
      errorCategory = 'enforcement_unavailable';
      return finish(
        errorResult(
          'UNAVAILABLE',
          'This operation is temporarily unavailable. Try again shortly.',
          {
            retryAfterSeconds: 30,
          },
        ),
      );
    }
    const classified = classifyError(error);
    outcome = classified.outcome;
    errorCategory = classified.code.toLowerCase();
    if (classified.outcome === 'denied' || classified.outcome === 'not_found') {
      mcpAuthorizationDenied.inc({ reason: classified.outcome });
    }
    if (classified.outcome === 'server_error') {
      logger.error('MCP tool failed', {
        context: { tool: tool.name, correlationId },
        error: {
          name: error instanceof Error ? error.name : 'unknown',
          message: error instanceof Error ? error.message : 'unknown',
        },
      });
    }
    if (classified.minimalCharge && units > 1) {
      await adjustQuota(ctx.principal.userId, 1 - units);
      units = 1;
    }
    return finish(errorResult(classified.code, classified.message, classified.details ?? {}));
  } finally {
    if (release) {
      mcpActiveExecutions.dec();
      await release();
    }
  }
}
