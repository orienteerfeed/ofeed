# 0034: One ownership source, epoch-fenced offline commands

- Status: accepted
- Date: 2026-12-25
- Deciders: pending
- Issue / spec: PR #737, [event management MVP](../../specs/event-management-mvp.md)
- Supersedes in part: [0019](0019-organizer-tenancy-and-rbac.md) (legacy author
  fallback); extends [0020](0020-offline-operation-journal.md)

## Context

Two ownership mechanisms coexisted: the `OWNER` membership and the historical
`Event.authorId`, which still authorized (and received notifications, deleted
with the account, owned Basic credentials) after an ownership transfer. Offline
commands were applied without the event-wide write lock used by REST, IOF and
MeOS, and a revoked grant, a transfer or a data reset did not invalidate
commands captured earlier.

## Decision

Ownership

- The owner is the `EventMember` with the `OWNER` role, nothing else.
  `Event.authorId` is renamed `createdById` (historical creator, audit only).
  GraphQL keeps `Event.authorId` as a deprecated alias of `createdById`; the
  protocol `authorId` of QuickEvent/MeOS rows stays the integration audit actor.
- `EventMemberRole.ownerEventId` is unique and set only for `OWNER`: the
  database refuses a second owner. Transfer is one transaction that revokes the
  old owner, grants the new one, bumps `authorityEpoch` and deletes the event
  password. The former owner keeps no role unless `keepPreviousOwnerAs` asks.
- Creation (REST, GraphQL, imports) grants `OWNER` in the creating transaction.
- Migration `20261225100000`: backfill owners from creators, never to a missing
  or deleted account. Those events (and owners that are deleted accounts) go to
  `EventOwnershipReview`; duplicate owners are demoted to `EVENT_DIRECTOR`
  (oldest kept). Inactive but undeleted creators keep ownership. Old migrations
  are untouched.

Account deletion

- Events are selected by current `OWNER` membership under row locks (ascending
  id). Only personal events with `deleteEvents` are deleted; organization events
  are never deleted, and an event that loses its last owner is audited
  (`event.owner.vacated`) and queued for review instead of reassigned.

Recipients and visibility

- Organizer e-mail, in-app notifications and unpublished-event, embargoed-split
  and favorite access resolve from current permissions (event roles and
  organization roles, `entries.read`, `payments.read`, `event.read`,
  `results.read`). Entrant confirmations are unaffected. Platform admins are not
  subscribed.

Integrations

- Event Basic credentials are an event-scoped integration credential: matching
  event id grants access, the user id is only the audit actor (creator, else
  current owner). A transfer deletes the password, so old credentials are
  invalid and a new one is issued by the new owner. `eventIntegration` and
  ORESULTS API keys are not rotated (documented limitation).

Offline operations

- Commands run under the event row lock (`eventPunchTransaction`), replay a
  stored `commandId` inside the lock and read permissions and epochs under the
  lock; lock order is event, then aggregates, which orders `serverSequence`
  commit per event, so the change-feed cursor cannot skip a command.
- `Event.authorityEpoch` (transfer, vacated ownership) and the new
  `Event.dataEpoch` (bumped by `deleteAllEventData`) are optional envelope
  fields (absent = 1). A stale epoch is journaled as `REJECTED`
  (`AUTHORITY_EPOCH_STALE`, `DATA_EPOCH_STALE`) and never applied. A role change
  or removal revokes only that user's `OfflineGrant` rows.
- The change feed serves only commands of the current data epoch; a client with
  an older epoch receives `resetRequired` and cursor 0.

## Consequences

- Creators of events they no longer own lose access immediately; this is the
  intended behavior and is covered by tests.
- Clients must send the epochs they last saw and, on a stale rejection or
  `resetRequired`, discard the local projection and pending commands.
- Real-database suites (`scripts/ci/run-db-integration-suites.sh`) and the
  populated upgrade test (`scripts/ci/test-migration-upgrade.sh`) run in CI.
