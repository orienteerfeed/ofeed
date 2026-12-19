# 0022: One data source (system of record) per event

- Status: proposed
- Date: 2026-12-14
- Deciders: pending
- Issue / spec: [Event data source](../../specs/event-data-source.md); issue pending

## Context

An event receives classes, competitors and results through several import
channels: the ORIS synchronization (ADR 0021), IOF XML 3 uploads (QuickEvent
and other timing software), MeOS MOP pushes and manual entry in OFeed. None
of them checks which system owns the event, and they share one
`Competitor.externalId` column without recording who wrote it:

- IOF XML stores the QuickEvent id, the ORIS id, the first id of any type
  or a name hash; MeOS stores its own id and falls back to a name match;
  manual REST/GraphQL writes accept any value. All three look up the id
  across the whole event.
- MeOS treats every numeric `externalId` as its own, so QuickEvent `27` and
  MeOS `27` resolve to the same competitor.
- The ORIS synchronization matches only through its identity links, so
  competitors created by QuickEvent, MeOS or manually are created again.

In practice one system owns an event's data. QuickEvent takes the entries
from ORIS itself and uploads start lists and results as IOF XML 3, so ORIS
synchronization in OFeed would only duplicate them. Courses already have a
per-event owner lock (`Event.courseDefinitionSource`).

## Considered options

1. Separate sources for entries and timing (e.g. entries from ORIS, timing in
   QuickEvent): flexible, but the timing system already holds the entries in
   its own id space, so OFeed would need cross-system matching for the
   common case and still risk duplicates.
2. One system of record per event, enforced per import channel: simple to
   explain, matches how QuickEvent and MeOS events are run, and makes the
   meaning of `externalId` unambiguous.
3. Keep the current permissive behavior and only document it.

## Decision

Option 2.

- `Event.dataSource` (`EventDataSource`): `OFEED`, `ORIS`, `QUICKEVENT`,
  `MEOS`, `IOF_XML` (other software producing IOF XML 3). `null` means not
  configured and keeps the channels that existed before (IOF XML, MeOS) open,
  so existing events keep working. The ORIS synchronization, added together
  with this decision, is opt-in: it runs only for source `ORIS`.
- Only the source's channel writes classes, competitors and results:

  | Source                | Accepted channel                      | Refused                          |
  | --------------------- | ------------------------------------- | -------------------------------- |
  | `OFEED`               | none (registration, race office)      | ORIS sync, IOF XML lists, MeOS   |
  | `ORIS`                | ORIS synchronization (OFeed timing)   | IOF XML lists, MeOS              |
  | `QUICKEVENT`/`IOF_XML`| IOF XML 3 `StartList`/`ResultList`    | ORIS sync, MeOS                  |
  | `MEOS`                | MeOS MOP                              | ORIS sync, IOF XML lists         |

  Refusals are `409 DATA_SOURCE_MISMATCH` with an English message (MeOS MOP
  has only status codes, so it receives `ERROR`). Channels re-check the
  source inside their write transactions. IOF `CourseData` keeps its own
  course lock. Manual edits in OFeed (race office) stay allowed and go to the
  competitor protocol, from which the source system takes them.
- `externalId` of classes, competitors, teams and organisations is an id of
  the event's data source. ORIS identities stay in `ExternalRecordLink`.
  Manual (REST/GraphQL) competitor writes are checked: OFeed and ORIS events
  refuse a new `externalId` (`409 EXTERNAL_ID_NOT_ALLOWED`); QuickEvent,
  MeOS and IOF XML events refuse an id another competitor of the event
  already has (`409 EXTERNAL_ID_TAKEN`). Clearing or keeping the value is
  always allowed; unconfigured events stay permissive.
- Changing the source is refused with `409 DATA_SOURCE_LOCKED` when the event
  already holds data from a channel the new source does not write through
  (ORIS links, IOF XML list uploads, MeOS uploads), because those records
  could neither be updated nor matched without duplicates. QuickEvent and
  IOF XML share a channel and can be swapped. Removing the source is allowed
  only without imported data. Deleting all event data (danger zone) removes
  that evidence (import state, ORIS class and competitor links) and is the
  only way to unlock the choice. The change takes an event row lock, needs
  `event.integrations.manage` and is audited.
- The settings show which systems the event already holds data from and
  suggest the source when there is exactly one (QuickEvent is recognized by
  the IOF XML `creator` attribute).
- The policy is pure code in `@repo/event-core` (`data-source/`) so OFeed
  Edge can enforce the same rules.
- First link instead of create: an ORIS entry without an identity link is
  linked to an OFeed competitor that no ORIS entry is linked to, when the
  registration number matches, else the name within the same class (only
  when one side has no registration number). The match must be unique on
  both sides; otherwise the entry is blocked (`AMBIGUOUS_MATCH`) and nothing
  is created. The registration number is the only id ORIS, QuickEvent and
  OFeed share; QuickEvent run ids and MeOS internal ids are never compared
  with ORIS ids. The linked record starts without a baseline, so equal values
  stay and differences become conflicts. The matcher is pure code in
  `@repo/event-core` (`external-sync/matcher.ts`).

## Amendment 2026-12-19: channel identity and creation

- **Channel identity is the authentication type, never the payload.** An
  IOF XML upload authenticated with the event id and event password (Basic,
  `eventBasic`) is the `INTEGRATION` origin; a signed-in user (JWT) is the
  `USER` origin. Headers, the `creator` attribute or the user agent grant
  nothing. `QUICKEVENT` accepts `StartList`/`ResultList` only from the
  integration (`409 DATA_SOURCE_INTEGRATION_ONLY` for a user); `IOF_XML` and
  unconfigured events accept both; MeOS MOP is always the integration.
- **Limitation.** Whoever holds the event password counts as the integration.
  The password is owner-only in the UI and expires after 7 days.
- **Re-check before writing.** IOF XML upload writes are not one transaction;
  the handler re-reads the source immediately before writing. A source change
  in that window can still let one upload through. ORIS synchronization and
  MeOS MOP keep their in-transaction re-check.
- **Source at creation.** `POST /rest/v1/events` may carry `dataSource`; the
  event and the source are written in one transaction with the same rules as
  `setEventDataSource` (ORIS link check, audit). Capabilities shown in the UI
  come from `sourceCapabilities` in `@repo/event-core`, composed only from the
  channel policy above.
- See [event creation wizard](../../specs/event-creation-wizard.md).

## Consequences

- Positive: data from a second system can no longer create duplicates or
  overwrite records; `externalId` has one meaning per event; the ORIS sync is
  unavailable for QuickEvent and MeOS events.
- Negative: an event that legitimately mixes systems must stay unconfigured;
  switching systems after data arrived needs the data removed first.
- Follow-up: backfilling sources for old events once organizers have
  reviewed the suggestions.

## References

- [ADR 0021](0021-external-sync-identity-and-planner.md): identity links and
  the sync planner.
- [Course definition import](../../specs/course-definition-import.md): the
  course source lock.
