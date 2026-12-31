# Performance report

Issue: none linked yet (no GitHub issue was provided with the request).

## Goal

Explain one competitor's race beyond the final result: estimated relative time
losses per leg, strongest legs, position progression and a few deterministic
insights. Available to anyone who may read the published results and splits.

The user-facing name avoids "race" (product terminology); code and GraphQL
keep `raceReport`.

## Product behaviour

- Route `/events/{eventId}/performance-report/{competitorId}`, linked from the results
  list and split table. No account is required.
- A signed-in user with a linked ORIS account sees **My performance** on the event page
  when exactly one entry of the event matches their registration for the event
  year. Otherwise nothing is preselected; any competitor can be opened manually.
  Opening a report never asserts identity or ownership.
- The report has a competitor switcher within the class.

## Acceptance criteria

- Summary: finish time, position of ranked competitors, total estimated loss,
  time without estimated losses (labelled as an estimate, not an achievable
  result).
- Loss chart, three largest losses, strongest legs, position progression
  (first place on top), leg table, selectable legs, methodology on the page.
- Unavailable values are shown with a reason, never as zero.

## Access control

Authoritative source: `modules/visibility/event-visibility.policy.ts`
(ADR 0036), the same policy the MCP tools use.

| Situation | Response |
| --- | --- |
| Event missing, unpublished (non-staff), competitor not in event | `raceReport: null` (indistinguishable) |
| Splits waiting for publication or disabled | Official result only; splits are not queried |
| `Unordered` class | Official result without position; no analytics |
| `UnorderedNoTimes` class | No time, position or analytics |
| Event staff with `results.read` | Policy bypass, as elsewhere |

The client reads the report with `no-cache` and polls, so revoked publication
removes data. A poll that fails to reach the server keeps the loaded report
with a warning. Linking an ORIS account grants no additional access.

## Methodology

`modules/analytics/race-analytics.ts` is the only calculator, shared with MCP.

- Leg = control pair plus occurrence. Reference = best time of classified (OK)
  finishers. Performance index = median of `leg / best` over legs with at least
  3 classified times. Estimated loss = `max(0, leg - best * index)`.
- Totals need every leg to have a time and a sufficient reference sample.
- Time without losses is only given to classified finishers.
- Strongest legs: legs with `leg / best` below the competitor's index, ordered by
  the relative difference, at most 3.
- Share of loss = leg loss / total loss, only when the total is available.
- Position at a control = competition ranking (1, 2, 2, 4) of elapsed time among
  classified competitors with a time at that visit of the control, whatever
  control preceded it; the count is shown. On a repeated control, a competitor
  missing one of its visits is not ranked there. Withheld in the report when
  classified competitors ran different control sequences (forks, loops); MCP
  then ranks only those sharing the leg.
- Theoretical best is withheld unless every leg has a sufficient sample.
- Official position = competition ranking of OK competitors by final time.

## Supported formats

Individual ordered-course events. Relay, sprint relay, team and Score-O events
show an unavailable state.

## API

GraphQL only:

```graphql
raceReport(eventId: String!, competitorId: Int!): RaceReport
myRaceCompetitorId(eventId: String!): Int
```

The payload contract is `raceReportSchema` in `@repo/shared`.

## Edge cases

No splits (including DNS), incomplete splits, small classes, ties, DSQ/DNF and
running competitors, repeated controls, forks, late radio punches, zero or
negative leg times (treated as missing), classes above 1500 entries (unavailable
rather than truncated).

## Data protection

Derived per-person performance figures are personal data, including for minors.
Nothing new is stored or logged and nothing leaves the server beyond the
response; retention follows the underlying results. No external or AI service.

## Known limitations

- Estimates come from timing only and do not prove a mistake.
- Mass starts include following and waiting effects.
- Leg ranks include every competitor with a valid leg time, while best times use
  classified finishers only, so a rank 1 leg can be slower than a disqualified
  competitor's, and vice versa.
- Forked courses get no intermediate positions and often no totals (small
  samples on variant legs).

## Differences from other views

The report follows the central visibility policy, which is stricter than the
split views: those check only the split publication mode. An `Unordered` class
therefore shows splits but no report analytics.

The MCP analytics tools still read at most 1500 competitors of a class without
saying so; the report answers `CLASS_TOO_LARGE` instead.

## Test plan

Vitest: engine regression, report builder, access control (anonymous, staff,
unpublished, result modes, cross-event IDs), ORIS matching, GraphQL schema;
client component states and result-name links. Playwright
(`e2e/performance-report.spec.ts`): My performance, leg selection, competitor switch and
return to results, desktop light and mobile dark.

## Future extensions

History, athlete profiles, other identity providers (extend
`findLinkedRegistration`), sharing, head-to-head, relay, GPS, AI summaries.
