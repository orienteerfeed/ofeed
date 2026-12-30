# Course length and climb from MeOS MOP

- Status: implemented, not yet verified against a real MeOS
- Issue: none (requested directly)
- Owner: pending
- Related ADRs: none

## Goal and non-goals

Events fed only by MOP show the course length and climb of a category.
MOP does not create courses; course definitions still come from IOF CourseData
or the course import.

## Current behavior and proposed behavior

Before: OFeed ignored `len` and `climb` on `<cls>`. After: it stores them in
`Class.length` and `Class.climb`.

## Acceptance criteria

- [x] AC-01: a new or existing category gets `len` and `climb` in metres.
- [x] AC-02: a missing or invalid value keeps the stored one.
- [x] AC-03: a category with an assigned course, course variants or a course
      import identity is not changed by these values.

## Edge cases

MeOS omits zero and unknown values, so clearing a value in MeOS does not reach
OFeed. Values above 1 000 000 m are ignored.

## API and data changes

`POST /rest/v1/meos/mop` reads two more attributes. No migration and no personal
data.

## Test plan

`meos.parser.test.ts` and `meos.service.test.ts`:
`pnpm --filter ./apps/server test`. Manually verify with a real MeOS before race
use.

## Rollout and open questions

None.
