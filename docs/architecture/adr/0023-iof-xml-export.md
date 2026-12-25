# 0023: IOF XML 3.0 export

- Status: proposed
- Date: 2026-12-15
- Deciders: pending
- Issue / spec: [IOF XML 3.0 export](../../specs/iof-xml-export.md); issue pending

## Context

OFeed imports IOF XML 3.0 (QuickEvent, MeOS, other timing software) but
cannot export it. Organizers whose event data live in OFeed (data source
`OFEED` or `ORIS`, ADR 0022) need start lists and results as files for ORIS
and other systems. The public ORIS API has no method for uploading start
lists or results, so the organizer uploads the file manually.

Exports must validate against the official schema
(`IOF.xsd`, datastandard-v3 master, identical to
`docs/agent-context/IOF.xsd` on 2026-12-15). The schema has no
`xsd:anyAttribute`: a foreign attribute on an IOF element (for example
`<Class ofeed:status="…">`) makes the document invalid, verified with
xmllint. Only `Extensions` (`xsd:any namespace="##other" processContents="lax"`)
accepts custom content, and elements inside it may carry any attributes.

## Considered options

1. Generic XML library (`xml2js` Builder) on the server: already a
   dependency, but key order, namespaces and streaming are hard to control,
   and the server-only placement leaves OFeed Edge without exports.
2. A small typed writer and IOF mappers in `@repo/event-core`, fed with plain
   data by a server loader: deterministic element order per `xsd:sequence`,
   streaming output, reusable by Edge.
3. Custom attributes directly on IOF elements: rejected, the files would not
   validate.

## Decision

Option 2.

- `@repo/event-core/iof-xml`: a streaming writer (escaping, invalid
  character removal, plain decimal numbers, dates in the event time zone
  with offset) and mappers for `StartList`, `ResultList`, `CourseData` and
  `EntryList`. Optional elements are written whenever OFeed has the data and
  omitted otherwise; element order follows the schema.
- Root attributes: `iofVersion="3.0"`, `createTime`, and
  `creator="OFeed <version>"`.
- OFeed-specific data go into `Extensions` in the existing namespace
  `https://ofeed.live/xml/extensions/1` (prefix `ofeed`), declared on the
  root and on each `Class` (`<Class xmlns:ofeed="…">`) so a class fragment
  stays self-describing. OFeed attributes live on OFeed elements inside
  `Extensions` (e.g. `<ofeed:Class status="NORMAL" startMode="StartList"/>`);
  start mode and start window use the elements the importer already reads,
  so an exported file round-trips through the OFeed upload.
- Ids: every `Id` carries a `type`. OFeed's own ids use `type="OFeed"`;
  `externalId` values use the event's data source name (ADR 0022); the Czech
  registration number uses `type="CZE"` (what ORIS and QuickEvent use); ORIS
  identities from `ExternalRecordLink` use `type="ORIS"`.
- The server streams the document; tests validate every document type
  against the XSD with `xmllint-wasm`.

## Consequences

- Positive: valid files for ORIS and other systems; the same code can run
  in OFeed Edge; round trip through the OFeed importer.
- Negative: OFeed data without an IOF element are only readable by
  consumers that understand the OFeed namespace.
- Personal data: exports contain names, registration numbers, cards, clubs
  and (entry list) fees. They are available only to event staff with the
  matching permission and are not stored.

## References

- [IOF XML 3.0 schema](https://github.com/international-orienteering-federation/datastandard-v3/blob/master/IOF.xsd)
- [OFeed IOF extension namespaces](../../specs/iof-extension-namespaces.md)
- [ADR 0022](0022-event-data-source.md): event data source and id meaning.
