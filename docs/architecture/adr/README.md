# Architecture decision records

Read accepted ADRs before changing architecture. Record a new architectural
decision as an ADR and link it from the implementation spec and pull request. Do
not reopen an accepted decision without new context and a superseding ADR.

| ADR                                             | Status   | Decision                                                     |
| ----------------------------------------------- | -------- | ------------------------------------------------------------ |
| [0001](0001-record-architecture-decisions.md)   | accepted | Record architecture decisions using MADR-lite                |
| [0002](0002-contracts-and-module-boundaries.md) | accepted | Preserve code-owned contracts and feature service boundaries |
| [0004](0004-entry-payment-ledger.md) | accepted | Immutable entry receipts and receipt-derived paid status |

- [0003](0003-punch-observation-ledger.md): proposed punch ledger and event write serialization.

- [0005](0005-create-idempotency.md): proposed transactional REST create response storage.

Copy [0000-template.md](0000-template.md) to the next unused four-digit sequence
with a lowercase kebab-case title. Keep numbers stable. Statuses are `proposed`,
`accepted`, `deprecated`, or `superseded by NNNN`. A proposal becomes accepted
through maintainer review; record the actual decision participants rather than
inventing approvers. Link replacement records in both directions.

- [0006](0006-device-sessions.md): proposed rotating device sessions and Vault-managed access signing keys.

- [0007](0007-bank-payment-import.md): proposed client-reported bank payments written to the entry receipt ledger.
- [0008](0008-external-identity-providers.md): proposed external identity providers (ORIS SSO, OAuth) with a signed state cookie and identity table.

- [0009](0009-cash-paid-settlement.md): proposed explicit cash settlement through the legacy paid mutation, preserving immutable receipts.

- [0010](0010-live-device-telemetry.md): proposed durable device telemetry and Redis notification fan-out.
- [0011](0011-user-notification-inbox.md): proposed transactional personal inbox with recoverable live invalidations.
- [0012](0012-competitor-favorite-notifications.md): proposed event-scoped favorites and transactional result notifications.
- [0013](0013-registration-follows.md): proposed cross-event registration follows with profile management and pause state.
- [0014](0014-system-radio-devices.md): proposed system radio inventory, assignment history and isolated collection scopes.

- [0015](0015-entry-settlement-pdf.md): proposed current server-generated entry settlement PDFs.

- [0016](0016-organizer-ares-lookup.md): proposed server-owned organizer ARES lookup and verification.

- [0017](0017-client-design-tokens-and-fonts.md): proposed semantic OKLCH design tokens with shadcn/ui mapping and self-hosted Archivo.

- [0018](0018-event-core-and-versioned-rulesets.md): proposed runtime-independent `@repo/event-core` package and immutable versioned rulesets.

- [0019](0019-organizer-tenancy-and-rbac.md): proposed organizer organizations as tenants with typed event staff RBAC and explicit ownership.

- [0020](0020-offline-operation-journal.md): proposed offline command envelopes, idempotent server journal, offline grants and change feed.

- [0021](0021-external-sync-identity-and-planner.md): proposed external identity links, three-way sync planner, archival guard and preview/apply with history.

- [0022](0022-event-data-source.md): proposed one system of record per event (OFeed, ORIS, QuickEvent, MeOS, IOF XML) enforced per import channel.

- [0023](0023-iof-xml-export.md): proposed IOF XML 3.0 export (start list, results, course data, entries) valid against IOF.xsd, OFeed data in `Extensions`.
- [0024](0024-voiding-card-readouts.md): proposed voiding of card readouts (`readout.void`) that keeps the evidence and restores the competitor result from `resultBefore`.
- [0025](0025-start-list-publication.md): proposed start list revisions published as a projection into competitor start times and vacant slots, with a lock against office edits.
- [0026](0026-race-office-corrections.md): proposed refunds as negative entry receipts and online-only late entries at the race office.
- [0027](0027-starts-and-corridor-limits.md): proposed starts as `Class.startName` and corridors with an optional per-interval limit, with shared start grid checks.
- [0028](0028-event-management-url-prefix.md): proposed event management pages under `/events/{eventId}/manage` with one team guard and redirects from the former paths.
- [0029](0029-race-office-transactions.md): proposed race office as a point of sale: cash desk first, one online transaction for entries and changes, no start time before the OFeed draw.
- [0030](0030-live-results-integrations.md): proposed publishing of live results to other services (OResults) by a server worker, with the API key encrypted per event.
- [0031](0031-alternative-control-codes.md): proposed alternative code of a control for a replaced timing unit, translated where punches enter the evaluation.
- [0032](0032-reader-bt-and-receipt-printers.md): proposed SPORTident Reader BT over Web Bluetooth and receipts printed directly with ESC/POS over Web Serial, from one line layout shared with the browser print.
- [0033](0033-network-receipt-printers.md): proposed receipts on Epson network printers with ePOS-Print directly from the page; no server relay, port 9100 left to `ofeed-desk`.
- [0034](0034-mcp-connector-in-api.md): proposed MCP connector as an API module with stateless Streamable HTTP and a typed, re-authorized tool registry.
- [0035](0035-connector-oauth-authorization-server.md): proposed OAuth 2.1 authorization server for connectors (PKCE, resource indicators, DCR and CIMD) with audience-separated tokens.
- [0036](0036-operation-proposals-and-approval.md): proposed preview/apply for organizer changes and user approval in OFeed for binding entry orders and cancellations.
- [0037](0037-mcp-limits-quotas-usage.md): proposed Redis-backed MCP rate limits, weighted quotas and metadata-only usage accounting.
- [0018](0018-feedback-via-discord-webhook.md): proposed anonymous feedback delivery through a Discord webhook with Turnstile, and a roadmap from GitHub milestones.
- [0034](0034-single-event-ownership-and-offline-fencing.md): accepted; the `OWNER` membership is the only ownership source (`authorId` becomes `createdById`), offline commands run under the event lock and are fenced by authority and data epochs.
- [0035](0035-spectator-reactions-aggregates-and-pseudonymous-viewers.md): proposed spectator reactions as aggregate counters plus a pseudonymous per-viewer row deleted after the event window, with batched live count broadcasts.
