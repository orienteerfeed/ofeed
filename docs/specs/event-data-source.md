# Event data source

- Status: implemented (phases 1 and 2)
- Issue: pending
- Owner: pending
- Related ADRs: [0022](../architecture/adr/0022-event-data-source.md), [0021](../architecture/adr/0021-external-sync-identity-and-planner.md)

## Goal and non-goals

Organizers choose which system is the source of truth for an event, so that
data from another system cannot create duplicate competitors or overwrite
records it does not know. Non-goals: matching records across systems,
migrating an event from one system to another, courses (they keep their own
source lock).

## Current behavior and proposed behavior

Before: an ORIS-linked event accepted ORIS synchronization, QuickEvent IOF
XML uploads and MeOS pushes at the same time; each wrote its own ids into the
shared `externalId` column and duplicates arose.

After: event settings → "Data source" sets one of `OFEED`, `ORIS`,
`QUICKEVENT`, `MEOS`, `IOF_XML`. Example: a QuickEvent event accepts IOF XML
start and result lists, the ORIS sync tab disappears and a MeOS push gets
`ERROR`.

## Acceptance criteria

- [x] AC-01: the setting is stored per event (`Event.dataSource`, nullable),
      readable with `event.read` and changeable with
      `event.integrations.manage`; every change writes an audit record.
- [x] AC-02: only the source's channel writes classes, competitors and
      results (table in ADR 0022). Refusals: IOF XML upload and ORIS
      sync/preview `409 DATA_SOURCE_MISMATCH` with a message; MeOS MOP
      `ERROR`. Nothing is written.
- [x] AC-03: an unconfigured event (`null`) accepts IOF XML and MeOS as
      before. The ORIS synchronization added with data sources needs source
      `ORIS` (`409 DATA_SOURCE_MISMATCH` otherwise).
- [x] AC-04: a change is refused with `409 DATA_SOURCE_LOCKED` when the event
      holds data the new source could not keep in sync; QuickEvent ↔ IOF XML
      is allowed; removing the source needs an event without imported data.
- [x] AC-05: source ORIS requires an ORIS-linked event.
- [x] AC-06: the settings list the systems the event already holds data from
      and offer the suggested source when there is exactly one.
- [x] AC-07: the ORIS sync tab is shown only for source ORIS.
- [x] AC-08: UI text in en, cs, de, es, fr, sv.
- [x] AC-09: the settings disable the sources the event cannot switch to
      (`allowed`) and say that only deleting all event data (General › Danger
      zone) unlocks them. Deleting competitors removes their ORIS links;
      deleting all event data also removes ORIS class links and the import
      state. The ORIS event link stays.
- [x] AC-10: the ORIS preview links an unlinked ORIS entry to an existing
      OFeed competitor (`matched`, by registration number, else by name
      within the class) instead of creating it; an entry that matches several
      competitors, or a competitor several entries claim, is blocked with
      `AMBIGUOUS_MATCH` and nothing is created. Differing values of a linked
      competitor are conflicts; the link is written even while conflicts
      stay open.
- [x] AC-11: creating or updating a competitor through REST or GraphQL with a
      new `externalId` is refused for OFeed and ORIS events
      (`409 EXTERNAL_ID_NOT_ALLOWED`) and, for the other sources, when
      another competitor of the event has that id (`409 EXTERNAL_ID_TAKEN`).
      Clearing or keeping the value is allowed; imports are not affected.
- [x] AC-12: with QuickEvent, MeOS or IOF XML the OFeed card readout is closed
      (spec readout-result).
- [x] AC-13: a QuickEvent event accepts start and result lists only through
      the QuickEvent integration (event Basic auth); a signed-in user gets
      `409 DATA_SOURCE_INTEGRATION_ONLY`. IOF XML events accept both
      (ADR 0022 amendment 2026-12-19).
- [x] AC-14: the source can be chosen when the event is created, in the same
      transaction ([event creation wizard](event-creation-wizard.md)).

## Edge cases

- Source changes during an import: the channels re-check the source inside
  their transactions; the change takes an event row lock.
- Identical IOF XML re-uploads are refused like new ones (the root element is
  checked before the duplicate-hash shortcut).
- IOF XML without a `creator` attribute counts as other IOF XML software.
- `CourseData` uploads are not affected (course source lock).
- Manual OFeed edits stay allowed for every source and are recorded in the
  protocol.

## API and data changes

- Migration `20261214160000_event_data_source`: nullable enum column
  `Event.dataSource`. No backfill.
- GraphQL: `Event.dataSource`, query `eventDataSourceSettings(eventId)`,
  mutation `setEventDataSource(eventId, source)`; errors carry
  `DATA_SOURCE_LOCKED`. `EventDataSourceSettings.allowed` lists the sources
  the event may switch to now.
- REST: `POST /rest/v1/upload/iof` and
  `POST /rest/v1/external-sync/events/{eventId}/preview|apply` may return
  `409 DATA_SOURCE_MISMATCH`.
- No personal data involved; the audit record holds only the old and new
  source.

## Test plan

- `packages/event-core/src/data-source/policy.test.ts`: channel matrix,
  detection, suggestion, lock and `externalId` write rules;
  `external-sync/matcher.test.ts`: first-link matching.
- `apps/server/src/modules/event/__tests__/data-source.guard.test.ts`:
  manual `externalId` writes.
- `apps/server/src/modules/organizer/__tests__/event-data-source.service.test.ts`:
  suggestion, audit, lock, ORIS link, permission.
- Upload (`upload.handlers.test.ts`), MeOS handler/service tests and the ORIS
  sync tests cover the refusals; `schema.test.ts` covers the GraphQL fields.
- Client: `EventDataSourceCard.test.tsx` and `EventSettingsPage.test.tsx`.
- Commands: `pnpm --filter @repo/event-core test`, `pnpm test:server`,
  `pnpm test:client`.

## Rollout and open questions

- Phase 2 is done. The ids QuickEvent and MeOS send are documented in
  [integrations](../architecture/integrations.md#event-data-source).
- GraphQL competitor mutations return the refusal message without its
  errorCode (existing error wrapping); REST returns both.
- No Postman scenario yet for the `EXTERNAL_ID_*` and `DATA_SOURCE_*`
  refusals: it needs an event with a configured source in the collection
  setup.
- Existing events stay unconfigured until an organizer applies the
  suggestion.
