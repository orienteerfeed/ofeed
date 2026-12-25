# 0035: Spectator reactions: aggregates and pseudonymous viewers

- Status: proposed
- Date: 2026-12-25
- Deciders: pending
- Issue / spec: [#707](https://github.com/orienteerfeed/ofeed/issues/707), [spec](../../specs/spectator-reactions.md)

## Context

Spectators react to result rows, which name athletes including minors. The
feature needs live counts, abuse control and de-duplication without exposing or
retaining more personal data than necessary (GDPR Art. 5(1)(c), 5(1)(e)).
Anonymous reactions are allowed; organizers can require sign-in. The server
already has an in-process PubSub with optional Redis fan-out and in-process
self-rescheduling workers; there is no job scheduler.

## Considered options

1. Store every reaction event (viewer, time) and count on read: simple, but
   retains personal data indefinitely and is expensive on live pages.
2. Aggregate counters plus a per-viewer de-duplication row, deleted after the
   window; counts broadcast as absolute values on a per-event topic.
3. Counters only, no per-viewer record: cannot enforce one reaction per viewer.

## Decision

Option 2.

- `CompetitorReactionCount` keeps counts per competitor and reaction for as long
  as the results. `CompetitorReaction` holds one row per viewer and competitor.
- Viewer identity is `u:<userId>` or `d:<sha256(device UUID)>`. The raw device
  key is never stored or logged. No IP, user agent or fingerprint is stored.
- Changes use compare-and-set on the per-viewer row; only the winner adjusts the
  aggregate, with a `count > 0` guard on decrements.
- Subscription topic `REACTIONS_UPDATED_<eventId>` carries absolute counts for
  changed competitors plus animation bursts, flushed every 500 ms; the
  subscription starts with a full snapshot so reconnects converge. Redis
  fan-out reuses the existing PubSub forwarder.
- Rate limiting is an in-memory sliding window per replica: 30/min per viewer
  key, 120/min per IP, 300/min per competitor and 3000/min per event. Viewer
  keys are client-chosen, so the IP and the per-competitor and per-event caps
  are what bound a client that rotates them. The IP is the last
  `x-forwarded-for` entry (the one the nearest trusted proxy appends; earlier
  entries are forgeable), which assumes exactly one trusted proxy hop; without
  a forwarded address the IP bucket is skipped. IPs are transient keys only.
  Limits are constants, not environment variables.
- The compare-and-set transaction runs at READ COMMITTED: under the default
  REPEATABLE READ the first read pins a snapshot and a lost race never clears.
- A signed-in viewer is `u:<userId>`. An anonymous reaction made earlier on the
  same device (`d:`) is adopted on the user's next change on that competitor, or
  removed if the user already reacted, so one person does not count twice. The
  snapshot's `mine` prefers the user's own row over the anonymous one.
- The window closes at the end of the event's local day plus 7 days; a daily
  in-process worker deletes per-viewer rows in bounded batches and is idempotent
  across replicas. `Event` has no end date, so the start date is used.
- Negative-reaction policy is enforced on write and hidden on read, so changing
  the policy later hides counts without deleting data.

## Consequences

- Positive: minimal retained personal data; cheap reads; one reaction per viewer.
- Negative: per-replica rate limits can be multiplied by the replica count;
  behind more than one proxy hop the IP bucket keys on the outer proxy and is
  shared;
  a viewer who clears storage can react again as a new viewer; multi-day events
  close their window relative to the first day.
- Follow-up: add a Redis-backed limiter if abuse is observed; add an end date to
  `Event` if multi-day windows matter.

## References

[Spectator reactions spec](../../specs/spectator-reactions.md),
[data protection](../../security/data-protection.md),
[ADR 0012](0012-competitor-favorite-notifications.md).
