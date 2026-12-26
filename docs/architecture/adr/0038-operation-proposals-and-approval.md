# 0036: Operation proposals and trusted approval

- Status: proposed
- Date: 2026-12-19
- Deciders: pending
- Issue / spec: [MCP integration](../../specs/mcp-integration.md) (issue pending)

## Context

An assistant may misread a request or be manipulated by content it reads. Entry
orders bind the user to pay; cancellations may forfeit fees; organizer changes
affect everyone in an event. A tool call alone must not be enough for these.

## Decision

- R3 (organizer configuration): `preview_event_update` stores a proposal bound
  to user, client, grant, event, a normalized payload hash and the event
  `updatedAt`; `apply_event_update` must reference it, from the same grant, and
  succeeds only if `updatedAt` is unchanged and the user still has
  `event.update`. Only a whitelist of descriptive fields can change.
- R4 (entry order, cancellation; later fees, start lists, publication): the tool
  creates a proposal and returns a confirmation URL
  (`/connect/approve/{id}`). Nothing is executed until the user approves in the
  SPA with their own session; delegated tokens cannot approve.
- On approval the server re-prices and re-validates. A changed price, a revoked
  grant or an expired proposal (15 min) invalidates it. Execution is a
  conditional status transition (`PENDING` → `EXECUTED`) inside
  `eventPunchTransaction`, so a proposal executes at most once; `createEntryOrder`
  keeps its capacity and slot checks.
- Proposals are idempotent per `(userId, idempotencyKey)`; reusing a key with
  different content is a conflict.

## Consequences

- An assistant cannot complete a binding operation on its own; the user sees
  the exact items, cards and price.
- Server-side entry drafts (2 h, at most 10 per user) hold no capacity; places
  can be taken before approval, which then fails with a clear reason.
