# 0029: Race office transactions behind an open cash desk

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Race office desk](../../specs/race-office-desk.md); issue pending
- Amends: [0026](0026-race-office-corrections.md) (one late entry per order)

## Context

ADR 0026 enters one competitor per order, after the entry deadline as well.
The maintainer wants the office to work like `ofeed-desk`, a point of sale: open
the cash desk, collect everything one customer wants, take one payment. The event
settings (deadlines, places, services, payment methods) must rule the desk too.
Before the draw a class with a start list has no slots, so nobody could be
entered, although OFeed itself is going to draw it.

## Considered options

Transaction:

1. One request per entry and change, paid together on the client: a failure in
   the middle leaves a half of the order and several payment references.
2. A cart stored on the server: personal data of unfinished entries to clean up.
3. One request with all entries and changes, applied in one transaction.

Payment before or after applying: waiting for the payment would block slots of
customers who walk away and needs a reservation that expires.

## Decision

- `officeTransactionCreate` takes new entries and changes, applies all or nothing
  and creates one `PROCESSED` order with one price and one payment reference. It
  replaces `officeLateEntryCreate`, which was never released. The payment is a
  separate fact, recorded by `payment.record` (ADR 0004).
- Changes are order items with the existing action keys, the price of the event
  service and the previous value. No migration is needed.
- The request names the open cash desk of the device. `cashdesk.optional`
  (owner, event director, timing) may leave it out and may waive the fee. Cash
  still needs an open cash desk for everybody.
- The race office and cash desk roles both can enter, change and collect. A
  separation of these duties is no longer possible with the built-in roles.
- The desk follows the entry window. This reverses the rule of ADR 0026 that the
  desk enters after the deadline: the organizer moves the deadline instead.
- A `StartList` class is *pending* while the data source is OFeed or ORIS
  (OFeed draws both), no start list
  revision is published or locked, and the class has neither vacant slots nor a
  competitor with a start time. Entries into it take no start time and count
  against the class limit only. A class without a limit is unlimited, no longer
  full; `unlimited` in the entry availability says so. The rule is shared by the desk and the public
  form. Other data sources bring the start list themselves, so nothing changes
  for them.

## Consequences

- An unpaid order can exist after its competitors are entered; the desk lists it.
- An order received before the draw and processed after it needs a start time
  first.
- The desk cannot enter anybody offline (as in ADR 0026); payments still work.
- Existing members with the roles race office and cash desk gain permissions at
  once.

## References

- [ADR 0020](0020-offline-operation-journal.md)
- [ADR 0022](0022-event-data-source.md)
- [ADR 0025](0025-start-list-publication.md)
