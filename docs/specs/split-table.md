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
- AC-04: Finish leg (last control to finish) shows its time, rank and loss to
  the fastest finish leg; the fastest is highlighted green.
- AC-05: Every column except the competitor is sortable from its header; the
  active column shows its direction and sets `aria-sort`. A slim toolbar with
  the sort summary and "Reset sort" appears only when the sort is not the
  default (rank ascending). On mobile the toolbar also holds "Show clubs".
- AC-06: With few controls the table fills the container width (control
  columns share the extra space); with many it scrolls horizontally with rank
  and competitor pinned.

## Edge cases

- Runners without a valid result (DNF, MP, DSQ) are muted, keep their status
  in the rank column and are not ranked on legs, cumulative times or the
  finish leg.
- Missing punches render `-`.
- Forked or radio-only sequences keep their recorded split indexes.

## Test plan

- Vitest `tests/pages/Event/splits-views.test.tsx`: highlight data states,
  finish-leg rank and loss, full-width table style, reset sort visibility and
  `aria-sort`, sorting every column, club toggle.
- Playwright `e2e/results.spec.ts`: mobile splits table headers and fastest
  leg marker.
