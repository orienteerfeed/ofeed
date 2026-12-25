# Event management MVP — implementation ledger

- Branch: `feature/event-management-mvp` (local only; no GitHub issues/PRs per
  owner instruction of 2026-12-12)
- Started: 2026-12-12
- Scope source: owner brief "OFEED — Autonomous MVP Implementation" (sections 1–41)
- Status legend: `todo`, `wip`, `done` (implemented + integrated + tested),
  `partial` (implemented, gaps listed), `blocked`

## Baseline (2026-12-12, commit 47157c4)

| Check | Result |
| --- | --- |
| `pnpm type-check` | pass (5/5 tasks) |
| `pnpm test` | pass — server 1360 passed / 104 skipped, client 1429 passed / 3 skipped, commentator 36 passed |
| MySQL container | running (shared, port 3306) |

Discovery facts:

- Event authorization was owner-only via `Event.authorId`; since 2026-12-25 the
  `OWNER` membership is the only source (ADR 0034), plus platform `ADMIN`.
- `Organisation` = event-scoped competitor club snapshot. Organizer tenants
  must use a new name (`OrganizerOrganization`, see ADR 0018).
- Punch ledger (ADR 0003), entry payment ledger (ADR 0004), create idempotency
  (ADR 0005), device sessions (ADR 0006) and ARES lookup (ADR 0016) exist and
  are reused.
- `ofeed-desk` (sibling repo): `@repo/sportident` parser is a stub that throws;
  `@repo/domain` has an outbox with backoff and owner-only permission helper.
  No reusable SI decoding exists.

## Weighted scope (fixed before implementation, brief §34)

| Area | Weight | Status |
| --- | ---: | --- |
| A1 Organizer UI and UX | 8 | todo |
| A2 Organizations, legal details, RBAC | 12 | todo |
| A3 Integrations and synchronization | 12 | todo |
| A4 Event preparation, regulations, start drawing | 13 | wip |
| A5 Offline persistence, sync, minimal Edge | 16 | todo |
| A6 Race office, cashdesk, reporting | 9 | todo |
| A7 Native timing, SPORTident, results | 10 | todo |
| A8 Advanced competition workflows | 7 | out of MVP |
| A9 Advanced Desk/Edge/peripherals | 6 | out of MVP |
| A10 Map editing, other hardware | 7 | out of MVP |

Sub-capability acceptance criteria live in
[docs/specs/event-management-mvp.md](../specs/event-management-mvp.md).

## Tasks

