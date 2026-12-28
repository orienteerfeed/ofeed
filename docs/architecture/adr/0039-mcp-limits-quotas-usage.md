# 0039: Distributed MCP rate limits, quotas and usage accounting

- Status: proposed
- Date: 2026-12-19
- Deciders: pending
- Issue / spec: [MCP integration](../../specs/mcp-integration.md) (issue pending)

## Context

The global API limiter is in memory per replica and keyed by a spoofable IP.
AI clients can issue many calls quickly, and limits must hold across replicas,
reconnects, refreshed tokens and new grants of the same user.

## Decision

- Redis is required for MCP: `MCP_ENABLED=true` without `REDIS_URL` disables MCP
  at startup. One Lua script checks and increments all applicable sliding-window
  buckets atomically (global, user, grant, client, IP, tool, analytics, writes);
  concurrency uses leases with expiry; quotas are weighted units per user per
  UTC day and month, seeded from the database on cold keys.
- When Redis fails at runtime, reads fall back to a strict per-replica limit;
  writes, registration and OAuth token issuance fail closed with 503.
- Charging: rejected by a limit or quota: 0 units; authorization or validation
  failure: 1 unit; executed: the tool weight plus a complexity surcharge capped
  at three times the weight.
- The client IP comes from `X-Forwarded-For` at position `length − TRUSTED_PROXY_HOPS`
  (production: Cloudflare → Traefik → nginx, hops = 2).
- Usage records hold metadata only (tool, outcome, durations, sizes, estimated
  tokens = bytes / 4, units); never prompts, arguments or results. A batched
  writer stores them; a leader-locked worker rolls them up daily and monthly and
  applies retention.
- Runtime settings, tool policies, user policies and client overrides live in
  the database, are cached per replica and invalidated over Redis pub/sub;
  environment feature flags remain the upper bound.

## Consequences

- Production needs a standalone Redis reachable by all API replicas
  (`REDIS_URL` from Vault). Redis Cluster is not supported by the script keys.
- Token figures are estimates; the assistant's real token usage is not visible.
