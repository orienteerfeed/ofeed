# MCP connector operations

The MCP connector lets users connect AI assistants to OFeed. Design:
[spec](../specs/mcp-integration.md), ADRs
[0034](../architecture/adr/0034-mcp-connector-in-api.md)–[0037](../architecture/adr/0037-mcp-limits-quotas-usage.md),
[tool catalog](../api/mcp-tools.md).

## Endpoints

All on the web origin (production `https://ofeed.live`), proxied by the web
nginx (`apps/client/nginx.conf.template`) and, in development, by the Vite dev
server (`apps/client/vite.config.ts`) to the API on port 3001.

| Path | Purpose |
| ---- | ------- |
| `POST /mcp` | MCP Streamable HTTP (stateless, JSON responses) |
| `GET /.well-known/oauth-protected-resource/mcp` | RFC 9728 resource metadata |
| `GET /.well-known/oauth-authorization-server` | RFC 8414 server metadata |
| `GET /oauth/authorize` | Authorization request; redirects to `/connect/consent` |
| `POST /oauth/token` | Code and refresh grants |
| `POST /oauth/register` | Dynamic client registration (public clients) |
| `POST /oauth/revoke` | Token revocation |

The connector URL users add to their assistant is `https://ofeed.live/mcp`.

## Configuration

API environment (`apps/server/.env.example`, Helm `api.env`). All MCP features
are off by default.

| Variable | Default | Notes |
| -------- | ------- | ----- |
| `MCP_ENABLED` | `false` | Requires `REDIS_URL`; without it MCP is disabled at startup with an error log |
| `REDIS_URL` | – | From Vault (never in values files). Standalone Redis shared by all API replicas |
| `MCP_RESOURCE_URL` | `http://localhost:3000/mcp` | Canonical resource and token audience; production `https://ofeed.live/mcp` |
| `OAUTH_ISSUER` | `http://localhost:3000` | Production `https://ofeed.live` |
| `MCP_ALLOWED_ORIGINS` | empty | Browser origins allowed to call `/mcp` (comma-separated); requests without `Origin` are allowed |
| `MCP_FEATURE_REGISTRATION` | `false` | Entry drafts, proposals, cancellations |
| `MCP_FEATURE_ORGANIZER_WRITES` | `false` | Organizer preview/apply |
| `MCP_FEATURE_ANALYTICS` | `false` | Split analytics tools |
| `MCP_FEATURE_DCR` / `MCP_FEATURE_CIMD` | `true` | Client registration methods |
| `MCP_TOOL_TIMEOUT_MS` | `20000` | Per tool call |
| `MCP_MAX_RESPONSE_BYTES` | `262144` | Larger results answer `RESULT_TOO_LARGE` |
| `TRUSTED_PROXY_HOPS` | `0` (Helm `2`) | Proxies whose `X-Forwarded-For` entries are trusted: Traefik + web nginx = 2 |
| `TRUST_CLOUDFLARE_IP` | `false` | Use `CF-Connecting-IP` only if all traffic passes Cloudflare |

Two existing variables matter for the connector:

- `ACCESS_JWT_KEY_FILE` (Vault-rendered key bundle) must be the same on every
  API replica. Without it, development processes sign with an ephemeral per-process
  key, and a token issued by one replica is rejected by another.
- `CLIENT_APP_URL` is the base of the approval links handed to assistants
  (`/connect/approve/{id}`); production `https://ofeed.live`.

Environment flags are the upper bound; administrators can only switch features
off at runtime (Admin › AI connector › Settings).

Secrets: access tokens are signed with the existing Vault-rendered ES256 key
bundle. `REDIS_URL` (with credentials) must come from Vault through the same
injection as the other API secrets.

## Rollout

1. Apply migration `20261219120000_mcp_connectors` (additive).
2. Provide `REDIS_URL` from Vault; set `MCP_RESOURCE_URL`, `OAUTH_ISSUER`.
3. Deploy with `MCP_ENABLED=true` and all `MCP_FEATURE_*` write flags `false`
   (read-only tools). Check `/.well-known/oauth-protected-resource/mcp` and
   connect an MCP client (for example MCP Inspector) end to end.
4. Enable `MCP_FEATURE_ANALYTICS`, then `MCP_FEATURE_REGISTRATION`, then
   `MCP_FEATURE_ORGANIZER_WRITES`, watching the dashboard between steps.

Rollback: switch the connector off in Admin › AI connector (kill switch, 503 on
`/mcp` within seconds) or set `MCP_ENABLED=false` (routes answer 404). REST,
GraphQL and checkout are unaffected. Revoking all grants is not required.

## Limits

Defaults (Admin › AI connector › Settings, stored in `McpSettings.limits`):

