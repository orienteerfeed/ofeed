# Regulatory traceability

Maps competition rules to the code that enforces them and the tests that cover
them. "Covered" means an automated test exercises the rule; it is **not** a
claim of federation approval or full compliance. Rulesets marked `PARTIAL`
never report a start list or result as compliant
([ADR 0018](../architecture/adr/0018-event-core-and-versioned-rulesets.md)).

Sources (valid from 2026-02-01): Pravidla OB 2026 (CZ), Směrnice A pro
ražení 2026 (CZ-A), Soutěžní řád 2026 (SŘ).

## CZ OB 2026 (`cz-ob` 2026.1, support: PARTIAL)

| Rule | Interpretation | Implementation (`packages/event-core/src`) | Tests | Status |
| --- | --- | --- | --- | --- |
| CZ 7.6 | One class per competitor per event | reference only (`competitor.singleClass`) | – | not enforced |
| CZ 10.1 | Equal interval within a class | `startlist/validator.ts` | `startlist/validator.test.ts` | covered |
| CZ 10.2 | Draw per class; shared course gap ≥ 2× longer interval | `startlist/allocator.ts`, `startlist/validator.ts` | `startlist/validator.test.ts` | covered |
| CZ 12.13 | Time limit (usually 200 %) | `timing/result.ts` (`OVER_TIME`, needs `timeLimitMs`) | `timing/result.test.ts` | covered; default % not applied automatically |
| CZ 16.5 | Codes 31–599, no rotationally confusable codes | `rules/registry.ts` (`validateControlCode`) | `rules/registry.test.ts` | covered |
| CZ 17.4 | Missing punch disqualifies unless proven (referee) | `timing/result.ts` (`MissingPunch`, `ACCEPT_MISSING_PUNCH`) | `timing/result.test.ts` | covered |
| CZ 17.6 | Wrong order disqualifies | `timing/course.ts`, `timing/result.ts` | `timing/course.test.ts`, `timing/result.test.ts` | covered |
| CZ 19.7 | Late by own fault: scheduled start counts | `timing/result.ts` (`lateStartOwnFault`) | `timing/result.test.ts` | covered |
| CZ 19.8 | Late by organizer fault: new start time | `timing/result.ts` (`lateStartOwnFault: false`) | `timing/result.test.ts` | covered |
| CZ 21.9 | Whole seconds | `rules/registry.ts` (`allowedPrecisions: ['SECONDS']`, `resolveTimingPrecision`), `timing/result.ts` | `rules/registry.test.ts`, `timing/result.test.ts` | covered |
| CZ 21.11 | Result time = finish − start | `timing/result.ts` (duration truncated, not instants) | `timing/result.test.ts` | covered |
| CZ 22.2 | Ties share the place, following places skipped | `timing/ranking.ts` | `timing/ranking.test.ts` | covered |
| CZ 22.5 | No place for DSQ/DNF | `timing/ranking.ts` | `timing/ranking.test.ts` | covered |
| CZ-A 1 | Approved systems: mechanical, SI contact, SI Air+ | `rules/registry.ts` (`isPunchingSystemAllowed`) | `rules/registry.test.ts` | covered |
| CZ-A 9 | Backup evidence only in exceptional proven cases | referee decisions only; never automatic | `timing/result.test.ts` | covered (no auto-accept) |
| CZ-A 11 | Not punching the finish unit disqualifies | `timing/result.ts` (missing finish after readout) | `timing/result.test.ts` | covered |

## Soutěžní řád 2026 (competition profiles)

| Rule | Interpretation | Implementation | Tests | Status |
| --- | --- | --- | --- | --- |
| SŘ II.1.5, IV.2.4 | No two competitors of one club consecutively (MČR, ŽA) | `rules/competitions.ts`, `startlist/strategies.ts`, `startlist/validator.ts` | `rules/competitions.test.ts`, `startlist/strategies.test.ts`, `startlist/validator.test.ts` | covered |
| SŘ IV.1.4, IV.2.6, IV.3.5 | Long-distance interval by entrants (≤25: 5 min … >55: 2 min); middle 2, sprint 1 | `rules/competitions.ts` (`validateClassInterval`) | `rules/competitions.test.ts` | covered |
| SŘ IV.2.4 | ŽA long/middle start lists drawn centrally | profile `supported: false` | `rules/competitions.test.ts` | unsupported: import required |
| SŘ II (MČR) | Multi-round championships | profile `supported: false` | `rules/competitions.test.ts` | unsupported |
| Regional rules | Delegated to regional regulations | `CZ_REGIONAL` profile without extra constraints | `rules/competitions.test.ts` | partial |

## Not covered

- IOF rules (`iof-foot` is `UNSUPPORTED`).
- Physical SPORTident hardware behaviour: protocol tests use the simulator and
  redacted frames only ([SPORTident protocol](../architecture/sportident-protocol.md)).
- Approval of OFeed as a timing system by the federation.
