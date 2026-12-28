# Data protection

This is an engineering inventory and review checklist. It does not establish a
legal basis, privacy notice, data-processing agreement or GDPR compliance. The
operator must approve those policies and document unresolved decisions.

## User notification inbox

Personal inbox messages store recipient and internal event/order IDs, event
name, item count or received amount/currency/method, and creation/read
timestamps. They do not store contact emails, payer details or order access
tokens. Access requires the recipient's user JWT and current event ownership.
Read and unread messages expire after 90 days and are erased on account
anonymization or deletion.

Competitor favorites store a user's selection of competitors until removal or
account/competitor deletion. Guest selections stay in the browser and are not
silently merged into an account. Spectator messages include the competitor's
public name, status, result time or published radio split and are accessible
only while the recipient follows the competitor and the event remains public.
They never include hidden course splits. Classes without result times suppress
times and radio messages at creation. Order/payment messages retain owner
authorization.

Registration follows store the selected registration, issuer, name snapshot,
pause state and timestamps until cancellation or account erasure. They survive
event deletion so following persists across races. The profile endpoints require
the recipient's JWT and cannot manage another user's preferences. Cancellation
removes matching event selections; paused records keep history and suppress new
message generation. Undeclared issuers stay separate from known issuers.

## Personal data inventory

| Area                       | Examples                                                                                                                          | Handling considerations                                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Accounts                   | Name, email, credentials, verification and reset tokens                                                                           | Restrict access; never expose password hashes or token values                                                                        |
| Participants               | Name, registration, birth year, timing card, club, results/splits                                                                 | Publication is contextual; include minors and restricted splits in reviews                                                           |
| Entry orders               | Contact identity, email, participant items, notes, fees, payment reference                                                        | Separate organizer access from public event data                                                                                     |
| Emergency/contact metadata | User-provided contact information                                                                                                 | Minimize exposure and review field authorization                                                                                     |
| Bank import                | Organizer IBAN, provider transaction ID, variable symbol, amount, currency, booking date, reporting device ID; linked entry order | No payer name, account or message; owner-only access; sync logs 90 days; transaction retention open (G24)                            |
| External identities        | Provider (ORIS/Google/GitHub), provider subject ID, provider email, link and last sign-in time                                    | Owner-only; deleted on account anonymization; provider secrets from Vault, never logged                                              |
| Push notifications         | Expo push token, device ID, platform; queued status per bank transaction                                                          | Owner-only; token never returned; removed on unregister, `DeviceNotRegistered` or user deletion; outbox 30 days; Expo is a processor |
| Timing ingestion           | Card, control, punch time, device ID, station serial, receipt times and author                                                    | JWT owner/admin ingestion; private raw ledger, removed with event deletion                                                           |
| Imports and caches         | Federation registrations, XML/CSV payloads and import history                                                                     | Preserve provenance; public source does not remove privacy obligations                                                               |
| Operations                 | IP, user agent, request paths, errors and browser traces                                                                          | Restrict sinks, redact sensitive fields and set retention                                                                            |
| Storage/backups            | Uploaded assets, snapshots, database backups                                                                                      | Access control, deletion propagation and restore policy                                                                              |

Exact fields and relationships are in the
[Prisma schema](../../apps/server/prisma/schema.prisma). This inventory must be
reviewed when new fields, providers or exports are introduced.

## Collection, display and logging

Collect only data required for the workflow. Do not copy real personal data into
specs, ADRs, agent plans, fixtures or AI prompts. Never log authorization
headers, passwords, reset tokens or complete request bodies without a specific
reviewed need. Review the actual logger configuration; do not assume all nested
data is redacted automatically.

SPAYD/QR payment messages include the entry contact's first and last name.
Displaying, printing, persisting or sharing the QR payload discloses that name.
Browser profiles, authentication state, screenshots and traces may also contain
personal data and session secrets.

## Retention and deletion: unresolved policy

The repository does not establish approved retention periods here. The operator
must define purposes/legal bases, controller/processor responsibilities,
recipient/provider inventory, retention per data class and backup expiry. Do not
present indefinite retention or arbitrary example periods as agreed policy.

For access/correction/deletion requests, verify the requester through an
approved process, identify linked account/competitor/order/import/cache/storage
records, and review accounting, public-result and legal retention obligations.
Inspect schema cascades before deletion; removing a `User` does not imply all
event snapshots, federation caches or backups disappear. Prefer a reviewed
operational procedure over manual broad SQL deletion. Record the action without
re-copying sensitive values into logs.

## Live results services

An organizer can let OFeed send the start list and results of an event to
OResults ([spec](../specs/oresults-live-upload.md)). Names, registrations, clubs,
card numbers and times, including those of minors, are then published by another
controller, even when the event is hidden in OFeed. Deleting data in OFeed does
not delete them there; erasure requests must be passed on. The organizer's API key
is stored encrypted and deleted with the integration. `EventIntegration` otherwise
holds upload times, content hashes and the last error.

## Required follow-up decisions

- Operator/contact responsible for privacy and data requests.
- Retention schedule, backup deletion/restore handling and audit evidence.
- Public-result/minor-data publication policy and federation cache
  refresh/removal.
- Provider agreements, processing locations and breach response process.
- Retention period and erasure-on-request semantics for bank transactions, which
  link to immutable entry receipts
  ([bank payment import](../specs/bank-payment-import.md)).
