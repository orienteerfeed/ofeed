# Integrations

The exact endpoints and authentication requirements live in the
[API contracts](../api/README.md). Do not infer that every REST route supports
all authentication mechanisms.

| System / boundary            | Data and protocol                                            | Credentials / considerations                                                               |
| ---------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| First-party client and board | HTTP, GraphQL queries/mutations and live subscriptions       | Public reads or authenticated operations according to the field/route                      |
| External API clients         | REST JSON, uploads and OAuth2 token flow                     | Bearer/Basic only where declared; preserve existing response envelopes                     |
| IOF-producing timing tools   | IOF XML imports, including CourseData                        | Route-specific access, XML validation and import-state tracking                            |
| IOF XML export (ORIS upload) | IOF XML 3.0 StartList, ResultList, CourseData, EntryList     | Per-document read permission; personal data in a private no-store download (ADR 0023)      |
| MeOS                         | MOP uploads and MIP polling                                  | Competition binding and event password; XML status can indicate failure even with HTTP 200 |
| ORIS / ČSOS                  | Event/results imports, registration and club-directory cache | Configured server-side base URL and provider-specific behavior                             |
| Eventor                      | Event/classes/results import                                 | Server-side API key; never expose it in browser configuration or logs                      |
| S3-compatible object storage | Maps and uploaded assets                                     | Server-side storage credentials; asset access/publication rules still apply                |
| Email provider               | Welcome, reset and entry notifications                       | Server-side mail configuration; avoid exposing recipients or tokens in logs                |
| QR Platba / SPAYD            | Payment instructions generated from an order                 | Payload contains contact names; instructions do not confirm settlement                     |

## Event data source

Each event can name its system of record (`Event.dataSource`, ADR 0022). When
it is set, only that system's channel writes classes, competitors and
results: ORIS synchronization for `ORIS`, IOF XML 3 start/result lists for
`QUICKEVENT` and `IOF_XML`, MOP for `MEOS`, and none for `OFEED`. Other
channels are refused (`409 DATA_SOURCE_MISMATCH`, MeOS `ERROR`). Unconfigured
events accept IOF XML and MeOS as before; the ORIS synchronization needs source
`ORIS`. See [event data source](../specs/event-data-source.md).

QuickEvent start and result lists are accepted only through the integration
credential (event id + event password, HTTP Basic); a signed-in user gets
`409 DATA_SOURCE_INTEGRATION_ONLY`. Other IOF XML software may also be
uploaded manually in Files.

### Connecting the timing software

The steps are shown in Settings › Data source and in the guided setup.

- QuickEvent: in its OFeed service setup enter the API base URL, the event id
  and the event password, or paste the copied credentials link. It exports
  every 60 s.
- MeOS: create the competition id (owner) in OFeed, then enter the MOP URL
  (`/rest/v1/meos/mop`), the competition id and the event password in its
  online results (MOP) service. MIP polling uses `/rest/v1/meos/mip`.
- Other software: send IOF XML 3 to `POST /rest/v1/upload/iof` with the event
  id and password (HTTP Basic), or upload the files in Files.

The event Basic credential is event-scoped: it authorizes by event id and the
user id it resolves to is only the audit actor (the historical creator, else
the current owner). An ownership transfer deletes the password, so the previous
credential stays invalid and the new owner issues a new one (ADR 0034).
QuickEvent and MeOS protocol rows keep the same audit identity as before.

The event password expires after 7 days; the checklist task "Connect the
timing software" reopens when it expires.

Ids the source systems send (read from their source code in December 2026:
QuickBox `3bbe864`, MeOS `11dbad7`; recheck after major releases):

| System     | Person `<Id>`                                                                                   | Class `<Id>`              | Club `<Id>`                                                   |
| ---------- | ----------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------- |
| QuickEvent | `type="QuickEvent"` run id (per stage), `type="CZE"` registration (not for IOF races), `type="IOF"` IOF id if set | untyped local class id    | IOF races: `type="IOF"` import id (the ORIS club id after an ORIS import); otherwise none |
| MeOS IOF   | untyped external id, or user-chosen types for the primary/secondary id; optional `type="MeOS"` internal id; may be base36 | untyped external id (falls back to the internal id) | untyped external id when set |
| MeOS MOP   | `cmp id`: internal integer id                                                                   | `cls id`: internal integer | `org id`: internal integer                                    |

Consequences: QuickEvent person ids are run ids, so `externalId` from
QuickEvent is unique per stage, not per person; untyped class ids of
QuickEvent and MeOS are both small integers and must never be compared across
systems; the CZE registration number is the only id shared with ORIS.

## Change checklist

- Define timeout, failure, retry and idempotency semantics in the feature spec.
- Preserve source/external IDs and avoid duplicates when repeating an import.
- Validate untrusted XML, files, filenames, URLs and provider responses.
- Check authorization before fetching private data or applying event mutations.
- Reconcile API docs with runtime behavior, including protocol-level errors.

## References

- [CourseData import](../COURSE_DATA_IMPORT.md)
- [Entry API contract](../entry-api-integration.md)
- [MeOS REST contract source](../../apps/server/src/modules/meos/meos.openapi.ts)
- [IOF XSD](../agent-context/IOF.xsd)
- [Server environment example](../../apps/server/.env.example)
- [Threat model](../security/threat-model.md)
