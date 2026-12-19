import type { ConnectorScope } from '@repo/shared';
import type { z } from 'zod';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { AuthzAuthContext } from '../../utils/authz.js';
import type { ConnectorPrincipal } from '../connector-oauth/connector-grant.service.js';
import type { ToolCategory } from './mcp-limits.service.js';
import type { effectiveFeatures } from './mcp-policy.service.js';

/**
 * Risk classes (brief §17). R5 operations are never registered.
 * R0 public read, R1 private read, R2 low-risk write, R3 reversible
 * configuration (preview/apply), R4 consequential (trusted OFeed approval).
 */
export type RiskLevel = 'R0' | 'R1' | 'R2' | 'R3' | 'R4';

export type ToolFeature = 'analytics' | 'personalWrites' | 'registration' | 'organizerWrites';

export type McpFeatures = ReturnType<typeof effectiveFeatures>;

export interface McpToolContext {
  db: AppPrismaClient;
  principal: ConnectorPrincipal;
  /** Delegated auth context for domain services; never elevates to platform admin. */
  auth: AuthzAuthContext & { type: 'jwt'; userId: number };
  signal: AbortSignal;
  correlationId: string;
  features: McpFeatures;
  now: Date;
  hasScope: (scope: ConnectorScope) => boolean;
}

export type McpToolErrorCode =
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'INVALID_INPUT'
  | 'CONFLICT'
  | 'NOT_PUBLISHED'
  | 'UNAVAILABLE'
  | 'RESULT_TOO_LARGE'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT';

/** A safe, user-facing tool failure. Messages never include internal details. */
export class McpToolError extends Error {
  constructor(
    readonly code: McpToolErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'McpToolError';
  }
}

export const notFound = (what = 'Resource') =>
  new McpToolError('NOT_FOUND', `${what} not found or not accessible`);

export interface McpToolDefinition<I extends z.ZodObject, O extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  risk: RiskLevel;
  category: ToolCategory;
  /** All listed scopes are required. */
  scopes: readonly ConnectorScope[];
  feature?: ToolFeature;
  /** Default usage units; administrators may override per tool. */
  weight: number;
  /** Additional bounded units for expensive inputs. */
  complexity?: (input: z.infer<I>) => number;
  input: I;
  output: O;
  handler: (ctx: McpToolContext, input: z.infer<I>) => Promise<z.infer<O>>;
}

/** Heterogeneous registry entry; each definition is fully typed where it is declared. */
export type AnyMcpTool = McpToolDefinition<any, any>;

export function defineTool<I extends z.ZodObject, O extends z.ZodObject>(
  definition: McpToolDefinition<I, O>,
): McpToolDefinition<I, O> {
  return definition;
}

export function annotationsFor(tool: AnyMcpTool) {
  const readOnly = tool.category !== 'write';
  return {
    title: tool.title,
    readOnlyHint: readOnly,
    // Informational only; enforcement never depends on hints.
    destructiveHint: !readOnly && (tool.risk === 'R3' || tool.risk === 'R4'),
    idempotentHint: readOnly,
    openWorldHint: false,
  };
}

/** Financially binding or security-sensitive tools must not run without distributed enforcement. */
export const isFailClosed = (tool: AnyMcpTool) =>
  tool.category === 'write' || tool.risk === 'R3' || tool.risk === 'R4';
