# Courses and controls

- Status: implemented
- Issue: pending
- Owner: pending
- Related: ADR [0031](../architecture/adr/0031-alternative-control-codes.md),
  [event data source](event-data-source.md),
  [class management](class-management.md),
  [readout result](readout-result.md),
  [radio controls](radio-controls-live-splits.md)

## Goal and non-goals

An organizer who runs an event in OFeed edits its courses and controls in
Settings › Courses & controls: codes, radio controls and an alternative code for a
replaced unit. Non-goals: positions on a map, leg lengths, creating forked
variants of a class, editing starts and finishes.

## Acceptance criteria

- [x] AC-01: the tab is shown to the owner or an admin when the data source is
      OFeed. The server refuses changes for every other source
      (`DATA_SOURCE_MISMATCH`).
- [x] AC-02: a control has a code, an optional alternative code, a name and the
      radio flag. A code is a positive whole number and belongs to one control, as
      a code or as an alternative code (`CONTROL_CODE_TAKEN`).
- [x] AC-03: a punch with the alternative code counts as a punch of the control. The
      original code stays valid. This holds for card readouts, receipts, card
      punches delivered through the punch API, and radio splits.
- [x] AC-04: a course has a name unique in the event, length, climb, the order of
      control codes and the classes that run it. Codes can be separated by commas,
      spaces, lines or dashes. Unknown codes are created and named beforehand.
- [x] AC-05: changing a code changes it in all courses.
- [x] AC-06: saving re-evaluates readouts already stored and says how many
      competitors changed. Results the change does not concern are not written.
- [x] AC-07: a control used by a course (`CONTROL_IN_USE`) and a course assigned to
      a class (`COURSE_IN_USE`) cannot be deleted. The dialog says why.
- [x] AC-08: the tab names classes without a course, because their readouts are not
      checked for missing controls.
- [x] AC-09: every change writes an audit record. Texts in en, cs, de, es, fr, sv;
      usable at 390 px.

## Edge cases

- Both units punched: the second punch is an ignored duplicate.
- Start, finish and the data of controls that stay (map text, score, free order)
  are kept. A crossing point follows the control before it and goes away with it.
  A leg length is kept only when the leg joins the same two controls; without all
  leg lengths the split distances are not shown.
- A new course gets the start and finish of the event when there is exactly one of
  each. Otherwise it contains only controls.
- Choosing a class moves it from its previous course. Classes that already run
  several variants keep them unless they are unchecked. Length, climb and the number
  of controls are copied to the class.
- A course file uploaded later replaces all courses, including manual changes.
  Radio flags and alternative codes are kept by control code; an alternative code
  that the file uses for a control of its own is dropped. The same file can be
  uploaded again after a manual change.
- A change increments the course revision, so an API synchronization with the old
  revision is refused instead of overwriting it.
- A course import itself does not re-evaluate stored readouts, as before.
- Two organizers editing one record: the event is locked, the later save wins.

## API and data changes

GraphQL query `eventCourses`; mutations `controlCreate`, `controlUpdate`,
`controlDelete`, `courseCreate`, `courseUpdate`, `courseDelete`, which return the id
and `updatedCompetitors`. Shared contracts in `packages/shared/src/models/course.ts`.
Migration `20261216200000_control_alternative_code` adds the nullable column
`Control.alternativeCode` with a unique index per event.

Privacy: courses stay readable only by the owner or an admin. Audit records contain
codes, course names and class ids, no personal data.

## Test plan

Server: codes, sequences, assignment, sources, deletion, audit, aliases in
evaluation, receipts and the ledger, re-evaluation, reimport. Client: parsing and
validation, dialogs, availability; e2e with a mocked API on desktop and mobile. Not
run against the real database.