- Processing agreement with Expo before enabling push notifications
  ([G25](../specs/bank-payment-notifications.md)).
- Roles and agreement for events published through OResults.

Track these in owner-approved issues/specs. See [threat model](threat-model.md).

## Device-session retention

Device sessions store installation UUID/name, creation and last-refresh times,
expiry, revocation reason and SHA-256 refresh-token hashes. Consumed hashes
remain until the family's 90-day absolute deadline for reuse detection. A
bounded background job removes expired families and their generations. Raw
refresh credentials and signing-key bundles must not enter logs or backups of
source artifacts. Database backup retention remains subject to the operator
policy above.

## System radio inventory

System radio units store names, MAC/node IDs, server-managed broker profile
names and connection channels. Assignments record event, timestamps and
administrator IDs. Event owners can see only their event-local device
status/history, never another assignment or broker credentials. Reassignment
retains event-local history under its existing retention policy; it does not
move observations between events. Archive preserves inventory identity and does
not release the MAC reservation.

## External identities

Linked sign-in identities (`UserIdentity`) store the provider, the provider's
subject ID, the email reported by the provider and link/last-sign-in times. They
are removed when the account is anonymized. The short-lived SSO state cookie
holds only a random state, installation metadata and mode. The provider client
secret is server-only configuration injected from Vault. See
[external sign-in](../specs/external-sign-in.md).

## Feedback reports (proposed)

Reports sent from the in-app form (type, title, message, reporter e-mail,
optional technical data, attachments including an optional screenshot) are
forwarded to a Discord channel through a webhook and are not stored by OFeed.
Discord Inc. (United States) is the recipient and Cloudflare Turnstile verifies
the submission; the IP address is processed transiently for Turnstile and rate
limiting only. The form requires explicit consent naming Discord. Retention is
manual: maintainers delete messages when resolved or after 12 months, and delete
on request by searching the channel for the reporter's e-mail. The webhook URL
and the Turnstile secret are injected from Vault and never logged. Open item:
the operator must confirm the legal basis for the transfer to the United States
and any processing agreement. See
[feedback and roadmap](../specs/feedback-and-roadmap.md) and
[ADR 0018](../architecture/adr/0018-feedback-via-discord-webhook.md).

## Spectator reactions

Reactions on result rows are attached to named athletes, including minors, so
only aggregates are exposed: counts per competitor and reaction type. No API
returns who reacted (GDPR Art. 5(1)(c) data minimisation).

Per-viewer records exist only to enforce one reaction per viewer: pseudonymous
viewer key (`u:<userId>` or the SHA-256 of a random UUID generated on the
device), competitor, event, reaction and timestamp. No IP address, user agent
or fingerprint is stored, and the viewer key is not logged. Rate-limit state is
in memory with a window of one minute and is never written to the reaction
tables.

Retention (Art. 5(1)(e)): reactions are open until the end of the event's local
day plus 7 days. A daily worker then deletes all per-viewer records of the
event; aggregates are kept as long as the event results.

Browser storage: the device key is kept in `localStorage` under
`ofeed-reaction-viewer`. It is strictly necessary for the feature the viewer
requests (ePrivacy Art. 5(3) exemption, no consent banner), separate from the
session `ofeed-device` id, and reset on sign-out or when storage is cleared.
Open item: the app has no public privacy notice page yet; this key must be
listed there when it exists.

Negative reactions can be hurtful, so organizers control a negative policy per
event; the default hides them in youth classes. See
[spectator reactions](../specs/spectator-reactions.md) and
[ADR 0035](../architecture/adr/0035-spectator-reactions-aggregates-and-pseudonymous-viewers.md).

## AI connector (MCP)

Personal data processed when a user connects an AI assistant
([spec](../specs/mcp-integration.md)):

| Data | Purpose | Retention | Deleted with account |
| ---- | ------- | --------- | -------------------- |
| Grants (user, client, scopes, created, last used, revocation) | Authorization | Until revoked; revoked rows kept for audit | Revoked, refresh tokens and codes deleted |
| Consent requests, authorization codes, refresh tokens (hashed) | OAuth flow | 10 min / 60 s / 30 days, then purged | Deleted |
| Entry drafts (contact, competitors, cards) | Prepare an entry | 2 hours | Deleted |
| Operation proposals (payload, price snapshot, status) | Approval and audit | Pending ones expire after 15 min; decided rows are kept (no purge yet, backlog) | Deleted |
| Usage records (time, tool, outcome, durations, sizes, estimated tokens, units) | Limits, quotas, abuse detection, capacity | 30 days (configurable 2–365; the daily rollup needs the previous full day) | Deleted; records still buffered or in flight are dropped when written |
| Daily / monthly aggregates per user | Quotas, admin statistics | 365 days / 24 months | Deleted |
| Audit (`connector.*`, `mcp.*`) | Accountability | 365 days | Kept as existing audit policy |

- Retention keeps running while the connector is disabled (`MCP_ENABLED=false`).
  Daily aggregates are kept at least 62 days.
- Prompts, tool arguments and tool results are never stored or logged; only
  sizes are measured. Token counts are estimates.
- `get_my_profile` never returns email, phone or emergency contact.
- Data returned to the assistant leaves OFeed and is processed by the
  assistant's provider under the user's own agreement with that provider. The
  consent page and the profile tab state what each permission exposes.
- Legal basis and the privacy notice text for connected assistants must be
  confirmed by the operator before rollout (open item).
