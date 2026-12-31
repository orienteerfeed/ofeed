# Cross-Class Duel

Status: implemented. No GitHub Issue was supplied for this work.
Related: [split duel](split-duel.md), [competitor favorites](competitor-favorites.md),
[registration follows](registration-follows.md), [MCP integration](mcp-integration.md),
ADR 0036 (central visibility policy).

## Goal

Compare competitors of different classes of one event on the course legs they
really share. Czech label: "Duel napříč kategoriemi". The existing class duel
is unchanged.

## Product behaviour

- Fourth view of the Splits tab, addressed by `?tab=splits&splitView=cross-class`.
  It works on the whole event; the category switcher is hidden while it is active.
  Relay events keep the existing "relay splits coming soon" message.
- One competitor is the **reference**; up to 7 others can be added (8 in total).
- A searchable picker lists every competitor with timed splits in every class
  whose split analysis the viewer may see: name, class, club, favorite mark and
  the number of potentially shared legs with the reference. It filters by
  "My result", favorites and all, and renders at most 100 rows at a time.

### Personalized selection

- `myCrossClassDuelCompetitorIds(eventId)` uses the same identity rule as the
  class duel: linked ORIS account, exactly one ORIS OB registration for the
  event year, exact registration match; only ORIS or manually managed events.
  No name or card-number matching.
- Exactly one match is preselected as the reference and marked "My result".
  Several matches are offered for manual choice.
- Favorites are the existing ones (`EventFavoritesProvider`): explicit event
  favorites plus athlete follows for accounts, browser storage for guests.
  Favorites that may share legs with the reference are preselected, most shared
  legs first, up to the limit. The view says how many more were left out.
- The first explicit add or remove freezes the selection; later data never
  overrides it. Duel selection never changes favorites.

## Leg identity and matching

Single implementation: `apps/server/src/modules/analytics/cross-class.ts`.

A leg joins two consecutive punch points of a course, in that direction:

- controls by control code (alternative codes resolve to their control, ADR 0031);
- start and finish only from course data, by the code of the start/finish control
  (the class start name is part of the start identity). There is no generic
  start or finish;
- crossing points and marked-route ends between two controls are part of the
  identity, so a leg with a compulsory passage differs from one without.

Course positions do not matter: leg 2 of H21 can be leg 3 of H35.

### Where the control sequence comes from

1. **Course data** (class course, course variants, or the event course named like
   the class). The recorded splits must either contain the whole course in order
   (additional punches are ignored) or be a part of it in order (radio splits).
   A control is used only when it can be assigned to exactly one course position.
   A leg has a time only when both its ends are assigned. If several variants
   fit, only legs they agree on are used.
   A variant covered completely does not outrank one covered only in part,
   because radio splits of a longer variant can look the same. Where one variant
   is contained in another, the legs they differ in are therefore never used.
2. **Recorded sequence**, only for classes without any course: status `OK` and
   the number of splits equals the class control count. No start or finish legs.
3. Otherwise the competitor is not compared and the reason is shown.

Free-order (`randomOrder`) courses are not supported.

The finish leg needs status `OK`, as in the class duel.

### Repeated legs

If the same leg occurs once on both courses it matches. If either course runs it
more than once, occurrences are matched only when both competitors have an
identical leg sequence; otherwise the leg is excluded and counted as ambiguous.

## Comparison rules

- **Shared with reference** (default): reference legs, in reference course order,
  that at least one other selected competitor ran. A missing value is "—".
- **Shared by all**: legs with a valid time for every selected competitor.
- Ranks exist only with two or more valid times; equal times share a rank.
- Difference = competitor − baseline; negative means the competitor was faster.
  Relative difference = difference / baseline. The baseline is the reference
  (default) or the fastest selected time on the leg.
- The largest loss of each competitor relative to the fastest is marked with text
  for screen readers, not only colour.
- Group summary: totals, difference and relative difference to the reference and
  fastest legs (ties count for every tied competitor), over the legs shared by all.
- Pairwise summary: the same against the reference over that pair's own legs,
  with leg count and won / lost / tied. Pair totals of different pairs are not
  comparable and are labelled with their leg count.
- Totals are sums of selected legs. They are not finish times, class places,
  a cross-class result or race positions.

## Chart

Cumulative difference to the reference (zero line) over the legs shared by all,
in reference course order. The x axis is the sequence of shared legs, not the
race. Original cumulative race times are never compared.

## Security and publication

- `resolveEventVisibility` / `resolveClassVisibility` per requested class: split
  publication mode and time, class result mode (unordered classes are excluded
  for spectators) and current staff permissions. Platform admin role alone does
  not bypass it here.
- Splits are queried only for competitors that passed the check.
- Every competitor must belong to the event. Foreign and unknown IDs are reported
  identically as `UNAVAILABLE`; restricted classes as `NOT_PUBLISHED`, without
  names or times. An unavailable reference rejects the request.
- Favorites and identity never widen access. No server cache; the client uses
  `no-cache` and polls every 30 s, so revoked publication removes data.
- GDPR: no new personal data, persistence or retention. Responses contain only
  data already public for the event, or visible to staff.

## API

GraphQL (contract: `packages/shared/src/cross-class-duel.ts`):

- `crossClassDuel(eventId, referenceCompetitorId, competitorIds)`: 1–7 other IDs,
  duplicates removed.
- `crossClassDuelCandidates(eventId, referenceCompetitorId)`: classes with
  access and potential shared legs, and competitors of accessible classes
  (at most 5000). Uses course data only, no splits.
- `myCrossClassDuelCompetitorIds(eventId)`: signed-in users only.

MCP: `compare_across_classes` (`analytics:read`), same service.
`compare_competitors` is unchanged.

No database changes.

## Known limitations

- Events without course data need a class control count; start and finish legs
  are then missing.
- Potential shared-leg counts come from courses, so they are unknown without
  course data and can exceed the legs with times.
- Following, mass starts and different start times affect leg times.
- Two physically different places recorded with the same code in one event
  cannot be told apart.

## Test plan

- Analytics: `analytics/__tests__/cross-class.test.ts`.
- Service: `split/__tests__/cross-class-duel.service.test.ts` (publication,
  cross-event IDs, identity, limits); existing duel, MCP catalog and schema tests.
- Client: `tests/pages/Event/cross-class-duel.utils.test.ts`, Playwright
  `e2e/cross-class-duel.spec.ts` (desktop and mobile).
