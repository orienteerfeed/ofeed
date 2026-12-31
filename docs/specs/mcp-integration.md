# MCP integration (AI connector)

- Status: implemented (P0), not deployed; migration applied to the shared
  development database only
- Issue: pending (branch `feature/mcp-connector-develop`, no issue or PR yet)
- Related ADRs: [0036](../architecture/adr/0036-mcp-connector-in-api.md),
  [0037](../architecture/adr/0037-connector-oauth-authorization-server.md),
  [0038](../architecture/adr/0038-operation-proposals-and-approval.md),
  [0039](../architecture/adr/0039-mcp-limits-quotas-usage.md)
- Tool catalog: [docs/api/mcp-tools.md](../api/mcp-tools.md)
- Operations: [docs/ops/mcp.md](../ops/mcp.md)

## Goal

A user connects an AI assistant (an MCP client) to their OFeed account once,
through OAuth, and can then:

- discover events and read published start lists and results (Registration
  Assistant, Performance Analyst);
- analyse published split times;
- manage favourites, prepare entries and request entries or cancellations that
  they approve in OFeed;
- as an organizer, inspect their events and change descriptive event details
  through preview and apply (Event Manager).

The connector never shows more than the user may see in OFeed, never lets the
assistant complete a binding operation alone, and stays off until an operator
enables it.

## Acceptance criteria

1. Discovery: `GET /.well-known/oauth-protected-resource/mcp` names the issuer;
   `GET /.well-known/oauth-authorization-server` describes PKCE S256, public
   clients, `iss` responses, DCR (`MCP_FEATURE_DCR`) and CIMD
   (`MCP_FEATURE_CIMD`). An unauthenticated `POST /mcp` answers 401 with
   `WWW-Authenticate: Bearer resource_metadata="…"`.
2. Authorization: code + PKCE S256 only; `resource` must equal
   `MCP_RESOURCE_URL`; unknown scopes are refused; errors before the redirect
   URI is validated never redirect. Consent shows client, redirect host,
   verified/unverified state and scopes grouped by purpose, and is decided by the
   signed-in user's session.
3. Tokens: access tokens are audience-bound to the MCP resource and rejected by
   REST and GraphQL; first-party tokens are rejected by `/mcp`. Refresh rotates;
   reuse of a refresh token or code revokes the grant. Scope can never widen on
   refresh.
4. Every request re-checks the grant, client, user (active, not deleted, not
   MCP-suspended) and runtime settings. Revoking in the profile or admin ends
   access within the cache window (≤ 15 s, immediate on the same replica).
5. A delegated principal never acts as platform admin. Event permissions are
   evaluated as for the user, intersected with granted scopes.
6. Publication: unpublished events, unpublished start lists, results of
   unpublished events and splits hidden by split publication are not available
   to non-staff. `Unordered` hides ranks; `UnorderedNoTimes` hides ranks, times
   and splits and orders alphabetically. Analytics refuses with `NOT_PUBLISHED`
   when splits are not visible. Hidden and non-existent resources answer the same
   `NOT_FOUND`.
7. Registration: drafts and previews never create entries. `submit_entry_order`
   and `request_entry_cancellation` create proposals only; approval at
   `/connect/approve/{id}` re-prices, executes once and reports
   `EXECUTED`, `INVALIDATED` (price changed, grant revoked, invalid), `EXPIRED`
   or `FAILED` (e.g. class full).
   Approval also reports `INVALIDATED` when the connector, registration, user
   or application is switched off meanwhile, or when the order to be cancelled
   changed (status, payment or total).
8. Organizer: `apply_event_update` only after a matching preview from the same
   grant, with an unchanged `updatedAt` and current `event.update` permission;
   only `name`, `organizer`, `location`, `latitude`, `longitude` can change.
9. Limits: transport throttling answers 429 with `Retry-After`; tool limits and
   quotas answer tool errors with `retryAfterSeconds`. Limits hold across
   replicas, tokens and grants of one user. Without Redis, writes,
   registration and token issuance answer 503.
10. Usage: records contain metadata only; the admin overview shows calls, units
    and estimated tokens, top users, clients and tools.
11. Administration (`/admin/mcp`, `/rest/v1/admin/mcp/*`): kill switch,
    read-only, feature switches, limits, retention, per-tool enable, weight and
    per-minute limit, per-application disable and limit override, per-user
    suspend and revoke. Every change is audited (`mcp.admin.*`).
