# 0024: Voiding card readouts

- Status: proposed
- Date: 2026-12-15
- Deciders: pending
- Issue / spec: [Readout result and split receipt](../../specs/readout-result.md); issue pending
- Amends: [0020](0020-offline-operation-journal.md) (readout evidence is append-only)

## Context

Since card readouts set the competitor's result (spec readout-result), a
wrong readout changes results: a test read with a real competitor's card, a
card read for the wrong runner, a card read twice after a race office change.
The readout operator needs to remove such a readout at the finish and get the
competitor's result back as it was before.

ADR 0020 and the `CardReadout` schema keep readout evidence append-only: never
deleted while the event exists, only updated for competitor assignment. The
result fields a readout overwrites (status, start, finish, time, splits) are
not recoverable from the evidence alone: a punched start replaces the
scheduled start, and the splits are replaced.

## Considered options

1. Delete the `CardReadout` row and recompute the result from the remaining
   readouts: simple, but loses evidence (against ADR 0020) and cannot restore
   the state before the first readout.
2. Void the readout (status `VOIDED`, who, when, optional reason) and store,
   with each readout that writes a result, the competitor's result before it
   (`resultBefore`). Voiding the effective readout re-applies the previous
   readout or restores the stored result.
3. Rebuild the previous state from competitor protocol entries: the protocol
   stores display strings, not typed values, and splits are not in it.

## Decision

Option 2.

- New offline command `readout.void` (`AUTHORIZED_RESOLUTION`, permission
  `timing.readout`, as `readout.assign`), payload `readoutCommandId` and an
  optional `reason` (max 500 characters). Idempotent: voiding a voided
  readout is applied without changes.
- `CardReadout` gains `resultBefore` (status, start, finish, time, splits),
  `voidedAt`, `voidedById`, `voidReason` and the status `VOIDED`
  (migration `20261215100000_card_readout_void`). Voided evidence stays.
- When the voided readout set the competitor's result (latest readout not
  voided), the latest remaining readout is evaluated again; without one, the
  `resultBefore` of the competitor's earliest readout is restored. Organizer
  statuses (NotCompeting, Disqualified, …) are kept. Changes go to the
  competitor protocol and are published like other readout changes.
- Voided readouts are hidden from the readout list unless asked for
  (`status=VOIDED`), do not count for duplicate detection (the same card can
  be read again) and cannot be assigned.

## Consequences

- The evidence rule of ADR 0020 becomes "never deleted; updated only for
  assignment and voiding through an authorized resolution". The one exception
  is "Delete all event data", which removes readouts, punches and referee
  decisions too (2026-12-16): old punches would match new competitors by card.
- `resultBefore` holds result data only (no personal data beyond what the
  competitor record holds) and is removed with the event data.
- Restoring overwrites manual race office edits of the result fields made
  after the readout; the confirmation dialog says what returns.
- Re-assigning an assigned readout to another competitor does not restore the
  first competitor's result (unchanged behavior); voiding and reading the
  card again does.

## References

- [ADR 0020](0020-offline-operation-journal.md)
- [Readout result spec](../../specs/readout-result.md)
