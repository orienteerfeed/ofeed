# 0021: External synchronization with identity links and a three-way planner

- Status: proposed
- Date: 2026-12-14
- Deciders: pending
- Issue / spec: [event management MVP](../../specs/event-management-mvp.md) (A3)

## Context

Organizers running a SIMPLE or FULL event in OFeed need competitors from ORIS
(later Eventor) and must be able to repeat the import while the entry list
changes. Today only event metadata, class fees and official-result flags come
from the provider APIs; competitors arrive through IOF XML upload and MeOS,
which reuse `Competitor.externalId` (unique per class) for their own id
spaces. There is no per-record memory of the last imported value, so a repeat
import cannot tell a local edit from a provider change.

## Decision

- **Identity links in their own table.** `ExternalRecordLink` maps
  `(eventId, provider, entityType, externalId)` to one local record and back
  (both unique). It stores the **baseline** (normalized external values
  imported last time), `lastSyncedAt` and `archivedAt`. Provider ids never go
  into `Competitor.externalId`, so IOF XML/MeOS matching stays unchanged.
- **Pure planner in `@repo/event-core`** (`planExternalSync`): matches by
  external id only (never by name; a class change is an update), compares
  baseline / local / incoming per field (`threeWayMerge`), supports the four
  modes `CREATE_ONLY`, `CREATE_AND_UPDATE`, `CREATE_AND_ARCHIVE`, `FULL`, and
  explicit conflict resolutions. `FILL_EMPTY` fields never reset an assigned
  local value. The same planner serves a future Edge/offline import.
- **Archival guard.** Nothing is archived after an incomplete, failed, invalid
  or empty provider response. Competitors with payments, assigned start times,
  readouts, punches, result decisions or a result status are never archived.
  Archiving a competitor sets status `DidNotEnter` (cancellation, not
  deletion) and `archivedAt` on the link; a returning record is restored.
- **Preview then apply.** The preview is a dry run. Apply re-fetches the
  provider and re-plans inside one transaction; it proceeds only when the plan
  hash equals the confirmed preview, otherwise it returns the new preview
  (`409 PLAN_CHANGED`). Each applied run is stored in `ExternalSyncRun` with
  mode, summary and actor (import history).
- Changes are written to the competitor protocol with origin `IT` and pushed
  through the existing competitor subscriptions after commit.
- Permission: `event.integrations.manage`.
- **The provider is the source of the event data.** One sync plans three
  entity types with the same planner: `EVENT` (name, organizer, location, GPS,
  ranking, ranking coefficient, start date and time converted from the event
  time zone), `CLASS` (name, length, climb, controls, fee, age range, gender;
  created and updated, never archived, matched by link, then provider id, then
  name) and `COMPETITOR` (now also nationality and club). Classes missing in
  OFeed are created, so entries are never left out because of an unprepared
  class list. Clubs come from the ORIS club directory and become event
  organisations by abbreviation.
- **First link.** Without a baseline a record is compared against an empty
  baseline in which column defaults (`ranking = false`, `sex = B`) count as
  empty: empty local fields are filled from the provider, filled ones that
  differ become conflicts. Conflict resolutions name their entity.

## Consequences

- Repeating a sync with identical data changes nothing (property-tested).
- Local edits survive provider updates; real disagreements surface as
  conflicts that need a decision.
- The ORIS field mapping is based on the public method list and an observed
  `getEventEntries` response, because the ORIS documentation does not list
  response fields. Start lists, services and entry fees are not mapped yet.
- An event that also receives IOF XML from QuickEvent could get the same
  person through both paths (different id spaces). [ADR 0022](0022-event-data-source.md)
  closes this: with a configured data source only one channel writes the
  event, and the ORIS sync is available only for source ORIS (or none).
