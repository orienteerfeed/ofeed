# 0025: Start list publication and locking

- Status: proposed
- Date: 2026-12-15
- Deciders: pending
- Issue / spec: [Start list revisions](../../specs/start-list-revisions.md); issue pending

## Context

Start times are read from `Competitor.startTime` everywhere: results, readout
evaluation, entry availability, the board and the IOF XML export. The draw
engine (ADR 0018) produces whole start lists that need drafts, review and a
reproducible record. Vacant slots are `StartSlotVacancy` rows that entries claim
under the event lock (spec start-slot-integrity).

## Considered options

1. Read start times from the published revision: one source, but every consumer
   and every import would have to change.
2. Keep `Competitor.startTime` as the live value and treat publication as a
   projection of an immutable revision into competitors and vacancies.
3. Write generated times directly to competitors: no drafts, no review, no
   record of how the list was made.

## Decision

Option 2.

- A revision is the record of one draw: configuration, seed, ruleset version,
  assignments, vacancies and findings. It holds ids, no names.
- Publishing projects it in one transaction under the event lock and refuses
  the whole operation rather than skipping single competitors.
- A draw overwrites the start time of every configured competitor, so it is
  opt-in: only data sources `OFEED` and `ORIS` may use it. This follows the rule
  for new channels in ADR 0022 and rules out an import fighting the start list.
- Even then OFeed draws only while no other application made the start list: an
  uploaded IOF XML StartList or start times without a published OFeed revision
  refuse the draw and the publication (`START_LIST_EXTERNAL`).
- The lock freezes existing start times against office edits. It does not stop
  the race: late starts from the start, vacant slots and class changes continue.
- A lock is not released. A newer revision replaces it, which needs the
  permission to lock and an explicit flag.
- Optimistic concurrency uses a hash of assignments and vacancies, so no version
  column is needed.

## Consequences

- Positive: existing consumers work unchanged; history and reproducibility;
  no migration.
- Negative: after publication the live times may differ from the revision
  (late starts, late entries), so the revision must not be read as the current
  start list.
- Negative: correcting one start time under a lock needs a new revision that
  keeps the others.
- Follow-up: organizer UI; entries into `StartList` classes before the draw.

## References

- [0018](0018-event-core-and-versioned-rulesets.md),
  [0019](0019-organizer-tenancy-and-rbac.md),
  [0022](0022-event-data-source.md)
