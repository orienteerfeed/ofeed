# Event creation wizard and guided setup

- Status: implemented
- Issue: pending
- Owner: pending
- Related ADRs: [0022](../architecture/adr/0022-event-data-source.md),
  [0005](../architecture/adr/0005-create-idempotency.md),
  [0030](../architecture/adr/0030-live-results-integrations.md)
- Related specs: [Event data source](event-data-source.md),
  [Event management dashboard](event-overview.md),
  [Create idempotency](create-idempotency.md)

## Goal and non-goals

First-time organizers create an event and only later discover the data source
(system of record), hidden in the settings. They do not know which system owns
the competition data, what stays available in OFeed, or how QuickEvent and
MeOS connect. The goal is to choose the source while creating the event, to
explain it in plain language, and to drive the administration from it.

Non-goals: changing the channel matrix of ADR 0022 (only the QuickEvent
upload origin is narrowed), a live connection heartbeat, persisting refused
transfers, changing the 7-day event password expiry.

## Current behavior and proposed behavior

Before: "Create event" was one form; the source stayed unset until someone
opened Settings → Data source (8th tab). The QuickEvent and MeOS connection
details were in General › Integrations. Files offered start list and result
uploads for every source, and a signed-in user could upload a start list to a
QuickEvent event.

After:

1. "Create event" has two steps: the existing general form, then "Where will
   the competition data be managed?" with OFeed, ORIS, QuickEvent, MeOS and
   other IOF XML software. Nothing is preselected; ORIS needs the ORIS event
   linked in step 1. The chosen option explains what it means.
2. The event and its source are stored in one transaction. The overview opens
   with "Your event has been created" and offers the guided setup.
3. The guided setup (`/events/{id}/manage/setup`) orders the overview tasks
   for the source. Completion is derived from the event's data; nothing is
   stored, and leaving and opening it again resumes at the first open step.
4. Settings: General, Data source, Files, Classes, Courses, Timing, Devices,
   Services, Synchronization, Integrations, Team. The Data source tab holds
   the choice, the connection instructions and the connection status.
5. QuickEvent start lists and results are accepted only through the
   QuickEvent integration (event id + event password), not from a signed-in
   user.

## Acceptance criteria

- [x] AC-01: creation has two steps with an accessible step indicator
      (`aria-current="step"`, a polite live region, focus on the step
      heading); Back keeps the entered values and the image.
- [x] AC-02: the source must be chosen explicitly; importing details from
      ORIS or Eventor never chooses it. ORIS is disabled with an explanation
      and a way back when step 1 has no ORIS link.
- [x] AC-03: `POST /rest/v1/events` accepts optional `dataSource`; the event
      and the source (ORIS link check, audit `event.data_source`) are written
      in one transaction. An invalid source or ORIS without a link returns
      `422` and creates nothing.
- [x] AC-04: with an `Idempotency-Key` header a retried create replays the
      stored response instead of creating a second event; the same key with a
      different body returns `409`. Keys are scoped per user. The wizard uses
      one key per session and disables the submit while it runs.
- [x] AC-05: an image upload failure after the create keeps the event and
      shows a warning; the image can be added in the settings.
- [x] AC-06: after the create the overview shows an inline panel (not a
      modal) with "Continue with guided setup" and "Go to event
      administration".
- [x] AC-07: the guided setup lists the steps for the source, links each to
      the page where it is done (only when the user can open it) and marks
      steps that wait for the data source.
- [x] AC-08: the overview checklist shows the next action, can be hidden and
      restored per event (browser preference) and never marks a task that
      waits for external data as overdue.
- [x] AC-09: new tasks `CONNECTION` (QuickEvent, MeOS, IOF XML; done when a
      valid event password exists and, for MeOS, the competition id),
      `ORIS_SYNC` (done after an applied synchronization) and
      `FIRST_TRANSFER` (waits for the first start list or result).
- [x] AC-10: the Data source tab comes right after General; tab ids and
      `?tab=` deep links are unchanged. Staff without General land on it.
