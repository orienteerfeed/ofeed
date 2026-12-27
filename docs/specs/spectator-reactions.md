# Spectator reactions on result rows

- Status: proposed
- Issue: [#707](https://github.com/orienteerfeed/ofeed/issues/707)
- Owner: pending
- Related ADRs: [0035](../architecture/adr/0035-spectator-reactions-aggregates-and-pseudonymous-viewers.md)

## Goal and non-goals

Spectators react to a competitor's result row with one of eight reactions
(`like`, `heart`, `fire`, `rocket`, `hat`, `bomb`, `seeNoEvil`, `dislike`). Five are
positive (`hat` is "hats off"), three are negative (`bomb`, `seeNoEvil`, `dislike`).
The earlier `poop` reaction was retired: migration `20261226100000_spectator_reactions_hat`
deletes its rows (they are not re-mapped to a positive reaction) and keeps all other counts.
Every client sees per-row counts and a short flight animation when anyone
reacts. Organizers control reactions per event.

Non-goals: comments, per-reaction user lists, relay and club result views
(category results only), notifications, moderation tooling.

## Current behavior and proposed behavior

Result rows are read-only. Proposed: a minimal summary (up to three
overlapping emoji and the total) with no text and no extra line. Below `lg`,
where the club is shown under the name, it sits beside the club name; from `lg`
(club in its own column) it follows the competitor name. Clicking or tapping the
summary opens a read-only popup that lists every received reaction below each
other with its count (most frequent first, the viewer's own reaction in bold);
it also works after the reaction window closed. Reacting is a separate path: a
picker opens by hovering the name for 600 ms (mouse) or long-pressing the row
(touch, 450 ms). Live counts and flights come through a GraphQL subscription.

Observed facts that differ from the issue text: the rows are not 52 px and the
reaction UI must not change their height at any breakpoint (verified against a
reactions-off baseline on desktop and at 320 px). There is no per-event end
date, so the reaction window counts from `Event.date`.

| Input | Behavior |
| --- | --- |
| Mouse | Resting on the name (moving less than 8 px) for 600 ms opens a non-modal picker above the pointer; focus is not moved. It closes 250 ms after the pointer leaves both the name and the picker, on Escape, on scroll or on a click elsewhere. After choosing or dismissing it, hover intent stays off until the mouse really moves. |
| Touch | Long-press on the row (450 ms), slide to choose, release to send. |
| Click / tap on the summary | Read-only breakdown popup (emoji, name, count per reaction); Escape or a click elsewhere closes it. While it is open the hover picker does not open. |
| Keyboard | Every row has a screen-reader-only icon button that becomes visible on focus (no text); Enter opens the picker with focus inside. The summary itself is a separate button opening the breakdown. |

## Acceptance criteria

- [ ] AC-01: Long-press (450 ms) opens the picker without text selection, scroll
      jump or iOS callout; movement over 8 px before the threshold cancels and
      scrolls. The picker stays inside the viewport at 320 px.
- [ ] AC-02: One active reaction per viewer and competitor: choosing another
      replaces it, choosing the same removes it.
- [ ] AC-03: Other clients show the change within 2 s; counts converge after a
      reconnect (the subscription starts with a full snapshot, plus a 60 s
      snapshot refresh).
- [ ] AC-04: Animations use transform and opacity only, never block input,
      respect `prefers-reduced-motion` (150 ms count highlight instead), run
      only for visible rows and a visible tab, max 12 concurrent, bursts merge
      into "×N".
- [ ] AC-05: Organizer settings per event: reactions on/off, negative policy
      (`ALLOW`, `YOUTH_POSITIVE_ONLY` default, `POSITIVE_ONLY`), require sign-in.
      Positive-only hides bomb, see-no-evil and dislike (server rejects them
      and hides existing counts).
- [ ] AC-06: Anonymous viewers may react unless sign-in is required; abuse is
      limited per viewer key and per IP.
- [ ] AC-07: No API exposes who reacted. Per-viewer records are deleted by a
      daily job once the window (end of the event's local day + 7 days) closes;
      aggregates stay.
- [ ] AC-08: Labels for all reactions and the settings in en, cs, de, fr, es, sv.
- [ ] AC-09: Keyboard: an icon-only button, visible on focus, opens the picker
      menu (arrows, Enter, Escape); the summary is a separate button opening the
      read-only breakdown. No visible text such as "React" is rendered in the
      results table.
- [ ] AC-10: Clicking the summary lists each received reaction with its count,
      stacked vertically, also after the reaction window closed.

## Edge cases

- Concurrent taps by one viewer: compare-and-set on the per-viewer row, only the
  winner changes the aggregate; counts never go below zero.
- Policy changed to positive-only after negative reactions exist: counts are
  hidden by the read path, not deleted.
- Event unpublished, disabled or window closed: mutation returns 404/403, the
  summary stays hidden when disabled. The snapshot carries `windowOpen`; once it
  is false the client keeps counts visible but read-only (no picker, no
  long-press).
- Missing or malformed viewer key: rejected. Signed-in viewers use `u:<userId>`;
  an anonymous reaction from the same device is adopted on the next change (or
  removed if the user already reacted).
- Forged `x-forwarded-for` or rotated viewer keys: the IP is the last forwarded
  entry, and per-competitor and per-event caps bound the rest.
- DST and timezone: the window closes at local midnight of the event day + 8
  days in `Event.timezone` (invalid zone falls back to UTC).
- Redis absent: subscription works per replica; rate limiting is per replica.
- Class lists republish on every competitor update, so counts use their own
  topic and are not part of `CompetitorRef`.

## API and data changes

GraphQL (HTTP for mutations): `eventReactions(eventId)`,
`setCompetitorReaction(eventId, competitorId, reaction)` (`null` clears),
`reactionsUpdated(eventId)` subscription (batched every 500 ms: absolute counts
for changed competitors plus bursts), `eventReactionSettings`,
`updateEventReactionSettings` (permission `event.update`, audited).
The viewer key travels in header `x-ofeed-viewer-key`.

Prisma: `Event.reactionsEnabled`, `reactionsNegativePolicy`,
`reactionsRequireSignIn`; `CompetitorReaction` (per viewer, deleted after the
window) and `CompetitorReactionCount` (aggregate). Migration
`20261225120000_spectator_reactions`. Shared contract:
`packages/shared/src/reactions.ts`.

Personal data: the viewer key is a random UUID per device (stored SHA-256
hashed server-side) or the user id. No IP, user agent or fingerprint is stored;
the IP is a transient rate-limit key in memory. See
[data protection](../security/data-protection.md#spectator-reactions).

## Test plan

- Server (`apps/server/src/modules/reactions/__tests__`): policy and window,
  rate limit, batcher, service (set/replace/clear, de-duplication, policy,
  sign-in, window, rate limit, broadcast), cleanup; GraphQL schema snapshot.
  `pnpm test:server`.
- Client (`apps/client/tests`): long press, reduced motion, aggregation,
  picker placement and keyboard, flight keyframes and ×N, summary rendering,
  viewer key. `pnpm test:client`.
- Browser check with two sessions at 320 px (see PR).

## Rollout and open questions

Migration adds columns with defaults (reactions on, youth positive-only), so
existing events get reactions on deploy. Rollback: disable per event, or drop the
tables. Open: a public privacy notice page does not exist in the app yet; the
local-storage key is documented in data-protection.md only. Real-device check
of iOS long-press and scroll blocking is still required.
