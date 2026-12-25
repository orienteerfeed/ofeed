# Event management MVP

- Status: in progress
- Ledger: [2026-12-12 plan](../plans/2026-12-12-event-management-mvp.md)
- ADRs: [0018](../architecture/adr/0018-event-core-and-versioned-rulesets.md)
- Issue: none (local implementation by owner instruction)

## Goal

A prepared organizer runs a standard individual orienteering competition in
OFeed — preparation, start lists, race office, SPORTident readout, results,
payments and printing — also when the internet or the OFeed cloud is not
reachable, while existing external-timing workflows (QuickEvent, MeOS, IOF XML,
O Checklist) keep working unchanged.

## Completion rules

A sub-capability counts only when implementation, integration, authorization,
persistence, required offline behavior, UI (where applicable), error handling,
passing automated tests and documentation exist, and limitations are listed.
Weights below are fixed; they are not adjusted after implementation.

## Weighted sub-capabilities

Each area weight (brief §34) is split evenly across its listed items unless a
share is given.

### A1 Organizer UI and UX (8)

1. Organizer area with workspace/organization switcher and role-aware navigation.
2. Event workspace navigation (Overview, Preparation, Race office, Administration) hiding modules without permission.
3. Persistent connectivity/sync indicator on every organizer page (text + icon, not color only).
4. Czech and English strings for all new screens; keyboard-operable tables and dialogs.

### A2 Organizations, legal details and RBAC (12)

1. `OrganizerOrganization` CRUD with legal/financial details; personal events still work.
2. Members, invitations, organization roles (Owner, Administrator, Event Manager, Finance Manager, Member); last owner cannot leave.
3. ARES lookup with preview and explicit confirmation (reuses ADR 0016 adapter).
4. Bank accounts (IBAN/BIC validated, manual entry).
5. Event ownership (the `OWNER` member is the only source, backfilled from the historical creator `createdById`, see ADR 0034), staff roles, ownership transfer, audited.
6. Central permission registry and evaluator, default deny, used by GraphQL/REST adapters for new operations and by `authz.ts` for existing owner checks.
7. Cross-tenant isolation tests.

### A3 Integrations and synchronization (12)