- [x] AC-11: the QuickEvent and MeOS instructions show the API URL, event id
      and MOP/MIP URLs; the event password only to the owner and
      administrators, others are told to ask the owner. A missing or expired
      password shows the password form; one that expires within two days
      shows a warning.
- [x] AC-12: the connection status (`eventSourceConnection`) shows
      credentials, the last received transfer and counts. It never claims a
      live connection; no data yet is not an error.
- [x] AC-13: Files explains that start lists and results come from the source
      when manual uploads are refused (QuickEvent, MeOS, ORIS); course data
      can still be uploaded. Classes explains read-only classes for external
      sources.
- [x] AC-14: `POST /rest/v1/upload/iof` refuses StartList/ResultList for
      QuickEvent events from a signed-in user with
      `409 DATA_SOURCE_INTEGRATION_ONLY`; the QuickEvent integration (event
      Basic auth) is accepted. IOF XML events accept both.
- [x] AC-15: all texts exist in en, cs, de, es, fr and sv.

## Edge cases

- **Retry after a lost response.** The same key replays the first response;
  an expired key (24 h) creates a new event.
- **Concurrent duplicates.** The second request hits the primary key of the
  stored response, rolls back its event and replays the winner.
- **Source changed while an upload runs.** The upload handler re-reads the
  source right before writing; the writes are not one transaction, so a
  change in that window can still let one upload through (documented in
  ADR 0022).
- **Event password.** Anyone who knows it counts as the integration. It
  expires after 7 days; the checklist reopens `CONNECTION` when it expires.
- **Storage blocked.** Hiding the checklist then lasts only for the page view.
- **Viewer without permission.** Steps show no link; the guide says that
  someone with the right permission completes them.

## API and data changes

- REST `POST /rest/v1/events`: optional `dataSource`, optional
  `Idempotency-Key` header, `422` for validation (the handler now enforces
  the request validation), `409` for a reused key or `DATA_SOURCE_*`. The
  response is unchanged plus `dataSource`.
- REST `POST /rest/v1/upload/iof`: new refusal code
  `DATA_SOURCE_INTEGRATION_ONLY` (409).
- GraphQL: `EventTask.awaitingExternal`, task keys `CONNECTION`,
  `ORIS_SYNC`, `FIRST_TRANSFER`; query `eventSourceConnection(eventId)`
  (`event.read`) returning counts and timestamps only, never the password.
- `@repo/event-core`: `channelRefusal`, channel origin
  (`INTEGRATION`/`USER`), `sourceCapabilities`.
- No migration. The create reuses `IdempotencyResponse` (ADR 0005).
- Personal data: none added. The stored idempotent response holds the created
  event as returned to its author and expires after 24 hours. The checklist
  preference in `localStorage` holds only an event id.

## Test plan

- `packages/event-core`: `policy.test.ts` (origin matrix),
  `capabilities.test.ts`.
- Server: `event-create.handlers.test.ts` (source in the same transaction,
  invalid source, ORIS without link, replay, key reuse, per-user scope,
  concurrent duplicate), `event-data-source.service.test.ts`
  (`applyEventDataSource`), `upload.handlers.test.ts` (origin refusal),
  `event-overview.service.test.ts`, `event-source-connection.service.test.ts`,
  `schema.test.ts`.
- Client: `CreateEventWizard.test.tsx`, `settings-tabs.test.ts`,
  `event-setup-steps.test.ts`, `checklist-helpers.test.ts`,
  `data-source-components.test.tsx`, `EventSettingsPage.test.tsx`,
  `EventIntegrationsCard.test.tsx`.
- Commands: `pnpm --filter @repo/event-core test`, `pnpm test:server`,
  `pnpm test:client`, `pnpm type-check`.

## Rollout and open questions

- Existing events are unchanged; the creation flow applies to new events.
- Refused transfers are not stored, so the status shows only successful
  evidence; refusals stay visible in the sending software.
- `PUT /rest/v1/events/{id}` still does not enforce its request validation
  (follow-up); it ignores `dataSource`.
- The generic upload drop zone still accepts start list files for QuickEvent
  and MeOS events; the server refuses them and the tab explains why.
