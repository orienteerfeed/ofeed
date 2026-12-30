# Split table

## Goal

The "All" view of the Splits tab shows every leg and cumulative time of one
class. It follows the visual language of the category results table so both
tabs read as one product.

No GitHub issue is linked yet.

## Acceptance criteria

- AC-01: Flat table like the results table: header row on `surface` with
  `text-xs` muted labels, `h-11` rows separated by a line, row hover on
  `surface`, bold right-aligned rank, numbers right-aligned and tabular. No
  card wrapper and no boxed time cells.
- AC-02: Each control cell shows the leg time with its leg rank and, below it
  in smaller muted text, the cumulative time with its rank.
- AC-03: Highlights use text colour only: fastest leg green, leading
  cumulative time blue, significant / major / critical deviation (1.5σ /
  2.5σ / 4σ of the runner's own average leg loss) warning, error, and error on
  a light error tint. A legend with coloured dots sits under the table.
- AC-04: The finish column shows the finish leg (last control to finish)
  with its rank, the fastest in green, and below it the cumulative finish time
  with the result rank, the winner in blue, like every control column.
- AC-05: Every column except the competitor is sortable from its header; the
  active column shows its direction and sets `aria-sort`. A slim toolbar with
  the sort summary and "Reset sort" appears only when the sort is not the
  default (rank ascending).
- AC-06: With few controls the table fills the container width (control
  columns share the extra space); with many it scrolls horizontally with rank
  and competitor pinned.
- AC-07: Leg, cumulative, finish-leg and finish-time cells share one tooltip
  layout: what the time is; the loss to the fastest leg or to the leader, or,
  for the best time, the lead over the next runner; the deviation note for
  flagged legs; and, when the viewer has favourites in the class, the loss
  (+) or lead (−) against each favourite (closest first, at most eight). A
  favourite is compared on a leg only if they ran the same pair of controls
  (at any position, so forked courses work), on a cumulative time only with
  the same controls from the start, on the finish leg only from the same last
  control; finish times are always compared.

- AC-08: The club is always shown under the competitor name, on mobile in
  very small muted text. Long club names are truncated; the competitor column
  keeps its width. The mobile name popover shows the full club.

## Edge cases

- Runners without a valid result (DNF, MP, DSQ) are muted, keep their status
  in the rank column and are not ranked on legs, cumulative times or the
  finish leg.
- Missing punches render `-`.
- Forked or radio-only sequences keep their recorded split indexes.

## Test plan

- Vitest `tests/pages/Event/split-comparison.utils.test.ts`: leg, cumulative,
  finish-leg and finish matching, favourite loss/lead ordering, signs.
- Vitest `tests/pages/Event/splits-views.test.tsx`: highlight data states,
  finish-leg rank and finish time, favourites in the tooltip, full-width table style, reset sort visibility and
  `aria-sort`, sorting every column.
- Playwright `e2e/results.spec.ts`: mobile splits table headers and fastest
  leg marker.