1. Provider registry with capability discovery (ORIS, Eventor, IOF XML, QuickEvent, MeOS, O Checklist, ARES).
2. External identity mapping and source provenance per synchronized record.
3. Sync planner: four modes, dry run, three-way field comparison, conflicts, archival guard against incomplete responses.
4. Transactional apply with history.
5. ORIS provider for event, classes, competitors (fixture-tested).
6. Eventor provider on the same interface (fixture-tested; no credentials available).

   Implemented ([ADR 0021](../architecture/adr/0021-external-sync-identity-and-planner.md)):
   - Planner `planExternalSync` in `@repo/event-core` (`external-sync/`): modes
     `CREATE_ONLY`, `CREATE_AND_UPDATE`, `CREATE_AND_ARCHIVE`, `FULL`;
     matching by external id only; three-way field comparison against the
     stored baseline; conflicts resolved per field (`LOCAL`/`INCOMING`);
     archival blocked after an incomplete or empty response and for
     protected records. Idempotency is property-tested.
   - Identity links `ExternalRecordLink` (event, provider, entity, external
     id ↔ local id, baseline, archivedAt); history `ExternalSyncRun`.
     `Competitor.externalId` (IOF XML/MeOS) is not touched.
   - ORIS is the source of the event data (`getEvent` + `getEventEntries`):
     - event (`EVENT`): name, organizer (`Org1`), place, GPS, ranking and
       ranking coefficient, start date and time (`Date` + `StartTime` in the
       event time zone);
     - classes (`CLASS`): name, length (`Distance` km → m), climb, controls,
       fee, age range (`ClassDefinition`), gender. Matched by link, ORIS id in
       `Class.externalId` or exact name; missing classes are created, classes
       are never archived. ORIS placeholders (`0`, `0.00`, `AgeTo 99`) count
       as empty;
     - competitors (`COMPETITOR`): first name, last name, registration, SI
       card, class, licence, nationality (ISO alpha-3) and club. The club is
       resolved through the ORIS club directory (`ClubID`), falling back to
       the registration prefix, and stored as an event organisation by
       abbreviation;
     - an entry is reported as `CLASS_NOT_FOUND` only if its class is missing
       in ORIS itself. Any record that fails validation rejects the whole
       response.
   - First link: empty local fields (and column defaults `ranking = false`,
     `sex = B`) are filled from ORIS; filled values that differ become
     conflicts. Resolutions carry the entity (`EVENT`, `CLASS`, `COMPETITOR`).
   - REST (`event.integrations.manage`): `POST /external-sync/events/{id}/preview`
     (dry run with `planHash`), `POST …/apply` (re-fetch and re-plan in one
     transaction under an event row lock; `409 PLAN_CHANGED` with the new
     preview when anything changed), `GET …/runs` (history).
   - Archive = competitor status `DidNotEnter` plus `archivedAt`; protected:
     payments, start time, readouts, punches, result decisions, a result
     status. A returning entry is restored only if the status is still
     `DidNotEnter`. Changes go to the competitor protocol with origin `IT`.
   - UI: event settings tab "ORIS sync" (only for an ORIS-linked event and
     `event.integrations.manage`): mode choice (default full sync), preview
     counts, event detail changes, new and changed classes, conflicts of all
     entity types decided per field or all at once ("Take everything from
     ORIS"; each decision re-runs the preview),
     creates/updates/cancellations/protected records,
     confirmation dialog and import history. A refused apply shows the
     reason and reloads the preview.
   - Not yet: Eventor provider, requested start, ORIS entry fees/services,
     courses and controls. ORIS response fields come from an observed
     response because the ORIS documentation lists none; tests use synthetic
     fixtures.

### A4 Event preparation, regulations, start drawing (13)

1. Versioned rulesets with traceability (CZ Rules 2026, Directive A 2026, SŘ 2026 profiles).
2. Three draw methods with seeded deterministic PRNG.
3. Slot allocator: corridors, class intervals, windows, reserved/vacant slots, fixed assignments, shared-course gap.
4. Independent validator reused for manual edits; infeasible input returns structured violations.
5. Start list revisions: DRAFT → VALIDATED → PUBLISHED → LOCKED → SUPERSEDED with reproducibility metadata.
6. Late entry insertion without redraw.
7. Start list planning UI (timeline + keyboard-accessible table).
8. Classes, courses, controls management reuses existing modules; control code validation by ruleset.

### A5 Offline persistence, sync and minimal Edge (16)

1. Versioned command envelope and command catalog.
2. Browser durable journal (IndexedDB) with atomic journal + projection write; persistent storage request; quota failure surfaced.
3. Event snapshot download, verification and offline readiness checklist.
4. Server command ingestion: idempotent by `commandId`, durable acknowledgements, original outcome on retry, aggregate version checks.
5. Pull cursor for incremental changes.
6. Retry with exponential backoff and jitter; rejected/conflicting commands kept in a resolution queue.
7. Offline authorization grants (event-scoped, time-limited, signed) validated on reconciliation.
8. Connectivity model separating network, API reachability, auth, local persistence and sync health.
9. Minimal Edge runtime (local API + shared journal) — see A9 for advanced parts.

### A6 Race office, cashdesk, reporting (9)

1. Registration desk: search by name/registration/card/bib/club, late entry, card assignment/replacement, rental cards. Marking competitors as present was removed on 2026-12-16 (maintainer decision).
2. Start workstation: corridor filter, clock, upcoming competitors, start confirmation, DNS.

   **Deferred (maintainer decision, 2026-12-14).** The start is run with O
   Checklist (start check: DNS, card changes, late starts; it already reports
   to OFeed through the existing upload and live-status integration) and a
   start clock app on Android (Google Play) showing GPS time. OFeed does not
   implement the start workstation now; `start.record`
   stays defined in event-core without server handlers or UI.

   Requirement for the later implementation: the start workstation uses
   **GPS time** as its time base, so its clock, start minutes and recorded
   start times agree with the start clock app and with SPORTident units
   synchronized to the same reference. The browser or device system clock
   must not be the time base.
   - Recorded start times keep their time source (GPS vs. other) in the
     evidence so results can tell them apart.
   - When GPS time is unavailable, the workstation shows that state
     prominently and does not silently fall back to the system clock.
   - Open question: how a web client obtains GPS time. Browser APIs do not
     reliably expose GPS time: `GeolocationPosition.timestamp` is not
     guaranteed to come from the GPS receiver. Candidates to evaluate: an
     NMEA GPS receiver over Web Serial, the minimal Edge (A9/T16) reading a
     GPS receiver, or a measured offset against a GPS-disciplined source.
     Not verified; no hardware tested.
3. Cashdesk: sessions, cash payments in minor units, compensating corrections, closing report.

   Implemented in the race office (`/events/{id}/office`, staff guard):
   - Search (`GET /operations/events/{id}/office/search?q&limit`, needs
     `competitors.read`; entries with received/outstanding minor units only
     with `payments.read`; no contact e-mail or payer details). Online only.
   - Card change: `card.assign` with origin `OFFICE`, aggregate = transponder.
     The server rejects a card held by another competitor as a conflict.
   - Cashdesk: one open session per browser, kept in `localStorage`
     (`ofeed:cashdesk:<eventId>`, session id, open command id and receipts by
     entry id and payment reference, no names). Open, `payment.record` (CASH
     needs a session in the entry currency; QR joins the session when the
     currency matches, otherwise stands alone) and close are journaled
     commands. Payments and close depend on the open command only (32
     dependency cap); close carries `paymentCount`, so the server waits for
     every receipt before computing the expected balance.
   - Session overview from `GET /operations/events/{id}/cashdesk-sessions`.
   - Edge cases: no event currency blocks opening; amounts parsed as digit
     strings (max 2 decimals), never floats; a failed journal write leaves no
     local session; known missing permissions disable actions, unknown access
     (offline) leaves them to the server and offline grants.
   - Late entry and compensating corrections (refunds):
     [race office desk](race-office-desk.md). Start workstation deferred (A6.2).
4. Reports: start lists (class/club/corridor), results, splits, receipts, outstanding payments, competitors possibly on course, cash desk closing; browser print + CSV ([spec](event-print-reports.md)).

### A7 Native timing, SPORTident, results (10)

1. Hardware-independent observation model (namespaced transponder ids, raw evidence, precision).
2. SPORTident frame codec, CRC, card detection and readout for SI5/6/8/9/10/11/SIAC.
3. Device simulator and protocol fixtures.
4. Web Serial transport in the readout workstation (`/events/{id}/readout`):
   connect a USB station or the simulator, read cards, record each readout in
   the offline journal (`timing.readout.record`), show local and server
   readouts, assign unknown/ambiguous readouts (`readout.assign`). Server view:
   `GET /rest/v1/operations/events/{id}/readouts` (`results.read`, no raw
   evidence).
5. Course evaluation: ordered, repeated controls, free order, variants; missing/wrong order/extra/duplicate punches.
6. Result calculation in integer milliseconds, ruleset precision, ties, statuses, late start policy.
7. Unknown card resolution queue; readouts never discarded.
8. Referee corrections as separate records; raw observations immutable.

### A8–A10 (20) — outside the MVP

Relays, multi-stage, qualification/finals, ranking draws, advanced Desk/Edge
(native printing, silent ESC/POS, pairing UI), map editing, EMIT/RFID hardware.
Extension points only.

## Edge cases

- Same seed, input and versions must reproduce a start list exactly.
- Infeasible start configuration returns violations; the engine never loops unbounded.
- Repeated identical import produces zero changes.
- A lost acknowledgement followed by retry returns the original outcome.
- Readouts for unknown cards stay in the resolution queue.
- Midnight rollover of SI 12-hour times is resolved against the zero time.

## Test plan

- `@repo/event-core`: unit and property-based tests (fast-check) for drawing,
  validation, timing, SI codec and sync primitives.
- Server: Vitest for services/resolvers including cross-tenant authorization.
- Client: Vitest for journal, projections and workstation components.

## Known limitations

Listed per area in the ledger; hardware compatibility is unverified until
tested with physical stations.