| ID | Pri | Depends | Task | Status | Files | Tests |
| --- | --- | --- | --- | --- | --- | --- |
| T00 | P0 | – | Baseline + discovery | done | this file | baseline above |
| T01 | P0 | – | `@repo/event-core` package + rules engine (CZ 2026, SŘ 2026) | done | packages/event-core/src/rules | rules/*.test.ts |
| T02 | P0 | T01 | Start draw engine (3 methods, allocator, validator, seed) | done | packages/event-core/src/startlist | startlist/*.test.ts (76) |
| T03 | P0 | T01 | Timing/result engine (course matching, status, ranking, splits, precision s/0.1 s/0.01 s) | done | packages/event-core/src/timing | timing/*.test.ts |
| T04 | P0 | – | SPORTident codec + simulator (hardware unverified) | done | packages/event-core/src/sportident | sportident/*.test.ts |
| T05 | P0 | – | Permission registry + role matrix | done | packages/event-core/src/permissions | permissions/*.test.ts |
| T06 | P0 | T05 | Organizations, members, event members, RBAC enforcement (Prisma + services + GraphQL) | done; migration not applied to shared DB | apps/server/src/modules/organizer | organizer/__tests__ |
| T07 | P0 | – | Offline command envelope, journal, sync protocol (core) | done | packages/event-core/src/sync | sync/*.test.ts |
| T08 | P0 | T07 | Server command ingestion + cursors + acks + offline grants | done (7 command types; others NOT_SUPPORTED) | apps/server/src/modules/operations | operations/__tests__ (25), Postman 11c |
| T09 | P0 | T07 | Browser IndexedDB journal + projections + status indicator | done | apps/client | journal/sync/indicator tests (17); projections deferred to T12/T13 consumers |
| T10 | P1 | T06 | Organizer UI shell, workspace switcher, org screens | done | apps/client (agent, merged) | 8 new test files; mocked Apollo only, no live API run |
| T11 | P1 | T02,T08 | Start list UI + persistence (revisions, publish, lock) | done | event-core, packages/shared, apps/server/src/modules/start-list, apps/client/src/pages/Event/StartList | Server + GraphQL done (spec start-list-revisions, ADR 0025): service 32, integration 5 on disposable MariaDB (3 004 competitors published within the 30 s transaction limit), Postman 11f not run. Several starts, corridor limit, skipped classes, overview by interval/class with print (AC-11 to AC-14, ADR 0027): event-core 450, server, client unit tests; Playwright not yet extended. Organizer page (AC-10): client 22, e2e 4 with a mocked API; no signed-in run against the real API |
| T12 | P1 | T03,T04,T09 | Readout workstation (Web Serial + simulator) | done | event-core, apps/client, apps/server | reader 9, client 20, server 5 tests; no hardware run. Readout result + split receipt (spec readout-result): readout sets status/times/splits, keeps organizer statuses, publishes class results; receipt panel with optional printing; readout removal `readout.void` (ADR 0024, migration 20261215100000_card_readout_void). READOUT-source punches use the same evaluation (`evaluateCardPunches`, integration suite not run) |
| T13 | P1 | T09 | Registration desk, start workstation, cashdesk | done | packages/shared, apps/server, apps/client | Race office search, card change, cashdesk open/payment/close + session overview; late entry and refunds, marking as present removed again (spec race-office-desk, ADR 0026); refund limit for cash desk operators per event, migration `20261216120000_cashdesk_refund_limit` applied to the shared DB (2026-12-16, maintainer approval): server unit tests, integration 5 on disposable MariaDB, client page 17 and settings card 3, e2e 5 with a mocked API, Postman 11h not run; no signed-in run against the real API. Desk rebuilt as a POS with transactions, entries before the draw and optional cash desk for the owner and director (ADR 0029, 2026-12-16): client page 36, duplicate checks 6, e2e 8 with a mocked API; integration suite not run again. Start workstation deferred by the maintainer (O Checklist + Android start clock app in use; future implementation must use GPS time, spec A6.2) |
| T17 | P1 | T10 | Private zone layout and dashboard (checklist, timeline) | done | apps/server/src/modules/event-overview, apps/client | Spec event-overview; server 8, client 10, e2e with a mocked API at 1440 and 390 px; no signed-in run against the real API, Postman 11i not run; the start list step and page refuse the draw when another application made the start list (`START_LIST_EXTERNAL`) |
| T14 | P1 | – | External sync planner (3-way merge, 4 modes) + ORIS provider | partial | event-core, apps/server, apps/client | planner 17 (incl. property), server 20 (provider 6, service 11, routes 3), client 8 (sync tab 7, settings tab gating 1), Postman 11d. ORIS as source of truth: event details, classes (create/update) and clubs/nationality are synchronized too. Migration `20261214120000_external_sync_links` applied to the shared DB (2026-12-14, maintainer approval); `20261214140000_external_sync_event_entity` (enum value `EVENT`) applied too (2026-12-14, maintainer approval). Live parse of ORIS events 2077 (25 classes, 222 entries) and 10418 (4 classes, 34 entries, all with clubs) OK; no signed-in browser run. Not done: Eventor provider |
| T15 | P2 | T13 | Reports (start lists, results, splits, receipts) | partial | event-core, apps/server, apps/client | IOF XML 3.0 export (StartList, ResultList, CourseData, EntryList; ADR 0023, spec iof-xml-export): event-core 12 (XSD-validated), server 16 (XSD-validated), client 4, Postman 06. Print reports "Sestavy" (spec event-print-reports): start lists, results, splits, possibly on course, outstanding payments, cash desk closing; server 14, client 19, e2e 3 with a mocked API incl. print media, Postman 11g not run. Not done: team and relay results, upload of a real export to ORIS |
| T16 | P2 | T08 | Minimal Edge runtime | todo | | |

## Decisions

- ADR 0018: domain core package and versioned rulesets.
- Timing precision (user request 2026-12-12): events select SECONDS, TENTHS or
  HUNDREDTHS (`Event.timingPrecision`). Evidence stays in integer ms; the
  engine truncates the duration (not the instants) and ranks on truncated
  times. Rulesets list allowed precisions: CZ OB 2026 whole seconds only
  (21.9), recreational all three. A disallowed precision is rejected, never
  silently replaced. SI card evidence is whole seconds, so finer precision
  with SI-only evidence raises `EVIDENCE_PRECISION_TOO_COARSE`.
- ADR 0019 (organizer tenancy/RBAC) and ADR 0020 (offline journal) written;
  sync transport is REST under `/rest/v1/operations` (Edge/Desk consumers).
- Offline grant signature: HMAC with a purpose-separated key derived from
  `JWT_TOKEN_SECRET_KEY` (same pattern as entry access tokens); no new env var.
- `@repo/event-core` is type-checked from source by consumers with
  `strictNullChecks` off (server); `tsconfig.compat.json` guards that.
- Browser journal (T09): one IndexedDB database `ofeed-offline` per browser
  profile with its own journal device id (`web-<uuid>`), so wiped storage starts
  a new device sequence instead of reusing numbers the server holds. A command
  is accepted only after its IndexedDB transaction committed. The sync engine
  sends one command per aggregate per round, so a CONFLICT blocks later
  commands of that aggregate; `DEPENDENCY_MISSING` is retried, not final. Tabs
  coordinate through Web Locks when available. GDPR: the journal holds event
  operation payloads (card numbers, competitor ids) on the device; acknowledged
  commands are pruned after they were pulled back, rejected/conflicting ones
  stay until resolved. Retention for the local change copy is still open.
- Readout workstation (T12): `SiReader` lives in event-core (pure, tested with
  the simulator); the browser only adds Web Serial. SI times are resolved with
  `resolveHalfDayTime` around `Event.date` in the event IANA time zone. The
  content hash is SHA-256 of `readoutKey` (card number + raw times + punches),
  so re-reads deduplicate server-side while evidence stays append-only.
- T10 notes: invitation links carry the token as a path segment (as email
  verification does), so it can appear in access logs; a URL fragment would
  avoid that. Organizer GraphQL errors were masked as
  "Unexpected error."; fixed globally in `maskGraphQLError` for typed domain
  errors.
- `Event.hundredthPrecision` removed (2026-12-14, migration
  `20261214000000_consolidate_timing_precision`, backfills `HUNDREDTHS`);
  `timingPrecision` is the single setting. Public REST keeps a derived
  deprecated `hundredthPrecision` for existing consumers.
- Event data source (ADR 0022, 2026-12-15): one system of record per event.
  Migration `20261214160000_event_data_source` applied to the shared DB
  (2026-12-15, maintainer approval). The ORIS sync runs only for source ORIS;
  only deleting all event data unlocks a source change. Phase 2 done: ORIS
  entries are linked to existing competitors instead of created, manual
  `externalId` writes are checked, the ids QuickEvent and MeOS send are
  documented in `docs/architecture/integrations.md`.

## Open questions / blockers

- No physical SPORTident hardware is available to this session: hardware
  compatibility will be reported as unverified.
- ORIS/Eventor credentials are not available: provider tests use recorded
  fixtures shaped by public API documentation only.

## Next action

Run the start list page and the print reports signed in against the real API
(draw, edit, publish, lock; print on paper). Do the same for the race office:
a transaction before and after the draw, QR and cash payment, refund and closing
the cash desk.

Verify ORIS sync, the data source settings and the IOF XML export in a
signed-in browser (set source ORIS first; upload an exported result list to
ORIS); run the Postman folders `11e` to `11h` with Newman (the
`DATA_SOURCE_MISMATCH` and `EXTERNAL_ID_*` refusals need an event without
imported data and stay covered by unit tests);
Readout with a real BSM station, Reader BT and receipt printer; Eventor provider (T14); then T16
minimal Edge. Start workstation deferred (A6.2).