| Limit | Default |
| ----- | ------- |
| All calls / min | 600 |
| Per user / min | 60 |
| Per connection (grant) / min | 40 |
| Per application / min | 300 (override per application) |
| Per IP / min | 120 |
| Analytics per user / min | 10 |
| Writes per user / min | 15 |
| Parallel calls per user | 5 |
| Units per user per UTC day / month | 2 000 / 30 000 (override per user) |
| Per user / min while Redis is down (reads only) | 20 |

OAuth endpoints have their own per-IP limits per minute: authorize 30, token 60
(fails closed without Redis), register 5 (fails closed), revoke 30.

Redis keys use the prefix `ofeed:mcp:`; configuration changes are published on
`ofeed:mcp:config`; the rollup leader lock is `ofeed:mcp:rollup-lock`.

## Redis

- If Redis is unreachable, reads continue with the per-replica fallback limit;
  writes, registration and token issuance answer 503
  (`mcp_redis_enforcement_failures_total` increases, alert
  `McpRedisEnforcementFailing`).
- Redis Cluster is not supported (multi-key scripts); use a standalone instance
  or a primary with replicas behind a single endpoint.

## Monitoring

- Metrics on the API `/metrics`: `mcp_requests_total`, `mcp_tool_calls_total`,
  `mcp_usage_units_total`, `mcp_rate_limit_rejections_total`,
  `mcp_quota_rejections_total`, `mcp_authorization_denied_total`,
  `mcp_redis_enforcement_failures_total`, `mcp_request_duration_seconds`,
  `mcp_response_size_bytes`, `mcp_active_executions`, `mcp_oauth_grants_active`.
  Labels never contain user, client, token or argument values.
- Helm: `monitoring.serviceMonitor.enabled` and
  `monitoring.prometheusRule.enabled` (both off; need the Prometheus Operator
  CRDs).
- Grafana: import `deploy/observability/grafana/ofeed-mcp-dashboard.json`
  (choose the Prometheus data source).

### Alerts

| Alert | Meaning | First steps |
| ----- | ------- | ----------- |
| `McpRedisEnforcementFailing` | Limits cannot reach Redis | Check Redis and `REDIS_URL`; writes are already failing closed |
| `McpToolServerErrorsHigh` | > 5 % server errors or timeouts | Dashboard "Tool calls by outcome", API logs by `x-request-id` |
| `McpToolLatencyHigh` | p95 > 5 s | Database load, the slowest tool in Admin › Tools; disable it if needed |
| `McpAuthorizationDeniedSpike` | Sustained 401/403 | Reasons panel; disable the client or suspend the user |
| `McpRateLimitRejectionsHigh` | Many throttled calls | Admin › Overview top users/clients; adjust limits or suspend |

## Administration

Admin › AI connector (`/admin/mcp`):

- Overview: connections, calls, units, estimated tokens, top users and clients.
- Users: suspend/restore AI access, revoke one or all connections.
- Applications: disable a client (all its tokens stop within seconds).
- Tools: enable/disable, weight, per-minute limit.
- Settings: kill switch, read-only, feature switches, limits, retention.

All changes are written to the audit log as `mcp.admin.*`.

## Troubleshooting

- Client cannot discover OAuth: `curl -s https://ofeed.live/.well-known/oauth-protected-resource/mcp`
  must return JSON from the API (not the SPA). Check the nginx locations.
- `invalid_client` on consent: the client sent a redirect URI it did not
  register, or the client is disabled.
- Users always rate limited from one IP: `TRUSTED_PROXY_HOPS` does not match the
  proxy chain; every user then shares the proxy's address.
- Approvals expire: proposals are valid for 15 minutes; the assistant must
  prepare a new one.

## Verification

An end-to-end run (2026-12-19) against MariaDB and Redis used the official MCP SDK
client over HTTP and two API processes sharing Redis and one key bundle:
discovery, DCR, consent, PKCE code exchange, audience separation, scope-filtered
tool list, publication and result-mode redaction for a spectator connection,
staff view for the organizer, entry draft → preview → proposal → approval in
OFeed (executed once), organizer preview/apply, a per-connection limit shared by
both processes (429 with `Retry-After`), refresh rotation, refresh and code
replay revoking the grant, revocation reaching the other process within 300 ms,
metadata-only usage records. 46/46 checks passed.

## Data protection

Usage records (metadata only) are kept 30 days, daily aggregates 365 days,
monthly 24 months, `mcp.*` / `connector.*` audit 365 days; drafts expire after
2 hours, consent requests after 10 minutes. Prompts, tool arguments and results
are never stored or logged. See [data protection](../security/data-protection.md#ai-connector-mcp).
