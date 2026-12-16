# Create, edit and delete event classes

- Status: implemented
- Issue: pending
- Owner: pending
- Related: [event data source](event-data-source.md),
  [class deletion](class-deletion.md),
  ADR [0022](../architecture/adr/0022-event-data-source.md)

## Goal and non-goals

An organizer who runs an event in OFeed creates its classes by hand in Settings ›
Classes instead of importing them. Non-goals: assigning a course to a class,
length and climb (see [courses and controls](course-management.md)), copying
classes from another event.

## Acceptance criteria

- [x] AC-01: with data source OFeed the tab has "Add class" and the row menu has
      "Edit"; both open a dialog with all class settings of the table. Delete is in
      the row menu and in the dialog and keeps its confirmation.
- [x] AC-02: only the name is required. It is trimmed, at most 191 characters and
      unique in the event regardless of letter case.
- [x] AC-03: the server refuses creating and renaming for every other source
      (`DATA_SOURCE_MISMATCH`), because that source would rename or recreate the
      class. Other settings stay editable as before.
- [x] AC-04: without a data source the tab says that classes can be created after
      choosing OFeed.
- [x] AC-05: invalid fields are named next to the field and the first one gets the
      focus; a refused save keeps the dialog and its values.
- [x] AC-06: only the event owner or an admin can do it. Creating, renaming and
      deleting a class writes an audit record.
- [x] AC-07: texts in en, cs, de, es, fr, sv; usable at 390 px.

## Edge cases

- Two requests with the same name: the event row is locked, the second one gets
  `CLASS_NAME_TAKEN`.
- A class already above its limit can be edited while the limit stays the same.
- Maps and radio columns of a class without an assigned course use the course with
  the same name, so a rename can change it. Card readouts use only an assigned
  course; the dialog refers to the tab Courses & controls.
- Fees such as 19.99 were refused because of binary rounding; fixed for the table
  as well.

## API and data changes

GraphQL `classCreate(input: CreateClassInput!): Class!` and optional `name` in
`UpdateClassInput`. Shared contracts `classCreateInputSchema` and
`classUpdateInputSchema`. No migration.

## Test plan

Server: creation, sources, duplicate names, validation, authorization, rename,
audit. Client: form conversion and validation, dialog, availability by source; e2e
with a mocked API on desktop and mobile. Not run against the real database.