12. Users see connected assistants, permissions, last use and quota in the
    profile tab "AI assistants" and can revoke one or all.
13. Account deletion revokes grants and deletes drafts, proposals, usage records,
    aggregates and the user's MCP policy.

## Edge cases

- Consent request expired or reused: `CONSENT_NOT_FOUND`, no decision buttons.
- Client sends an unregistered redirect URI: an error page in OFeed, no redirect.
- CIMD document on a private address, over 5 KiB, slow or redirecting: refused.
- Price changes between proposal and approval (late-entry surcharge): proposal
  invalidated with `PRICE_CHANGED`.
- Two approvals racing: one executes, the other gets `ALREADY_DECIDED`.
- Stale organizer preview after another edit: `CONFLICT`.
- Output larger than `MCP_MAX_RESPONSE_BYTES`: `RESULT_TOO_LARGE` with a
  pagination hint.
- Redis unavailable: reads keep a per-replica limit (`fallbackUserPerMinute`).

## Scope matrix

| Scope | Group | Writes | Financial | Offered | Tools |
| ----- | ----- | ------ | --------- | ------- | ----- |
| `profile:read` | personal | no | no | yes | `get_my_profile` |
| `events:read` | public | no | no | yes | discovery, `get_event_entry_options`, `get_available_start_slots` |
| `results:read` | public | no | no | yes | results, `get_class_statistics` |
| `analytics:read` | public | no | no | yes | `analyze_race_performance`, `compare_competitors`, `compare_across_classes`, `compare_split_times` |
| `personal:read` | personal | no | no | yes | `get_my_upcoming_events`, `get_my_favorites` |
| `personal:write` | personal | yes | no | yes | `add_favorite_competitor`, `remove_favorite_competitor` |
| `entries:read` | registration | no | no | yes | `preview_entry_order`, `get_operation_status`, `get_my_entries`, `get_my_entry_detail` |
| `entries:write` | registration | yes | yes | yes | drafts, `submit_entry_order` (R4) |
| `entries:cancel` | registration | yes | yes | yes | `request_entry_cancellation` (R4) |
| `payments:read` | registration | no | no | yes | payment instructions in `get_my_entry_detail` |
| `organizer:read` | organizer | no | no | yes | `list_my_events`, configuration, readiness, publication status |
| `events:write` | organizer | yes | no | yes | `preview_event_update`, `apply_event_update` (with `organizer:read`) |
| `classes:write`, `courses:write`, `organizer:entries:read`, `organizer:startlists:write`, `organizer:operations:read` | organizer | – | – | no (reserved) | none yet |

The authoritative definitions are `CONNECTOR_SCOPE_DEFINITIONS` in
`packages/shared/src/connector.ts`; the default when a client omits `scope` is
read-only public and personal data.

## Authorization matrix

Effective permission = valid token ∧ active grant ∧ enabled client ∧ active,
non-suspended user ∧ scope ∧ event permission/ownership ∧ visibility ∧ business
rule ∧ runtime switches.

| Principal | Public data | Own data | Own entries / proposals | Organizer tools on event E | Approve R4 |
| --------- | ----------- | -------- | ----------------------- | -------------------------- | ---------- |
| Anonymous (no token) | 401 | 401 | 401 | 401 | – |
| User, read scopes | yes (published) | with `profile:read` / `personal:read` | read with `entries:read` | no (scope) | in SPA only |
| User, `entries:write` | yes | yes | drafts and proposals | no | in SPA only |
| Organizer of E (`organizer:read`) | yes | yes | as user | read per event role; staff see unpublished data of E | in SPA only |
| Organizer of E (`+ events:write`) | yes | yes | as user | preview/apply if role has `event.update` | in SPA only |
| Staff of event F only | yes | yes | as user | E answers `NOT_FOUND` | – |
| Platform admin via connector | as user | as user | as user | only events where they hold an event role | – (admin not inherited) |
| Suspended user / revoked grant / disabled client | 401 | 401 | 401 | 401 | – |
| Delegated token on approval mutation | – | – | – | – | rejected |

## Publication matrix

