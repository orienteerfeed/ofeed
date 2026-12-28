# Course climb in the category results header

- Status: implemented
- Issue: none (small display change)
- Owner: pending
- Related ADRs: none

## Goal and non-goals

Spectators see the course climb next to the length in the category results
header. No API, data model or print report changes.

## Current behavior and proposed behavior

Before: `2,9 km · 15 závodníků`. After: `2,9 km · 120 m · 15 závodníků`.
The control count, when known, stays before the competitor count.

## Acceptance criteria

- [x] AC-01: the header shows the climb in metres after the length.
- [x] AC-02: the course value takes precedence over the class value.
- [x] AC-03: the number follows the UI locale.

## Edge cases

A missing climb is omitted. A climb of 0 m is shown only when the course has a
length, using the shared rule in `apps/client/src/lib/course-info.ts`.

## API and data changes

None. The event query already returns both values. No personal data.

## Test plan

`EventResultsView.test.tsx` asserts the header text:
`pnpm --filter ./apps/client test`.

## Rollout and open questions

None.
