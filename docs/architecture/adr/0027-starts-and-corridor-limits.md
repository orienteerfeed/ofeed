# 0027: Starts as a class property and corridors with an optional limit

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Start list revisions](../../specs/start-list-revisions.md); issue pending

## Context

An event can have several starts (as in MeOS) and a corridor can start more than
one competitor in a start interval; classes start side by side, one after
another or interleaved. The draw engine (ADR 0018) allowed one competitor per
corridor and time. Organizers also need to see overloaded intervals, classes
starting to the same first control, gaps in a class grid and clubmates one after
another. `Class.startName` already exists, is filled by the IOF XML import and
is read by exports and reports.

## Considered options

1. A `Start` table with a position and its own corridors: a migration on the
   shared database, and every importer would have to map names to rows.
2. The start is the distinct `Class.startName`; corridors point to it with the
   existing `startLocationId` of the revision configuration.
3. Keep one start and only raise the corridor capacity: does not model two
   physical starts or first control conflicts between them.

## Decision

Option 2. No migration. A corridor holds any number of competitors unless
`maxPerStart` limits it; the allocator honours the limit, a manual overrun is a
warning. The first control is compared only within one physical start. The pure
rules (`start-grid.ts` in `@repo/event-core`) are shared by the validator, the
late-entry insertion and the client overview, so findings and the page cannot
disagree. The engine version is `1.1.0`.

## Consequences

- Old revisions stay readable (new configuration fields default); the same seed
  gives different times with the new engine.
- Renaming a start in the class settings does not move an existing revision;
  the next draw rejects a class whose start differs from its corridor's start.
- A start has no location or position of its own; that needs a table later and
  would supersede this decision.
- GDPR: no new personal data; revisions still store ids only.