| Data | Non-staff sees when | Staff (`organizer:read` + event permission) |
| ---- | ------------------- | ------------------------------------------- |
| Event | `published` (search also skips demo events) | always for own events |
| Classes, entry options | event visible | always |
| Start list | event published and, if OFeed start-list revisions exist, one is published | always |
| Results | event published | with `results.read` |
| Ranks | result mode `Default` | with `results.read` |
| Times | mode `Default` or `Unordered` | with `results.read` |
| Splits | split publication allows (immediately, after last start, at a time) and mode is not `UnorderedNoTimes` | with `results.read` |
| Analytics | splits visible for the class | as splits |
| Course geometry | never | policy allows with `courses.read`; no tool exposes it yet |
| Entry lists of others | never | not offered yet (reserved scope) |

## API

- `POST /mcp` (MCP Streamable HTTP, JSON responses); 31 tools, see the
  [catalog](../api/mcp-tools.md).
- OAuth: `GET /oauth/authorize`, `POST /oauth/token`, `POST /oauth/register`,
  `POST /oauth/revoke`, `GET /.well-known/oauth-authorization-server`,
  `GET /.well-known/oauth-protected-resource[/mcp]`.
- GraphQL (user session only): `connectorAuthorizationRequest`,
  `approveConnectorAuthorization`, `denyConnectorAuthorization`,
  `myConnectedApplications`, `myConnectorUsage`, `revokeConnectedApplication`,
  `revokeAllConnectedApplications`, `operationProposal`,
  `approveOperationProposal`, `rejectOperationProposal`.
- Admin REST (`requireAdminAccess`): `GET /rest/v1/admin/mcp/overview?days`,
  `GET /users`, `GET /users/{id}/quota`, `PATCH /users/{id}`,
  `POST /users/{id}/revoke-grants`, `POST /grants/{id}/revoke`,
  `GET /clients`, `PATCH /clients/{id}`, `GET /tools`, `PATCH /tools/{name}`,
  `PATCH /settings`.
- SPA: `/connect/consent`, `/connect/approve/{proposalId}`,
  `/profile?tab=assistants`, `/admin/mcp`.

## Data model

One additive migration `20261219120000_mcp_connectors`: `ConnectorClient`,
`ConnectorAuthRequest`, `ConnectorGrant`, `ConnectorAuthCode`,
`ConnectorRefreshToken`, `McpSettings`, `McpToolPolicy`, `McpUserPolicy`,
`EntryDraft`, `McpOperationProposal`, `McpUsageRecord`, `McpUsageDaily`,
`McpUsageMonthly`. Audit reuses `AuditLog` (`connector.*`, `mcp.*`).

## Test plan

Server (Vitest, `apps/server`):

- `connector-oauth/__tests__/connector-oauth-flow.test.ts`: full PKCE flow,
  audience separation both ways, bad verifier and redirect, code replay,
  refresh rotation and reuse, no scope widening, cross-client refresh,
  revocation, inactive or suspended user, disabled client, consent once and deny.
- `connector-oauth/__tests__/connector-security.test.ts`: PKCE, secrets,
  redirect policy, CIMD URL guards, private and IPv4-mapped addresses, DNS
  rebinding.
- `mcp/__tests__/mcp-transport.test.ts`: 401 challenge, first-party token
  rejected, origin allowlist, scope-filtered `tools/list`, out-of-scope call,
  revoked grant, kill switch, 429 with `Retry-After`, client limit override,
  405, disabled connector.
- `mcp/__tests__/mcp-pipeline.test.ts`: charging rules, scope denial, read-only
  and feature gates, fail-closed writes without Redis, quota, hidden internal
  errors, output schema violations, size cap, timeout, complexity cap, no
  payloads in usage records.
- `operation-proposal/__tests__/operation-proposal.test.ts`: approval only from
  the user session, single execution, cross-user isolation, price change,
  revoked grant, expiry, idempotency, stale draft, failure, rejection,
  cancellation.
- `visibility`, `analytics`, `mcp/__tests__/results-presentation.test.ts`:
  publication and result-mode redaction, analytics methodology.
- `lib/__tests__/client-ip.test.ts`, `lib/__tests__/redis-rate-limit.test.ts`.
- `mcp/__tests__/mcp-tool-catalog.test.ts`: this catalog matches the registry.

Client (Vitest, `apps/client/tests`): consent page, approval page, connected
applications, admin page, scope grouping and i18n coverage, safe redirect.

End to end (manual run, 2026-12-19, shared local MariaDB and Redis, official
MCP SDK client, two API processes): 46/46 checks passed; see
[operations](../ops/mcp.md#verification). The run seeded and removed its own
tagged rows.

Not yet automated: the end-to-end run as an opt-in integration test against a
disposable database, Playwright flows, a session with a hosted AI assistant.
