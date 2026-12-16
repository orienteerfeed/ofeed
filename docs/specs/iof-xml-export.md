# IOF XML 3.0 export

- Status: implemented
- Issue: pending
- Owner: pending
- Related ADRs: [0023](../architecture/adr/0023-iof-xml-export.md),
  [0022](../architecture/adr/0022-event-data-source.md)

## Goal and non-goals

Organizers whose event data live in OFeed need files they can upload to ORIS
or load into other software. OFeed exports the start list, results, courses
and entries as IOF XML 3.0 documents that validate against the official
schema and carry every value OFeed has.

Non-goals: uploading to ORIS directly (the public ORIS API has no upload
method), multi-race (stage) events, team entry lists (`TeamEntry`), and
exporting data OFeed does not store (birth dates, contacts, payments).

## Current behavior and proposed behavior

Before: OFeed only imports IOF XML. After: event staff download
`StartList`, `ResultList`, `CourseData` and `EntryList` documents from
**Settings › Data source**. Example of a class:

```xml
<Class xmlns:ofeed="https://ofeed.live/xml/extensions/1" sex="F" minAge="21" numberOfCompetitors="42">
  <Id type="ORIS">501</Id>
  <Name>D21</Name>
  <Fee type="Normal"><Name>D21</Name><Amount currency="CZK">250</Amount></Fee>
  <Status>Normal</Status>
  <Extensions>
    <ofeed:StartMode>StartList</ofeed:StartMode>
    <ofeed:Class id="12" status="NORMAL" awardedPlaces="3"/>
  </Extensions>
</Class>
```

IOF.xsd has no `xsd:anyAttribute`, so an attribute such as
`<Class ofeed:status="…">` is invalid (verified with xmllint). OFeed values
without an IOF element are attributes of `ofeed:*` elements inside
`Extensions`; the namespace is declared on the root and on every `Class`.

## Acceptance criteria

- [x] AC-01: every document validates against `docs/agent-context/IOF.xsd`
  (identical to datastandard-v3 master) with `iofVersion="3.0"`,
  `createTime` in the event time zone and `creator="OFeed <version>"` (root
  `package.json` version).
- [x] AC-02: optional IOF elements and attributes are written whenever OFeed
  has the data: event id, start, form, organiser with address, race position
  and discipline, public URL (published events); class ids, sex, ages, team
  sizes, number and maximum of competitors, result list mode, normal and late
  fee, status, start name, courses (main and variants); `EntryId`, person ids,
  nationality, organisation with id, short name and country, bib, start and
  finish time (with tenths or hundredths per timing precision), time, time
  behind, position, status, splits (course order, `Missing` for absent
  punches), control card, team members with legs; controls with GPS and map
  positions, map with scale and corners, courses with leg lengths, map texts,
  special instructions, class course assignments; entry time.
- [x] AC-03: OFeed-only values are in `Extensions`: `ofeed:Event` (id, slug,
  location, country, time zone, discipline, format, data source, default start
  mode, timing precision, ranking, coefficient, results official at),
  `ofeed:Class` (id, status, awarded places, late fee disabled),
  `ofeed:StartMode` and `ofeed:StartWindow` (read back by the OFeed import),
  `ofeed:Competitor` (id, licence, ranking points, late start), `ofeed:Team`,
  `ofeed:Control` (radio, description), `ofeed:Course`, `ofeed:Map`.
- [x] AC-04: ids are typed: Czech-style registration numbers (`ABC1234`) as
  `type="CZE"` (event country code; CZE when the event has none) so ORIS
  recognises competitors; ORIS links as `type="ORIS"` (event, class, entry);
  source ids by data source (`QuickEvent`, `MeOS`, untyped for other IOF XML
  software); OFeed ids as `type="OFeed"`. Registrations that do not look like
  one (import fallbacks) are not written.
- [x] AC-05: places follow the IOF rule: only `OK` with a time is ranked, ties
  share a place; `Unordered` classes get no place or time behind;
  `UnorderedNoTimes` classes get neither times nor splits.
- [x] AC-06: each document needs its read permission (`startlist.read`,
  `results.read`, `courses.read`, `entries.read`); others get 401/403/404 and
  no data are loaded. The UI shows only permitted documents.
- [x] AC-07: the response is a streamed `application/xml` attachment with
  `Cache-Control: private, no-store`; nothing is stored.

## Edge cases

- Empty event: valid documents with only the `Event` element
  (`RaceCourseData` stays, it is mandatory).
- Courses with fewer than two course controls are left out of `CourseData`
  (IOF requires at least two).
- Maps without scale or corner positions are left out.
- Text with characters XML 1.0 forbids (control characters, lone surrogates)
  is cleaned; `&`, `<`, `>` and quotes are escaped.
- Stored times are whole seconds; start and finish instants keep the
  precision the event uses.
- Relay teams are exported with members ordered by leg; OFeed does not rank
  teams, so team results have no positions.

## API and data changes

`GET /rest/v1/events/{eventId}/exports/iof/{document}` where `document` is
`start-list`, `result-list`, `course-data` or `entry-list` (optional `.xml`
suffix); OpenAPI `downloadIofXmlExport`; Postman folder "06 - XML Upload".
No schema migration.

Personal data: names, registration numbers, nationality, cards, clubs and
entry times. Notes, birth years, contacts and payments are never exported.
Access follows the permission per document; files are generated on request
and not kept on the server.

## Test plan

- `packages/event-core/src/iof-xml/*.test.ts`: writer (escaping, numbers,
  time zones incl. -03:30) and all four documents validated against the XSD
  with `xmllint-wasm` (`pnpm --filter @repo/event-core test`).
- `apps/server/src/modules/iof-export/__tests__`: loader mapping validated
  against the XSD, permissions per document, ids, splits order, route headers
  and errors (`pnpm --filter ./apps/server exec vitest run src/modules/iof-export`).
- `apps/client/tests/pages/Event/Settings/EventIofExportCard.test.tsx`:
  permission filtering, download and error toast.

## Rollout and open questions

- Verify the upload of a real export in ORIS (not possible from development).
- Open: team entries (`TeamEntry`), multi-race events, per-person fees.
