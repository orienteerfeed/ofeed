# 0018: Runtime-independent event core and versioned rulesets

- Status: proposed
- Date: 2026-12-12
- Deciders: pending
- Issue / spec: [event management MVP](../../specs/event-management-mvp.md)

## Context

Start drawing, start list validation, timing evaluation, SPORTident decoding
and offline command handling must run identically in the browser (offline race
office), on the server (reconciliation, publication) and in a local event
runtime. Today that logic would otherwise be duplicated between `apps/client`,
`apps/server` and the separate `ofeed-desk` repository. Regulatory conditions
must not be scattered over components, and historical start lists and results
must stay evaluable under the rules that applied when they were produced.

## Considered options

1. Put the logic into `@repo/shared`. Shared is the Zod contract package; mixing
   algorithms into it blurs its purpose and pulls algorithm changes into every
   contract rebuild.
2. Implement it per application. Duplicated business rules drift; offline
   results could differ from server results.
3. New workspace package `@repo/event-core`, dependency-free TypeScript built
   like `@repo/shared` (source for Vite, `dist` for Node).

## Decision

Option 3. `@repo/event-core` contains pure functions only: no React, Prisma,
HTTP, DOM or Node built-ins, no wall clock or global randomness (time and seeds
are inputs). Rulesets are immutable objects identified by `id` + `version`;
events persist both. `getRuleset()` resolves the exact version and never
substitutes a newer one. Every validator finding is a `RuleViolation` with a
strength (`MANDATORY`, `COMPETITION`, `RECOMMENDATION`, `PREFERENCE`) and a
reference to the document and article. Competition-level requirements (Soutěžní
řád) are separate profiles layered over the base rules. Rulesets declare
`support: SUPPORTED | PARTIAL | UNSUPPORTED`; unsupported profiles can never
yield a "compliant" result.

## Consequences

- Positive: one implementation, deterministic tests, traceable rules.
- Negative: the server Docker image must copy and build one more package.
- Follow-up: `ofeed-desk` should consume the same package instead of its stub
  `@repo/sportident` parser.

## References

- Pravidla OB 2026, Směrnice A 2026, Soutěžní řád 2026 (ob.ceskyorientak.cz)
- [Regulatory traceability](../../specs/regulatory-traceability.md)
