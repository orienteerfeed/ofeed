# Race office desk

- Status: implemented (not yet run signed in against the real API)
- Issue: pending
- Owner: pending
- Related ADRs: [0029](../architecture/adr/0029-race-office-transactions.md),
  [0026](../architecture/adr/0026-race-office-corrections.md),
  [0004](../architecture/adr/0004-entry-payment-ledger.md),
  [0020](../architecture/adr/0020-offline-operation-journal.md),
  [0022](../architecture/adr/0022-event-data-source.md)
- Related specs: [Event management MVP](event-management-mvp.md) (A6.1, A6.3),
  [Entry payments](entry-payments.md),
  [Entry price adjustment](entry-price-adjustment.md),
  [Start slot integrity](start-slot-integrity.md)

## Goal and non-goals

The race office (`/events/{eventId}/manage/office`) handles everything a competitor
needs at the desk: enter somebody, change an entry, process an entry from the
application, collect the fee and return money. It works like a point of sale
(modelled on `ofeed-desk`): the cash desk opens first, everything one customer
wants goes into one transaction, and the transaction is paid at once.

Non-goals: marking competitors as present (removed on 2026-12-16 at the
maintainer's request), start workstation and start check (O Checklist, A6.2), relay and
team entries, cancelling a processed entry, promo codes and free price
adjustments at the desk, refunds through a bank or a payment provider,
accounting documents, rental card returns.

## Current behavior and proposed behavior

Before: the office is a search page with dialogs. One late entry is one order,
other changes than the card happen elsewhere, entries from the application are
approved in "Manage entries" by the owner only, and nothing depends on an open
cash desk. Before the draw nobody can be entered into a class with a start list.

After: the operator opens the cash desk and sees the orders waiting for approval
and everybody entered. A family comes: two new entries and one class change go
into one transaction, the screen shows one QR code for the whole amount, or the
operator takes cash and reads the change to return. A director returns 350 CZK
for an ill competitor: the drawer expects 350 CZK less and the order owes nothing.

## Acceptance criteria

Access

- [x] AC-20 The roles race office and cash desk see only "Open the cash desk"
      until this device has an open cash desk. The server refuses their
      transactions without one (`CASHDESK_NOT_OPEN`). Both roles can enter,
      change, collect and close.
- [x] AC-21 The owner, the event director and timing (`cashdesk.optional`) work
      without an open cash desk, but never with cash: the fee is waived or paid by
      QR. They may open a cash desk and then take cash like the others.

Screen

- [x] AC-22 The left panel shows the orders from the application waiting for
      approval and everybody entered, both filtered by one search field.
- [x] AC-23 Quick actions offer the classes used last on this workstation; one
      click opens the entry form with the class and its first free start time.
      The browser stores class ids only.
- [x] AC-24 A waiting order can be approved and processed or rejected, and a
      rental card assigned to it (`entries.update`).
- [x] AC-25 Unpaid and last transactions are listed and can be paid later.

Transaction

- [x] AC-01 One transaction holds up to 50 new entries and 50 changed
      competitors. The order is `PROCESSED`, the competitors exist or are
      changed, the changelog names the operator with origin `OFFICE`. All of it
      applies or nothing does. The server computes the fees like for an online
      entry, including surcharge, registration discounts and card rental.
- [x] AC-02 Entry window, class capacity, age limits and start slots hold as for
      online entries. A class without a limit takes everybody; with a start list
      its vacant start times are the limit. Outside the window the form is locked
      and says why.
- [x] AC-26 Changes are the enabled services of the event (card, name, class,
      start time) with their prices and do not depend on the entry window. The
      class and the start time change only before the start.
- [x] AC-27 Until OFeed draws a class with a start list, entries into it need no
      start time and no card and only the class limit counts, if there is one;
      the public form follows the same rule. It holds for the data sources OFeed
      and ORIS, which OFeed draws. With another data source a class without a
      start list takes nobody. With a start list one of its free start times is needed.
- [x] AC-28 The contact (name, e-mail) is optional. With an e-mail the contact
      gets the usual confirmation.
- [x] AC-29 After saving, the QR code of the whole amount shows at once when the
      event offers QR payments. Cash shows the change to return. The operator
      confirms the payment or leaves the transaction unpaid.
- [x] AC-03 Refused with a code and without any write: card held by another
      competitor (`CARD_TAKEN`), registration already in the event
      (`COMPETITOR_ALREADY_ENTERED`), rental card not available
      (`RENTAL_CARD_UNAVAILABLE`), start time gone (`SLOT_TAKEN`).
- [x] AC-30 The entry form names who already has the registration (entered, in
      a waiting order or in this transaction) or the card, and does not add the
      entry. A card of a waiting order and the same name, unless the registration
      or the year of birth differs, need a confirmation. The paid card change
      refuses a held card; the free one and a waiting order only show it.
- [x] AC-31 A rented card is chosen from the free rental cards. A class change
      checks the age limit of the new class before it is added.
- [x] AC-32 Clearing the transaction or leaving the page with items in it asks
      first.
- [x] AC-04 Repeating the request with the same `requestId` returns the first
      result and creates nothing.

Refunds

- [x] AC-08 With `payments.refund` money is returned in cash (open cash desk in
      the entry currency) or by transfer, with a reason, up to the amount
      received. More is a conflict and writes nothing.
- [x] AC-09 "Return the fee" lowers the order price by the returned amount, so
      the order owes nothing; an overpayment is returned first without touching
      the price. "Correct a receipt" keeps the price, so the amount is due again.
- [x] AC-13 A cash desk operator (`payments.refund.limited`) returns money up to
      the limit of the event per entry. All earlier refunds of the entry count,
      so splitting does not help. Without a limit, or in another currency than
      the event's, the operator returns nothing. The server checks it again.
- [x] AC-14 The limit is set in the event settings (tab "Team") by somebody with
      `payments.refund`; the change is in the audit log.
- [x] AC-10 The cash desk balance, closing, insights, reports and the settlement
      count the refund as a negative receipt.

Common

- [x] AC-11 The search also finds bib numbers and clubs.
- [x] AC-12 Actions without permission are disabled; the server checks again.
      All texts exist in en, cs, de, es, fr and sv.

## Edge cases

- **No contact.** A desk entry stores the competitor as the contact and an empty
  contact e-mail; no e-mail is sent. The organizer who entered it is recorded as
  the operator, not as the buyer.
- **No registration number.** The birth year is required, as online.
- **Card number is required** with a start list, also for a rental card: the desk
  holds it.
- **Order received before the draw, processed after it.** Its entry has no start
  time, so processing is refused until a free start time is chosen in "Manage
  entries"; the desk says so.
- **Cash desk opened offline.** The transaction waits for the synchronization of
  the opening; the server answers `CASHDESK_NOT_OPEN` until then.
- **Neither QR nor an open cash desk.** Only a waived fee is possible
  (`PAYMENT_UNAVAILABLE`).
- **Card change offline or without the paid service.** The free card change
  through the offline journal stays available.
- **Same card or registration twice in one transaction** is refused.
- **Two desks take the same slot or card.** Writes serialize on the event; the
  second one is refused.
- **Lost response.** The client keeps its `requestId` until the form changes.
- **Entry marked paid without receipts** has nothing to return; the refund is
  refused.
- **Session with a refused payment or refund.** The device counts it, the server
  has no receipt. Closing counts commands refused for good as arrived, so the
  session can close; the expected balance holds only real receipts.
- **Limit lowered after a refund was recorded offline.** The limit at the time of
  the synchronization counts; the command is refused and shown as rejected.
- **Refund larger than the drawer** is allowed with a warning: the operator may
  have added money.
- **Refund of an imported bank payment** is a separate negative receipt; the bank
  transaction stays matched.
- **Event with another data source.** Desk entries stay allowed as manual edits
  (ADR 0022); the source software must take them from the changelog.

## API and data changes

Migration `20261216120000_cashdesk_refund_limit`: nullable
`Event.cashdeskRefundLimit` DECIMAL(10,2) in the event currency.

- GraphQL mutation `officeTransactionCreate(input)`: online only, because the
  offline journal must not hold names. Entries need `entries.create`, changes
  `competitors.update`, a waived fee `cashdesk.optional`.
- GraphQL queries `officeCompetitors(eventId)` (needs `competitors.read`),
  `officeOrders(eventId)` and `officeQrPayment(eventId, entryId)` (need
  `payments.read`). They leave out the contact e-mail.
- `entryOrderStatusUpdate`, `entryOrderProcess` and the rental card assignment
  also accept `entries.update` of the event team.
- Entry availability: `classes[].startTimeRequired`.
- Event permission `cashdesk.optional`. `EVENT_OFFICE` gains `payments.collect`
  and `cashdesk.close`; `CASHDESK_OPERATOR` gains `entries.create`,
  `entries.update`, `competitors.update` and `competitors.cards.assign`.
- GraphQL query `eventCashdeskSettings(eventId)` (needs `payments.read`) and
  mutation `setEventCashdeskRefundLimit(eventId, refundLimitMinor)` (needs
  `payments.refund`; null allows nothing).
- Offline command `payment.compensate` `{ entryId, kind: REFUND | CORRECTION, method,
  amountMinor, currency, reason, paidAtMs, cashdeskSessionClientId }`.
- `GET …/office/search`: competitors gain `startTime` and `bibNumber`.
  Entries gain `refundedMinor`.
- `GET …/payments` can return a negative `amount` (a refund). Clients that sum
  receipts stay correct; clients that show "received" should check the sign.

Personal data: desk entries are stored like online entries, with less contact
data; the unfinished transaction lives only in the memory of the page. The refund reason is free text
in the journal and, for a returned fee, on the order; the form asks not to write
health details. Retention follows the event data.

## Test plan

- Shared/event-core: payload schemas.
- Server unit: transaction, start list rule, lists, refund, search,
  cash desk totals.
- Server integration on a disposable MariaDB: transaction with a slot, replay,
  refund with price change, closing
  (`RACE_OFFICE_TEST_DATABASE_URL`, see [testing](../dev/testing.md)).
- Client: forms, payloads, permissions; Playwright with a mocked API.
- Postman folder `11h - Race office desk`.

## Rollout and open questions

- Decided 2026-12-16: the office opens the cash desk first; the owner and the
  director need not, but take no cash without it. Timing gets the same exception,
  because it already changes cards in the office.
- Decided 2026-12-16: cash desk operators may return small amounts; the organizer
  sets the limit per event, existing events start without one.
- The payer is not notified about a refund.
