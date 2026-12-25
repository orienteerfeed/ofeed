# 0020: Offline operation journal and command synchronization

- Status: proposed
- Date: 2026-12-14
- Deciders: pending
- Issue / spec: [event management MVP](../../specs/event-management-mvp.md)

## Context

Race office, start, finish/readout and cashdesk must keep working when the
internet or the OFeed cloud is unavailable, and their changes must later
converge without losing evidence or silently overwriting other devices. Last
write wins is not acceptable for card assignments, payments or results.

## Decision

- Devices record intent as **command envelopes** (`@repo/event-core`
  `sync/envelope.ts`): client UUID `commandId`, per-device `deviceSequence`,
  aggregate type/id, optional expected aggregate version, dependencies,
  optional offline grant id. Envelopes are kept in a local journal/outbox and
  sent in order per aggregate with exponential backoff and jitter.
- The server endpoint `POST /rest/v1/operations/events/{eventId}/commands`
  provides **exactly-once effects over at-least-once delivery**: each journaled
  command stores its outcome (`APPLIED`, `CONFLICT`, `REJECTED`) and the SHA-256
  of its canonical JSON. A resend returns the stored outcome; the same
  `commandId` with other content is `DUPLICATE_COMMAND_ID`.
- Commands are serialized per aggregate (`OperationAggregate` row lock) and
  increase its version. Conflict policies per command type:
  `APPEND_DEDUPLICATE` (readouts are always kept, repeats marked `DUPLICATE`),
  `APPEND_IDEMPOTENT`, `EXCLUSIVE_ASSIGNMENT` (one card per competitor →
  `CONFLICT`), `REVISION` (expected version must match), `AUTHORIZED_RESOLUTION`,
  `MERGE_FIELDS` (three-way merge). There is no last-write-wins.
- Payload contracts are Zod schemas in `@repo/shared` (`models/operations.ts`);
  they are `strict` so card-holder or other personal data cannot slip into the
  append-only journal.
- Not journaled (so they can be retried): invalid envelopes, other event/actor,
  unsupported command types on this server version, missing dependencies.
  Journaled rejections (e.g. `FORBIDDEN`, `INVALID_PAYLOAD`) are final for that
  `commandId`; a device must create a new command.
- **Offline grants**: `POST …/offline-grants` issues a 1–72 h snapshot of the
  caller's offline-capable permissions, stored server-side and signed with a
  purpose-separated HMAC key derived from `JWT_TOKEN_SECRET_KEY` (from Vault in
  deployments). During reconciliation a command without a current permission is
  accepted only under a grant that matches user, event and device, is not
  revoked, matches `Event.authorityEpoch`, covered the command's `createdAt`,
  and is reconciled within 7 days after expiry.
- `GET …/changes?after=` is a cursor feed of applied commands for device
  projections; commands of aggregates the caller may not read are omitted but
  advance the cursor.
- Side effects on legacy tables keep existing integrations working: card changes
  write `Protocol` (`si_card_change`) entries consumed by QuickEvent/MeOS sync,
  and competitor subscriptions are published after commit.
- Transport is REST (exception to "GraphQL for first-party"): the protocol is
  also consumed by OFeed Edge and the separate Desk application, needs JSON
  payloads without a JSON scalar and must stay outside persisted GraphQL
  operations.

## Consequences

- Positive: deterministic reconciliation, auditable command history, devices
  can retry blindly.
- Negative: the journal grows with every command (retention required); device
  `createdAt` is untrusted and only bounded by the grant window.
- Implemented command types (server 2026-12): `timing.readout.record`,
  `readout.assign`, `readout.void` (ADR 0024), `result.decision.record`,
  `card.assign`, `card.release`, `cashdesk.session.open`,
  `cashdesk.session.close`, `payment.record`. Others return
  `NOT_SUPPORTED` until their slice lands.
- GDPR/retention: journal payloads hold ids, card numbers, times and amounts.
  Event data deletion cascades to `OperationCommand`, `CardReadout`,
  `ResultDecision`, `CashdeskSession` and `OfflineGrant`. A retention period for
  closed events still has to be defined.
