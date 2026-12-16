# Event print reports (Sestavy)

- Status: implemented
- Issue: pending
- Owner: pending
- Related ADRs:
  [0018](../architecture/adr/0018-event-core-and-versioned-rulesets.md),
  [0025](../architecture/adr/0025-start-list-publication.md)
- Related specs: [Event management MVP](event-management-mvp.md) (A6.4),
  [Start list revisions](start-list-revisions.md),
  [IOF XML export](iof-xml-export.md)
- Design: `docs/design/ofeed.pen`, screen `D · Event Management · Light` (side
  navigation, item "Reporty")

## Goal and non-goals

Organizers open one page, pick a report, see it in the browser exactly as it
will be printed, and print it or save it as CSV.

Non-goals: server-side PDF (the browser prints to PDF), direct printing to
receipt printers, relay and team results, custom report templates. Single split
receipts stay in the readout.

## Reports

| Report               | Groups             | Needs (with `reports.print`) |
| -------------------- | ------------------ | ---------------------------- |
| Start list           | class, club, start | `startlist.read`             |
| Results              | class, club        | `results.read`               |
| Split times          | class              | `results.read`               |
| Possibly on course   | reason             | `competitors.read`           |
| Outstanding payments | –                  | `payments.read`              |
| Cash desk closing    | session            | `payments.read`              |

## Acceptance criteria

- [x] AC-01 `/events/{eventId}/manage/reports` is open to event staff and linked
      from the organizer navigation as "Sestavy". Reports whose data the user
      may not read are not offered; the server checks again.
- [x] AC-02 The preview is the printed document: printing outputs the sheet
      only, on A4, with the group name and the table header repeated on every
      page. Split times print in landscape; long courses continue in another
      table. Every group can start on a new page.
- [x] AC-03 Report, grouping and class are in the URL, so a report can be
      reloaded and shared with another organizer.
- [x] AC-04 Results rank only `OK` with a time, ties share a place. A class with
      the mode `Unordered` prints without places, `UnorderedNoTimes` also
      without times, the same as the public results.
- [x] AC-05 "Possibly on course" lists everybody without a finish who has
      started (punch, split or status `Active`), should have started (start time
      passed), or whose start is unknown (no start time). Somebody marked
      `DidNotStart` with a punch is listed as started.
- [x] AC-06 CSV contains the same rows as the preview; cells that a spreadsheet
      would run as a formula are neutralized.
- [x] AC-07 All texts exist in en, cs, de, es, fr and sv.
- [x] AC-08 The start list and the results can run in one (default) or two
      columns of the A4 sheet. Groups flow through the columns like in a
      newspaper: a long group continues in the next column without its head (a
      head means a new group, so rows at the top of a column are a
      continuation); a head is never left alone at the bottom of a column. The
      print fills each column down to the bottom of the A4 page before the next
      one starts; the preview has no page height and balances the columns. The
      preview, the print and the URL (`columns`) agree.
- [x] AC-09 The break before the next group is chosen separately from the
      columns and applies to one column as well: right after the previous group
      (`none`, default), where it fits whole (`auto`), in a new column
      (`column`) or on a new page (`page`). `auto` is the saving between paper
      and readability: a group that fits a column whole but would be cut by the
      end of the current one moves to the next column, provided the current one
      is already at least half filled (`SMART_BREAK_MIN_FILL`); otherwise it
      flows on. A group taller than a column always flows. It is planned from
      the measured height of the groups at the printed column width, so it
      follows wrapped rows. With one column "new column" is a new page. The
      older link parameter `pages=true` means `breaks=page`.
- [x] AC-10 The start list can list the vacant start slots of the classes
      (`vacant=true`). They sit among the starts in time order, muted, as
      "vacant slot", after a competitor who starts at the same time, and are
      counted in the group facts. They are not listed when grouped by club.
- [x] AC-11 The start time of the start list is shown as the time of day
      `HH:MM:SS` (`time=clock`, default) or relative to start 00
      (`time=relative`) as `minutes:seconds`.
- [x] AC-12 The start list for the starter (group by start) is divided by start
      intervals. Each interval has its own line with the time relative to start
      00 ("12:00", the first one "Start 00"), the time of day and the number of
      competitors, also of vacant slots when they are shown. Competitors without
      a start time come last. An interval is not cut by the end of a page or
      column. The type is smaller and the rows tighter than in the other
      reports, to save paper. The sheet leaves the start time out of the rows;
      the CSV has it there and has no interval lines.

## Rules

- **Who is in a start list.** Everybody except `Cancelled`, `DidNotEnter`,
  `Moved`, `MovedUp`.
- **Start.** The corridor of the class in the published start list revision
  (with several starts "start · corridor"), otherwise the start name of the
  class. The overview of a start list revision (by interval, by class) prints
  from the start list page with the same sheet.
- **Results.** Competitors without a result yet are left out and counted.
- **Split times.** Aligned to the course of the class. Without one common course
  (no course, or course variants) every cell also shows the control code.
- **Payments.** Open orders (not rejected or cancelled) whose receipts in the
  order currency do not cover the total. Orders marked paid before receipts
  existed count as settled, as in the race office.
- **Times** are shown in the event time zone.
- **Relative start time** is the start minus start 00 of the published start
  list (otherwise the event date and time) as `M:SS`. Minutes are not wrapped at
  60 (`125:00`); a start before start 00 has a minus (`-1:00`).
- **Vacant slots** are the reserved slots of the classes (`StartSlotVacancy`).
  They are CSV rows as well, so the CSV equals the preview.
- **Layout** (columns, breaks, time format, vacant slots) is only for the
  reports that offer it: columns for start list and results, time format and
  vacant slots for the start list. Narrow columns wrap names and clubs but never
  registration, card and times. Two columns is the most: in three the tables of
  A4 portrait do not fit.

## Edge cases

- "Possibly on course" is a working aid, not proof: it can only know what
  reached OFeed. The sheet says so and prints the time it was made.
- A stored start list revision that cannot be read does not block the report;
  starts are then taken from the classes and a warning is logged.
- Classes whose competitors belong to teams are left out of results and split
  times and named in a note.

## API and data changes

GraphQL (first-party): query `eventReport(eventId, type)` in
`apps/server/src/modules/event-report`. The cash desk closing uses the existing
`GET /rest/v1/operations/events/{id}/cashdesk-sessions`. No migration. The
report also returns `zeroTime` (start 00) and, for the start list only,
`vacancies` (`classId`, `startTime`).

**Personal data (GDPR).** Sheets contain names, clubs, registration and card
numbers; registration numbers contain the birth year. Contact e-mail, phone and
payer details are never returned. Printed and saved copies leave OFeed:
organizers are responsible for storing and shredding them. The payments and
on-course sheets are marked "internal, do not post".

## Test plan

- Server: `apps/server/src/modules/event-report/__tests__`.
- Client: `apps/client/tests/pages/Event/Reports`, e2e
  `apps/client/e2e/organizer-reports.spec.ts` (mocked API, print media).
