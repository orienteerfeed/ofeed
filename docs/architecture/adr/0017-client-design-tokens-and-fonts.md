# 0017: Client design tokens and self-hosted fonts

- Status: proposed
- Date: 2026-12-04
- Deciders: pending
- Issue / spec: [#705](https://github.com/orienteerfeed/ofeed/issues/705),
  [OFeed rebranding](../../specs/ofeed-rebranding.md)

## Context

The client used the stock shadcn/ui neutral palette in `src/index.css`, 472
named Tailwind palette classes (`bg-green-500` …) across 50 files and about 58
hex literals. Inter was declared but never loaded, and `font-mono` was used
for numbers. Light and dark themes could not be designed separately, status
colours were mixed with brand colours, and charts ignored the theme.

The rebrand needs one source of colour truth that works in both themes, in
nested themed panels (the dark brand panel on the sign-in page), in shadcn/ui
primitives without forking them, and in Recharts.

## Considered options

1. Semantic brand tokens in `src/index.css` (OKLCH custom properties for
   light and `.dark`), shadcn/ui variables mapped onto them and exposed to
   Tailwind v4 through `@theme inline`. Archivo variable font self-hosted
   through `@fontsource-variable/archivo`.
2. Keep shadcn/ui variables only and restyle every component with palette
   classes. Cheaper now; colours stay scattered and dark mode stays ad hoc.
3. Load Archivo from Google Fonts. No bundle cost, but a third-party request
   that discloses visitor IP addresses to Google (GDPR concern) and fails
   offline in the PWA.

## Decision

Option 1. Brand tokens (`--bg`, `--surface`, `--raised`, `--sunk`, `--ink`,
`--ink-muted`, `--line`, `--line-strong`, `--signal`, status tokens `--live`,
`--upcoming`, `--done`, `--draft`, `--offline`, `--success`, `--warning`,
`--error`, `--info`, data colour `--course`) are defined per theme. The
shadcn/ui mapping (`--background`, `--primary`, `--chart-*` …) is declared on
`:root, .dark`, so it is re-evaluated in every themed subtree. Components use
semantic utilities (`bg-surface`, `text-live`, `border-line`); palette classes
and hex colours are not used for UI. Status is always icon plus label.

Archivo is bundled with the app (latin, latin-ext and vietnamese subsets
selected by `unicode-range`) and cached by the service worker like other
static assets. Times, ranks and losses use tabular figures, not a monospace
font.

## Consequences

- Positive: one place to tune colours and contrast; both themes designed
  separately; shadcn/ui primitives follow the brand without forks; no
  third-party font request; charts follow the theme.
- Negative: about 70 kB of font files in the precache; contributors must use
  semantic utilities instead of familiar palette classes.
- Follow-up: automated contrast checks for the token pairs (AC-02); lint rule
  or review checklist item against new palette classes.

## References

- [Brand guidelines](../../brand/README.md)
- Design source `docs/design/ofeed.pen`, page "Split · Design System".
