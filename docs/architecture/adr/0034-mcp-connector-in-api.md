# 0034: MCP connector inside the API, stateless Streamable HTTP

- Status: proposed
- Date: 2026-12-19
- Deciders: pending
- Issue / spec: [MCP integration](../../specs/mcp-integration.md) (issue pending)

## Context

Users want to connect an AI assistant to their OFeed account and ask about
events, results and their entries, and let organizers inspect their events. The
Model Context Protocol (MCP) is the common way assistants call tools. The API
runs several replicas behind Traefik and the web nginx without session
affinity. Authorization, publication rules and checkout already live in the API.

## Considered options

1. A separate MCP service that calls the public REST/GraphQL API.
2. An MCP module inside the API using the official TypeScript SDK.
3. A generic "call any REST/GraphQL operation" tool.

## Decision

- Option 2: `apps/server/src/modules/mcp` with `@modelcontextprotocol/sdk`
  1.32.3, `WebStandardStreamableHTTPServerTransport` in stateless mode
  (`sessionIdGenerator: undefined`, JSON responses). Every POST builds a new
  `McpServer` and transport; GET, DELETE, PUT and PATCH answer 405. No session
  affinity or shared session store is needed.
- Tools come from a typed registry (`tools/index.ts`); each declares risk
  (R0–R4), category, scopes, feature flag, weight, Zod input and output. A
  client sees only tools its grant, the feature flags and the administrator
  allow, and every call is authorized again in one pipeline (`mcp-pipeline.ts`):
  enablement, read-only, scope, limits and quota, concurrency lease, timeout,
  output schema, response-size cap, usage record.
- Transport guards: `Origin` allowlist (`MCP_ALLOWED_ORIGINS`) against DNS
  rebinding, 1 MiB body, `cache-control: no-store`, `x-request-id`.
- Option 3 is rejected (R5): it would bypass per-tool authorization, redaction
  and the approval flow. Option 1 is rejected because it would duplicate
  publication rules and could not run R4 approvals in the API transaction.
- The endpoint is `https://ofeed.live/mcp`, the web origin, proxied by nginx, so
  the resource URL, OAuth issuer and consent page share one origin.

## Consequences

- MCP availability follows the API deployment; `MCP_ENABLED=false` or the
  database kill switch turns it off without affecting REST, GraphQL or checkout.
- Server-initiated notifications and resumable streams are not available in
  stateless mode.
- The SDK validates tool input before the pipeline runs, so malformed calls are
  neither charged nor recorded as usage.
