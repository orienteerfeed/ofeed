# OResults live upload

- Status: implemented, not verified against the real service
- Issue: orienteerfeed/ofeed#573
- Owner: pending
- Related ADRs: [0030](../architecture/adr/0030-live-results-integrations.md),
  [0022](../architecture/adr/0022-event-data-source.md),
  [0023](../architecture/adr/0023-iof-xml-export.md)

## Goal and non-goals

An organizer who times an event in OFeed can also publish its start list and live
results on OResults. Non-goals: creating the event there, reading data back,
deleting data there, other services.

## Acceptance criteria

- [x] AC-01: settings have an "Integrations" tab with an OResults card for data
      source OFeed or ORIS and users with `event.integrations.manage`.
- [x] AC-02: the API key is stored encrypted and never returned. The card shows its
      last four characters (keys of 16 and more characters only). An empty field
      keeps the stored key.
- [x] AC-03: the start list is sent once somebody has a start time, results once
      there is a result. Later only changed documents are sent.
- [x] AC-04: splits not published in OFeed yet, licences and ranking points are not
      sent. Public radio times are.
- [x] AC-05: changes are sent within about 20 seconds from one day before to two
      days after the event, otherwise within about 10 minutes. Automatic
      sending ends 30 days after the event; "Send again now" works later too.
- [x] AC-06: a refused or failed upload is shown with the answer of the service and
      retried after 15 seconds up to 15 minutes. It never blocks a readout.
- [x] AC-07: the card shows when the start list and results were last sent, and can
      turn sending off, send again and remove the integration with its key.
- [x] AC-08: "Delete all event data" and a change to a timing source delete the
      integration. Data already sent stay on OResults and the card says so.
- [x] AC-09: texts in en, cs, de, es, fr, sv.

## Edge cases and failure behavior

- A key saved during an upload wins: the older run does not overwrite the state.
- Results withdrawn after the first upload are sent as well, so OResults does
  not keep the old ones.
- A changed start list is followed by the results, in case it resets them.
- Server encryption key changed: `KEY_UNREADABLE`, sending stops until the key is
  entered again.
- The date and time zone of the OResults event must match the event in OFeed.

## API and data changes

- GraphQL (organizer JWT): `eventIntegrations`, `saveEventIntegration`,
  `removeEventIntegration`, `requestEventIntegrationUpload`.
- Table `EventIntegration`, migration `20261216180000_event_integration`.
- External: `POST https://api.oresults.eu/start-lists` and `/results`, multipart
  `apiKey` and `file` (zlib-compressed IOF XML 3.0). The fields were taken from the
  official [connector](https://github.com/oresults/oresults-connector).

## Security and data protection

The server URL is fixed and redirects are refused, so a key cannot be sent
elsewhere. The key is redacted from logs and from error texts of the service.
Names, registrations, clubs, card numbers and times leave OFeed even for a hidden
event; the card says so before saving.

## Test plan

- Server: encryption (round trip, other event, damaged value, other key), client
  (request, errors, masked key), documents, service permissions, worker (claim,
  hash, order, backoff, changed settings).
- Client: card and tab tests, e2e with a mocked API on desktop and mobile.
- Not run: an upload with a real API key.

## Rollout

Apply the migration before the new server starts. `ENCRYPTION_SECRET_KEY` must be
stable and supplied from Vault. Rollback: stop the server and drop the table.
