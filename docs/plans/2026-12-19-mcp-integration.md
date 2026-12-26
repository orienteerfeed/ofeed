# MCP integration — implementation ledger

- Branch: `feature/mcp-connector-develop` (the MCP commits of
  `feature/mcp-connector` replayed onto `develop` on 2026-12-26;
  `feature/mcp-integration` is checked out in another worktree). No GitHub issue or PR per owner decision of
  2026-12-19.
- Scope source: owner brief "OFEED — Production-Grade MCP Integration"
  (sections 1–35); approved plan of 2026-12-19.
- Spec: [mcp-integration](../specs/mcp-integration.md)
- Status legend: `done` (implemented, integrated, tested), `partial` (gaps
  listed), `todo`, `blocked`

## Decisions (owner, 2026-12-19)

- Public URL `https://ofeed.live/mcp` via the web nginx; issuer
  `https://ofeed.live`.
- Client registration: CIMD + DCR.
- P0 first, checkpoint, then P1.
- Existing REST/GraphQL publication gaps are recorded, not fixed
  ([threat model](../security/threat-model.md#existing-gaps-outside-the-connector-recorded-not-changed)).
- MCP requires Redis; runtime Redis failure: reads fall back, writes and token
  issuance fail closed.

## Status

| Area | Status | Notes |
| ---- | ------ | ----- |
| OAuth AS (metadata, authorize, consent, token, refresh, DCR, CIMD, revoke) | done | |
| Audience-separated tokens, per-request grant/client/user checks | done | |
| Delegated principal without admin elevation | done | |
| Central visibility policy (event, start list, results, splits, result modes) | done | Used by MCP only |
| Discovery and results tools | done | Relay results not implemented |
| Analytics tools | done | Methodology and completeness in outputs |
| Personal tools | done | |
| Registration: drafts, preview, R4 order and cancellation proposals, approval | done | Free places ignore pending orders |
| Organizer: read tools, R3 preview/apply for descriptive fields | done | Other organizer writes are P1 |
| Redis limits, quotas, concurrency, fallback, OAuth endpoint limits | done | Per-application override applied since this ledger |
| Usage records, rollups, retention, leader lock | done | Proposal rows are not purged |
| Admin REST + page, profile tab, consent and approval pages | done | |
| i18n en, cs, de, es, fr, sv | done | |
| Metrics, ServiceMonitor, PrometheusRule, Grafana dashboard | done | Off by default |
| nginx and Vite dev proxy | done | Routing checked with a stub upstream |
| Docs (spec, ADRs 0036–0039, ops, catalog, security, data protection) | done | |
| Migration `20261219120000_mcp_connectors` applied to shared DB | done | Owner approved 2026-12-19; `migrate deploy` |
| End-to-end with the MCP SDK client, two replicas | done | 46/46, test rows removed |
| Playwright flows, hosted AI assistant session, e2e as integration test | todo | |
| P1 tool groups (advanced analytics, history, live, fees, start lists, clone) | todo | |

## Checks (2026-12-19)

| Check | Result |
| ----- | ------ |
| Server Vitest | 1962 passed / 117 skipped before the last additions; MCP + OAuth suites 77/77 after |
| Server `tsc` (app + GraphQL) | pass |
| Server ESLint | pass |
| Client Vitest | 2043 passed / 3 skipped |
| Client `tsc`, ESLint, Vite build | pass |
| Prettier on changed files | pass |
| Helm render (monitoring on/off), `promtool check rules` (alerts and dashboard queries) | pass |
| nginx `-t` and routing against a stub upstream | pass |

## Checks (2026-12-26, after replaying onto `develop`)

| Check | Result |
| ----- | ------ |
| `pnpm build`, `type-check`, `type-check:graphql`, `lint` | pass |
| `pnpm test` (server 211 files passed, 19 database suites skipped; client 254) | pass |
| Database suites, migration on a fresh database, end-to-end, Playwright | not run |

## Open questions

- Legal basis and privacy notice text for connected assistants.
- Client verification process for DCR/CIMD clients.
- Whether to purge decided proposals after the usage-record retention.

## Next action

Connect a hosted AI assistant through a public tunnel or staging, add Playwright
flows for consent and approval, and turn the end-to-end run into an opt-in
integration test on a disposable database. Then P1.
