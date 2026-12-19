# Threat model

This is an initial STRIDE review map, not a completed audit or a claim that
every mitigation has been tested. Revisit it when adding auth flows, data
publication, imports, integrations or deployment trust boundaries.

## Assets and trust boundaries

Protect account credentials/tokens, event ownership, competitor data, order/fee
integrity, unpublished splits/maps, uploaded files and operational secrets.
Boundaries are browser ↔ API, external producer ↔ import/API, API ↔ database,
API ↔ provider/storage and deployment tooling ↔ runtime secrets. See the
[data flows](../architecture/overview.md).

| STRIDE                 | Flow / scenario                                                    | Existing control or required review                                                                             |
| ---------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Spoofing               | Stolen token or forged event identity mutates another event        | Review token validation, expiry, revocation and event-owner/admin guards on each operation                      |
| Tampering              | Client changes fee, slot, class or XML import identifiers          | Server-side pricing/validation and transactions; test concurrent reservations and malformed imports             |
| Repudiation            | Organizer disputes status/payment/import changes                   | Review protocol/status history and request IDs; do not assume logs form a tamper-proof audit trail              |
| Information disclosure | Private splits, password hashes, reset links or contact names leak | Field-level publication checks, password omission and log redaction review; SPAYD includes contact names        |
| Denial of service      | Large XML, expensive GraphQL or high-cardinality metrics           | Body limits and rate-limiter code exist; verify route coverage, parser limits, query cost and resource ceilings |
| Elevation of privilege | Unauthenticated mutation or cross-event object access              | Check authorization before private reads/writes, including WebSocket initial and later subscription data        |

## Review points

- Validate input at trust boundaries; parameterize queries and restrict uploads.
- Review XML entity handling, compressed payload expansion, provider URL
  fetching and repeated-import semantics before changing import code.
- Check browser-safe runtime variables, CORS/CSP, secret delivery and trust in
  proxy-supplied client-IP headers against the actual deployment.
- Test auth failures, cross-event IDs, restricted publication and duplicate
  races.
- Review telemetry cardinality, access to `/metrics` and sensitive error
  messages.
- Keep production data out of tests, AI prompts, plans and browser artifacts.

Track unresolved findings in issues with an owner and severity. The current map
does not establish residual-risk acceptance or a security response SLA. See
[data protection](data-protection.md) and [operations](../ops/deployment.md).

## Client-reported bank payments

The desktop collector reports bank transactions under the organizer's JWT; the
server cannot verify that the bank booked them (`trust = CLIENT_REPORTED`). A
stolen organizer session or a modified desktop can therefore mark that
organizer's own orders paid. Mitigations: server-issued payment references,
exact currency, outstanding-amount classification, matching limited to the
owner's events, TEST connections limited to demo events, immutable receipts with
`source = BANK_IMPORT`, reporting device and receive time. The bank API token
never reaches the server. Limits and a review queue are open
([ADR 0007](../architecture/adr/0007-bank-payment-import.md)).

## Device sessions

User access JWTs expire after 15 minutes and use ES256 with an explicit kid,
issuer, audience and token type. Refresh credentials are opaque, hashed at rest,
rotated on every use and bound to an installation ID. Replay revokes the family.
Device identity alone is not cryptographic sender constraint. Password
changes/reset and account deletion revoke every refresh family. Issued access
tokens remain valid until expiry, subject to the existing active-account check.
Browser refresh is protected by HttpOnly/Secure/SameSite cookies, an exact Origin
allowlist and a required custom header; access credentials stay in memory.
See [G4](../specs/session-longevity.md) for acceptance criteria and limitations.

## External sign-in

The provider callback is a top-level navigation, so it cannot carry the Origin
and custom-header checks of the session endpoints. A signed (HMAC), HttpOnly,
SameSite=Lax, single-use state cookie with a 10-minute lifetime binds the
callback to the browser that started it. The returned state is compared in
constant time. Provider tokens are verified server-side with the client secret
in a POST body. Accounts are auto-linked by email only when both the provider
and ofeed have verified that email; otherwise an attacker could register the
victim's email at the provider. See ADR 0008.

## AI connector (MCP)

Design: [spec](../specs/mcp-integration.md), ADRs 0034–0037.

| Threat | Control | Evidence |
| ------ | ------- | -------- |
| Token confusion between first-party and connector tokens | Separate audience and `token_use`; each side rejects the other | `connector-oauth-flow.test.ts`, `mcp-transport.test.ts` |
| Authorization code interception or replay | PKCE S256 only, 60 s single-use codes, replay revokes the grant | `connector-oauth-flow.test.ts` |
| Refresh token theft | Hashed, rotated; reuse revokes the whole grant | `connector-oauth-flow.test.ts` |
| Open redirect through OAuth or sign-in | Exact registered redirect URIs; errors before validation render in OFeed; sign-in `?redirect=` same-origin paths only | `connector-oauth-flow.test.ts`, `safe-redirect.test.ts` |
| SSRF through Client ID Metadata Documents | https only, DNS-resolved public addresses (incl. IPv4-mapped IPv6), no redirects, 5 KiB, 3 s | `connector-security.test.ts` |
| DNS rebinding against `/mcp` | `Origin` allowlist | `mcp-transport.test.ts` |
| Privilege escalation through delegation | Delegated principals never get platform admin; scope ∩ event permission per call | `authz.ts`, `access.service.ts`, `mcp-pipeline.test.ts` |
| Hidden data leaked through the assistant | Central visibility policy before queries; result-mode redaction; same `NOT_FOUND` for hidden and missing | `event-visibility.policy.test.ts`, `results-presentation.test.ts` |
| Prompt injection causing binding actions | R4 proposals approved by the user in OFeed; re-pricing; single execution | `operation-proposal.test.ts` |
| Mass assignment in organizer changes | Strict whitelist schema, preview bound to grant and `updatedAt` | `organizer.tools.ts` |
| Resource exhaustion / cost abuse | Distributed limits, quotas, concurrency, timeouts, size caps | `mcp-pipeline.test.ts`, `redis-rate-limit.test.ts` |
| IP spoofing to evade limits | Trusted proxy hop count for `X-Forwarded-For` | `client-ip.test.ts` |
| Sensitive data in logs or usage records | Metadata-only usage; no tokens, codes or arguments logged | `mcp-pipeline.test.ts` |

Residual risks:

- Grant, client and suspension changes reach other replicas through Redis
  pub/sub; if a message is lost, the per-replica cache expires within 15 s.
- DCR and CIMD clients are unverified; users see a warning, but a convincing
  name can still mislead. Client verification is backlog.
- Drafts hold no capacity; an approved order can fail because places were taken.

### Existing gaps outside the connector (recorded, not changed)

Found while building the central visibility policy; the connector enforces its
own policy, but the first-party APIs are unchanged:

- Result list mode: `Class.resultListMode` (`Unordered`, `UnorderedNoTimes`) is
  exposed by GraphQL and applied by the web client and reports only. The
  competitor GraphQL types return times and statuses regardless of the mode, so
  an API client can still compute an order.
- Split publication is bypassed for the event author and platform admins only,
  not for other staff with `results.read`, so it does not match the event role
  model used by the connector.

Follow-up: move REST and GraphQL result resolvers onto
`modules/visibility/event-visibility.policy.ts`.
