# Feature specifications

Write or update the feature spec before implementation and include it in the
same change as the code. A spec defines intent and acceptance criteria; the
[API sources](../api/README.md) define the executable contract.

- Copy [template.md](template.md) to `<feature>.md` using lowercase kebab-case.
- Link the GitHub Issue, relevant ADRs and dependencies.
- Record acceptance criteria, edge cases, API/data changes and a test plan.
- Mark whether behavior is proposed, implemented or partially implemented.
- After implementation, reconcile the spec with actual behavior and record any
  deliberate differences. Link an ADR for architecture changes.

## Current specs

- [Autonomous development](autonomous-development.md): agent permissions and worktrees.

- [Event data source](event-data-source.md): one system of record per event (OFeed, ORIS, QuickEvent, MeOS, IOF XML) enforced per import channel (ADR 0022).
- [Event creation wizard](event-creation-wizard.md): two-step creation with an explicit data source, guided setup per source and data source–driven settings.
- [Start list revisions](start-list-revisions.md): seeded draw, drafts with rule findings, publication into start times and vacant slots, and the lock (ADR 0025).
- [Race office desk](race-office-desk.md): point of sale of the race office: entries, changes, payments and refunds (ADR 0026, 0029).
- [Event management dashboard](event-overview.md): private zone of an event with side navigation, quick links, preparation checklist and timeline.
- [Event print reports](event-print-reports.md): organizer reports ("Sestavy") for the browser, paper and CSV: start lists, results, split times, possibly on course, outstanding payments, cash desk closing.
- [Readout result and split receipt](readout-result.md): a card readout sets status, times and splits like an IOF XML result list, keeps organizer statuses, and shows/prints the split receipt with places, losses and the reason of a fault, also directly on receipt printers.
- [Class management](class-management.md): creating, editing and deleting classes by hand with data source OFeed.
- [Courses and controls](course-management.md): editing courses, control codes, radio controls and alternative codes of replaced units with data source OFeed (ADR 0031).
- [OResults live upload](oresults-live-upload.md): optional automatic upload of the start list and live results of events timed in OFeed (ADR 0030).
- [IOF XML 3.0 export](iof-xml-export.md): start list, results, course data and entries as files valid against IOF.xsd, for ORIS and other software (ADR 0023).

- [Entry settlement PDF](entry-settlement-pdf.md): organizer/payer details and protected current PDF settlement with processed-email attachment.

- [System radio devices](system-radio-devices.md): reusable admin-managed YAROC/Meshtastic inventory and isolated event collection; issue #435.

- [User notifications](user-notifications.md): persistent owner inbox for new entry orders and received payments; issue #293.
- [Competitor favorites](competitor-favorites.md): guest/account selections, an event Favorites dialog and transactional spectator inbox updates; issue #293.
- [Registration follows](registration-follows.md): cross-event athlete identity, profile management, pause/resume and cancellation; issue #293.
- [Verified registrations in the profile](profile-registrations.md): read-only ORIS registrations and a verified identity status.

- [Live device status](live-device-status.md): private device telemetry and YAROC radio reception.

- [CI action runtimes](ci-action-runtimes.md): Node.js 24 validation actions and
  an explicit Ubuntu 24.04 runner.

- [GHCR image retention](ghcr-image-retention.md): weekly cleanup retaining the
  five newest images per application package.

- [External sign-in](external-sign-in.md): ORIS SSO and future OAuth providers with explicit or verified-email account linking.
- [Bank payment import](bank-payment-import.md): client-reported Fio payments matched to entry orders (G24).
- [Bank payment notifications](bank-payment-notifications.md): Expo push for matched and unmatched bank payments (G25).

- [Entry payment expiry](entry-payment-expiry.md): optional lifetime and automatic cancellation of unpaid received non-cash orders.

- [Anomaly analysis](anomaly-analysis.md): evidence-backed split and start checks; issue #164.

- [API rate-limit headroom](api-rate-limit-headroom.md): independent budgets for
  user work, uploads and session renewal.

- [QR bank account formats](qr-payment-bank-account-formats.md): Czech domestic
  account and IBAN input with canonical QR payment instructions; issue #601.

- [Payment reference prefix](entry-payment-reference-prefix.md): event-wide numeric prefixes for new entry-order payments.
- [Results background refresh](results-background-refresh.md): stable scroll and layout during live result updates.
- [Split duel](split-duel.md): side-by-side comparison of published leg times.
- [Cross-Class Duel](cross-class-duel.md): comparison of shared course legs across classes.

- [Start slot integrity](start-slot-integrity.md): exclusive StartList reservations and atomic vacancy exchange.

- [Create idempotency](create-idempotency.md): 24-hour REST create replay.

- [Event insights](event-insights.md): extensible insights catalog and received payments.

- [Entry payment records](entry-payments.md): auditable CASH/QR receipts and closing reports.
- [Punch ingestion](punch-ingestion.md): SRR/readout ledger and split projection.
- [Radio punch field-test fixes](radio-punch-field-fixes.md): MIP forwarding, radio punch list, MeOS device status and report labels.
- [Radio controls and live splits](radio-controls-live-splits.md): radio control settings, split columns and provisional ranking in results.

- [Entry checkout](entry-checkout.md): baseline of existing checkout behavior.

- [Registration fee discounts](registration-fee-discounts.md): registration patterns
  that discount entry fees and card rental.

## Historical designs

Existing [designs](../superpowers/specs/) remain at their original paths, with
[historical plans](../superpowers/plans/) linked separately. They are context,
not proof every planned step shipped. New specs go in this directory; when
superseding an old design, link both records and explain the changed behavior.

- [Session longevity](session-longevity.md): rotating device sessions and automatic browser renewal.

- [Entry promo codes](entry-promo-codes.md): event-scoped percentage codes, revocation and auditable order discounts.

- [Class deletion](class-deletion.md): delete one category and its dependent competition data.
- [Organization archive](organization-archive.md): owner-only archiving that keeps events and frees the slug and club verification.

- [Entry price adjustment](entry-price-adjustment.md): owner/admin signed order price correction for on-site orders.

- [Spectator reactions](spectator-reactions.md): eight reactions on result rows with live counts, organizer controls and a 7-day retention window (ADR 0035).
- [MCP integration](mcp-integration.md): AI connector over MCP with delegated OAuth, publication-aware tools, approvals in OFeed, distributed limits and administration.
