# 0031: Alternative control codes

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Courses and controls](../../specs/course-management.md)

## Context

A timing unit can fail and be replaced by one with another code while the event
is running. Cards then hold the code of the replacement, and OFeed evaluates the
run as `MissingPunch` although the control was visited. Some competitors have
already punched the original unit, so renaming the control would break theirs.
Codes are compared in many places: readout evaluation, receipts, radio columns,
notifications, reports, anomaly analysis, IOF export and OResults.

## Considered options

1. Rename the control: punches of the original unit stop being valid.
2. Two codes in the timing engine and in every consumer of splits: each place that
   compares codes has to know both.
3. Translate the punched code to the code of the control where punches enter the
   evaluation.

## Decision

- `Control.alternativeCode` is one optional code of a replacement unit. The
  original code stays valid.
- Punches are translated at two boundaries: in the context that evaluates card
  readouts (results and receipts), and where the punch ledger writes splits.
  `Split.controlCode` is always the code of the control, so nothing after it
  changes. `packages/event-core` does not know alternative codes.
- Evidence is never rewritten: `CardReadout.evidence` and `Punch.controlCode`
  keep the code of the unit that was punched.
- A code means one control. The service checks codes and alternative codes of the
  event together under the event lock; the database enforces unique alternative
  codes. If a course import adds a control whose code is an alternative code
  elsewhere, the real control wins.
- A change of courses or codes evaluates stored readouts before and after it, and
  writes only competitors whose evaluation differs.

## Consequences

- A replacement can be set at any time, also after the cards were read.
- A status corrected by hand survives a change that does not concern that run. A
  change that does concern it replaces the correction, except the organizer
  statuses kept by every readout (such as disqualified).
- Evaluating all readouts of an event twice costs reads within one transaction
  that holds the event lock. Contexts are loaded in batches for that reason.
- A control has one alternative code. A second replacement needs a new decision.
- Alternative codes also apply in events with other data sources once set; only
  OFeed events offer editing them.

## Validation

Unit tests of the translation, evaluation, receipts, ledger projection and
re-evaluation. Not run against a real database.
