# 0026: Race office corrections: refunds as negative receipts

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Race office desk](../../specs/race-office-desk.md); issue pending
- Amends: [0004](0004-entry-payment-ledger.md) (refunds were left to a separate decision)

## Context

ADR 0004 keeps entry receipts immutable and derives the paid state from their
sum; refunds were left open. The race office has to return money and correct a
wrongly recorded receipt. It also has to enter somebody late.
`payment.compensate` is a defined command of the offline journal (ADR 0020)
without a handler.

## Considered options

Refunds:

1. Edit or delete the receipt: loses the record of money that changed hands.
2. A separate refund table: every sum (paid state, cash desk, insights, bank
   matching, reports, settlement) must learn to subtract it.
3. A negative receipt in the same ledger.

## Decision

- A refund is an `EntryPayment` with a negative amount, written only by
  `payment.compensate` (`payments.refund`). The REST receipt endpoint still
  accepts positive amounts only. The entry must hold at least the returned
  amount; the check and the write share the entry lock.
- The command says why: `REFUND` returns the fee and lowers the order price
  through the existing price adjustment, so nothing stays due; `CORRECTION`
  takes a wrong receipt back and leaves the price. The reason is in the journal
  and, for `REFUND`, in the price adjustment.
- A command definition can name a weaker `limitedPermission`. A cash desk
  operator holds `payments.refund.limited`; the handler then allows refunds up to
  `Event.cashdeskRefundLimit` per entry in total, under the entry lock. No limit
  means no refunds. Only `payments.refund` may change the limit.
- Competitors are not marked as present. The check-in (`competitor.checkIn`,
  `start.checkin`) was removed on 2026-12-16 at the maintainer's request.
- A late entry is an online GraphQL mutation, not a command: it carries names,
  which the journal must not hold. It stores its ids-only answer under the
  request id (ADR 0005) to be repeatable.
  [ADR 0029](0029-race-office-transactions.md) replaces it by a transaction.

## Consequences

- One nullable column for the limit; existing sums are right without changes.
- Readers of receipts can see negative amounts.
- A price adjustment has one reason. A refund appends to an earlier reason.
- A full refund does not cancel the entry or remove the competitor.

## References

- [ADR 0005](0005-create-idempotency.md)
- [ADR 0020](0020-offline-operation-journal.md)
- [Entry price adjustment](../../specs/entry-price-adjustment.md)
