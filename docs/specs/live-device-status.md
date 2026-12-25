# Live device status and YAROC

Status: implemented; native 0.1.4 verified on macOS ARM64 and Linux ARM64. Issue: https://github.com/orienteerfeed/ofeed/issues/435.
ADR: [Live telemetry](../architecture/adr/0010-live-device-telemetry.md).

## YAROC 0.1.4 acceptance (2026-11-17)

Issue: [#435](https://github.com/orienteerfeed/ofeed/issues/435). Upgrade the
pinned optional dependency to 0.1.4 after verifying its published main
loader/declarations, platform artifacts and MQTT punch timezone handling. Keep
lazy native loading and explicit startup failure on unsupported/incomplete
installations.

Validate the normal package entry point, start/stop and local MQTT punch
decoding with +02:00 and -05:00 under differing process timezones. Run on macOS
ARM64 and Linux ARM64 where available; distinguish archive inspection from
runtime validation for other platforms. Preserve fixed-offset conversion and
DST-crossing rejection unless the published receiver explicitly supports IANA
timezones. IANA reception requires upstream support for per-punch dates and
ambiguous/nonexistent DST times; it is not implemented by merely passing an IANA
string or changing process TZ.

## Guided device settings (2026-11-13)

Issue: [#435](https://github.com/orienteerfeed/ofeed/issues/435).
Goal: configure radio reception without requiring users to understand MQTT or
type routine timing values. Preserve the existing GraphQL and validation contracts.

Acceptance criteria:

- Offer duration and heartbeat interval presets, retaining custom integer values
  and existing saved values. Monitoring and reception use independent form values;
  starting reception still starts monitoring for the reception duration, as before.
- Accept pasted YAROC MACs with colon/hyphen separators and Meshtastic IDs with
  an optional `!` prefix; normalize before validation and mutation. Keep exact
  12/8 hexadecimal length checks and reject malformed values.
- A blank device name uses the device type and normalized ID. A custom name is
  preserved. Show the proposed name and format help before registration.
- Move registration interval and broker configuration into accessible advanced
  sections. Explain that interval controls availability detection, not transmission.
- Show Meshtastic channel only when a non-revoked Meshtastic device exists, that
  type is selected, or a channel is already configured. Explain that it must match
  the unit's channel; do not invent discoverable channels or radio presets.
- Explain special station codes and the inherited event timezone. Preserve active
  reception locks, disabled-action reasons, custom broker profiles and hidden values.
- Radio reception requires no heartbeat token setup. Keep optional token access in
  an advanced section, rather than presenting it as a required onboarding step.

Validation: client suite 467 tests passed; focused lint and client TypeScript passed.
Four browser scenarios passed at 1280px and 390px using installed Chrome (the
Playwright-pinned Chromium is unavailable). The browser fixture uses real settings
components with deterministic GraphQL transport; it does not validate native reception.

Tests: component regressions for normalized IDs, automatic names, presets/custom
values, independent durations, conditional channel fields and existing start/stop
preconditions. Run client tests, focused lint/types and a browser check when available.

## Goal and acceptance

Owner/admin-only Insights device dashboard, 30-day minute telemetry and outage history,
external event/device-scoped heartbeat tokens and YAROC 0.1.4 radio ingestion.
REST is external ingest; GraphQL is first-party read/control. MariaDB is durable;
Redis is notification/cache infrastructure. Default monitoring is 24h, maximum 72h.
Online <=2 heartbeat intervals; delayed <=4; offline thereafter. Missing measurements
are unknown. Availability uses measurement/activity time, never delayed delivery time;
small future producer clock skew is clamped to receipt time. Duplicate or old messages cannot revive a device. Monitoring expiry is not
an outage. Starting a new window resets its checkpoint; workers ignore pre-window checkpoints.
Malformed JSON returns a non-retriable 400 before OpenAPI validation. YAROC defaults to broker.emqx.io:1883 and requires unique fleet names/MACs.

## API and failure handling

POST /rest/v1/events/{eventId}/live-status/heartbeat accepts a device token and shared
Zod payload. Acknowledgement follows SQL commit. Tokens cannot write results.
GraphQL eventLiveStatus/eventDeviceHistory and management mutations require owner/admin JWT.
Subscriptions are notifications; snapshot polling every 30s reconciles lost notifications.
YAROC uses existing SRR punch projection, stable identities, author attribution and
DB fencing leases. A stopped client is never reused. DST-crossing sessions are rejected.
The published 0.1.4 main package includes its loader and declarations. Native startup
must fail explicitly on unsupported/incomplete installs without disabling the API
or external heartbeat ingest. No substitute version/build is implied.
Public EMQX traffic is unauthenticated and MAC allowlisting is not sender authentication.

## Validation

Test schemas, device authorization, deduplication, timing boundaries, expiry,
minute aggregation, retention, lease takeover, SRR/readout precedence, subscriptions,
Insights navigation and graphs. Opt-in native tests use the published 0.1.4 main
entry point, a localhost-only MQTT fixture, fake source deadbeef1234 and offsets
+02:00/-05:00. No production migration/deploy.

## Implementation and validation notes

The dashboard is at `/events/{eventId}/manage/insights/devices`. MariaDB owns latest
state and minute history; Redis caches versioned device metrics and distributes
both telemetry and existing result notifications. Cache operations have bounded
waits and SQL fallback. Optional `YAROC_BROKER_PROFILES` holds server-managed
broker credentials; only profile names reach the browser.

Validation: client full suite 439 passed. Server full suite: 1202 passed, 71 skipped,
5 failures in price-adjustment.test.ts; the same five failures reproduce against a
clean HEAD source export. Final focused suites and disposable SQL/Redis integration
cover event isolation, concurrent deduplication, stale measurements, token revocation,
worker fencing, receipt replay, metric cache versions and cross-process notification
payloads with Date preservation. SQL migrations were applied only to a disposable DB.
Interactive browser verification could not run: Browser discovery returned no browsers.

Native acceptance (2026-11-17): main entry import, local MQTT punch decoding and
fixed offsets verified on macOS ARM64 under UTC/Europe/Prague process zones, and
on Linux ARM64. IANA names are explicitly rejected by 0.1.4. Linux x64 and Windows
x64 published artifacts were inspected, without runtime acceptance.
Pending release checks: deployment architecture and real hardware/broker acceptance,
and ADR review. External producer applications
must implement the documented heartbeat API in their own repositories.

## Settings and automatic application registration (2026-11-11)

Device registration, monitoring/YAROC configuration and radio code mappings belong
in event settings; Insights is a read-only status/history view. Existing radio
control flags remain in the Files settings tab. QuickEvent/oChecklist instances
self-register with event-password Basic auth (event ID as username), using
event-specific sourceId UUIDs: random per event and installation, stable within
the event across restarts, never reused for another event (no cross-event
installation tracking; see the 2026-12-17 privacy review with oChecklist). Support an explicit registration endpoint, first heartbeat and
successful IOF upload. Registration is event-scoped and idempotent; it cannot
reactivate revoked devices. It issues no token and requires event-password auth
on subsequent application requests. Existing scoped bearer-token heartbeat and
GraphQL contracts remain supported without changed required fields or responses.
The application owns the instance name: a registration or heartbeat with a
different `name` renames the device (shown as `name (sourceId)`); an omitted name
or one already used by another device in the event keeps the current name.
A heartbeat-provided name is applied in the same transaction that accepts a fresh
heartbeat, so duplicate, stale and rejected heartbeats never change it.

IOF upload recognition uses optional headers X-OFeed-Source-Type and X-OFeed-Source-Id
or the XML creator. Legacy uploads without instance identity represent one source
per application/event. Auxiliary registration failure never changes an upload response;
failed/unauthorized uploads cannot register devices. Header identity is metadata,
not authentication. External application changes are outside this repository.

## Upload sources and presentation (2026-11-11)

Hide generic uploader from manual registration; retain its wire value for compatibility.
Automatically register authenticated IOF producers (including generic exporters) and MeOS
MOP bindings. Preserve all existing REST/MOP payloads, XML statuses and auth behavior.
For MOP, report processing/completed/skipped/failed after password verification, bytes
received and processing duration. Transport percentages are unavailable after buffered
request reception and must not be fabricated. Telemetry errors never change import results.
Remove the automatic-registration explanatory paragraph from settings. Use existing
BackLink, Card/Table/Badge/Alert/Select primitives, semantic theme colors and responsive
forms/charts. Keep settings embedded without a second page container or h1.

## YAROC action preconditions

Save is enabled for valid changed configuration while reception is stopped.
Start requires a current readable status, valid distinct unit codes and duration,
a configured broker, an available native MqttClient, a non-revoked valid radio fleet
and an event timezone whose offset remains constant throughout the requested window.
Stop is enabled while a non-expired session is starting/running, regardless of form
errors or native availability. Before each receiver action the client refreshes state;
the server validates current prerequisites and serializes session/config writes using
the event lock. Concurrent local actions are blocked. Disabled actions show a reason.
Stop remains an idempotent API operation. Unit labels describe Check/Start/Finish units.
