# 0030: Publishing live results to other services

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [OResults live upload](../../specs/oresults-live-upload.md);
  orienteerfeed/ofeed#573

## Context

Spectators also follow events on OResults. Timing software (QuickEvent, MeOS)
uploads there itself, but an event timed in OFeed has nothing that would. The
[public API](https://docs.oresults.eu/developers/public-api/) accepts IOF XML 3.0
files with an API key of the event. OFeed already builds these documents
(ADR 0023). OFeed must keep the key to send results while no browser is open.

## Considered options

Sender:

1. The browser of the organizer: the key stays out of the database, but nothing
   is sent when the page is closed and the API would have to allow our origin.
2. An upload inside each result write: the external service would slow down or
   fail readouts.
3. A server worker that compares documents and sends the changed ones.

Key storage:

1. Plain text or a hash: readable from a backup, or useless for sending.
2. HashiCorp Vault per event: the API would need write access to Vault, and
   self-hosted installations would need a Vault.
3. Encrypted in the database with a key from the environment (Vault in our
   deployment).

## Decision

- `EventIntegration` holds one row per event and provider. `ORESULTS` is the
  first provider; a provider is an uploader and a settings card.
- Only events with data source `OFEED` or `ORIS` can use it, because OFeed
  computes their results. Another source deletes the integration.
- A worker in the API process claims due rows with a lease, so replicas do not
  send twice. It sends a document only when its content hash changed, and retries
  failures with growing delays. Readouts never wait for it.
- The API key is encrypted with AES-256-GCM: a random 96-bit nonce per value, an
  own key derived by HKDF-SHA256 from `ENCRYPTION_SECRET_KEY`, and the event and
  provider as authenticated data, so a value copied to another event does not
  decrypt. The format carries a version and a key id.
- The key is write-only: no API, log or audit record returns it. The settings show
  at most its last four characters.
- Uploads contain what OFeed publishes: splits before their publication time,
  licences and ranking points are left out.

## Consequences

- Changing `ENCRYPTION_SECRET_KEY` makes stored keys unreadable. The settings then
  ask for the key again; there is no automatic re-encryption.
- Somebody with both the database and the environment can read the keys.
- The documentation does not say whether an upload replaces or merges data,
  so complete documents are sent each time.
- OResults is another recipient of personal data; see
  [data protection](../../security/data-protection.md).

## Validation

Unit tests of the encryption, documents, client, service and worker. An upload to
the real service needs an API key of a test event and was not run.
