# Split duel

Issue: [#694](https://github.com/orienteerfeed/ofeed/issues/694).

## Goal

Compare the published leg times of selected competitors within one class.

## Acceptance criteria

- All and Duel are separate views alongside the existing chart. All is the
  default and displays the complete splits table. Duel remembers the selection
  when switching views within the current class.
- The Duel view offers a searchable multi-select. Selecting at least two
  competitors shows one column per selection and one row per leg, including
  the finish leg. Competitors can be added or removed while the duel is shown.
- Show crossed swords on the Duel tab and open the competitor picker by
  default. For a signed-in user with a linked ORIS account, preselect their
  unique class entry when its registration matches the cached ORIS
  OB registration for the event year. Leave the selection empty when there
  is no OB registration or multiple OB numbers. An explicit selection or
  removal takes precedence over the automatic default.
- Each cell stacks leg time and cumulative time with separate tie-aware ranks
  among the selected competitors. Use green text for the fastest leg, blue
  text for the best cumulative time and red text for the largest relative loss.
  Keep cell backgrounds neutral.
- A leg with at least two valid times uses the fastest selected time as its
  baseline. Tied winners are all highlighted. Each slower time shows the
  percentage lost relative to that baseline.
- For each competitor, highlight the largest positive percentage loss when it
  exceeds at least one other comparable leg for that competitor.
- Missing or mismatched control data shows a dash. Compare only the same
  sequence positions and control-to-control endpoints, including repeated
  controls. A valid cumulative time can appear when the incoming leg time is
  missing. Single valid times display without competitive highlighting.
- The selection stays within the current class. The authenticated
  `mySplitDuelCompetitorId(classId)` query returns only the matching competitor
  ID for accessible split results. It uses existing linked identities and
  registration cache records. There are no persistence changes.

## Test plan

Verify comparison math, ties, missing controls and finish times with unit
tests. Cover account matching, ambiguous registrations and unpublished data
on the server. Verify immediate selection, switching views and removing a
preselected competitor at desktop and mobile widths.
