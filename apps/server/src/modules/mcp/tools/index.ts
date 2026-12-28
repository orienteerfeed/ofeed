import type { AnyMcpTool } from '../mcp-tool.js';
import { analyticsTools } from './analytics.tools.js';
import { discoveryTools } from './discovery.tools.js';
import { organizerTools } from './organizer.tools.js';
import { personalTools } from './personal.tools.js';
import { registrationTools } from './registration.tools.js';
import { resultsTools } from './results.tools.js';

/**
 * The complete MCP tool catalog. R5 operations (delete event, roles, ownership,
 * administration, secrets, marking payments, result manipulation, generic
 * query or fetch tools) are deliberately not part of it.
 */
export const MCP_TOOLS: readonly AnyMcpTool[] = [
  ...discoveryTools,
  ...resultsTools,
  ...analyticsTools,
  ...personalTools,
  ...registrationTools,
  ...organizerTools,
];

const byName = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));
if (byName.size !== MCP_TOOLS.length) throw new Error('Duplicate MCP tool name');

export const findMcpTool = (name: string) => byName.get(name);
