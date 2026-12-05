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

- [0018](0018-feedback-via-discord-webhook.md): proposed anonymous feedback delivery through a Discord webhook with Turnstile, and a roadmap from GitHub milestones.
