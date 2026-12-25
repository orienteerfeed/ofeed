import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CZ_OB_2026 } from '../rules/registry.js';
import type { CourseDefinition, CourseElement } from './course.js';
import type { PunchEvidence, RefereeDecision, ResultStatus } from './model.js';
import { rankClass } from './ranking.js';
import { evaluateCompetitor, type EvaluateCompetitorInput, type StartModeKind } from './result.js';

const T0 = Date.UTC(2026, 4, 16, 8, 0, 0);
const code = fc.integer({ min: 31, max: 38 });

/** A course element with its intended visit order for free-order groups. */
const elementArb = fc.oneof(
  code.map(value => ({ element: { code: value } satisfies CourseElement, visit: [value] })),
  fc
    .array(fc.record({ code, key: fc.nat({ max: 1000 }) }), { minLength: 1, maxLength: 4 })
    .map(items => ({
      element: { type: 'FREE_ORDER', codes: items.map(item => item.code) } satisfies CourseElement,
      visit: items
        .map((item, index) => ({ ...item, index }))
        .sort((a, b) => a.key - b.key || a.index - b.index)
        .map(item => item.code),
    }))
);

const courseArb = fc.array(elementArb, { maxLength: 8 });

const punchesArb = fc
  .array(
    fc.record({
      controlCode: code,
      gap: fc.integer({ min: 0, max: 600_000 }),
      noTime: fc.boolean(),
    }),
    {
      maxLength: 12,
    }
  )
  .map(items => {
    let time = T0;
    return items.map((item): PunchEvidence => {
      time += item.gap;
      return { controlCode: item.controlCode, timeMs: item.noTime ? null : time };
    });
  });

const decisionArb: fc.Arbitrary<RefereeDecision> = fc.oneof(
  fc.record({
    decisionId: fc.string({ minLength: 1, maxLength: 4 }),
    actorId: fc.constant('ref'),
    decidedAtMs: fc.nat({ max: 10 }),
    reason: fc.constant('r'),
    type: fc.constant('ACCEPT_MISSING_PUNCH' as const),
    controlCode: code,
    position: fc.integer({ min: 1, max: 10 }),
  }),
  fc.record({
    decisionId: fc.string({ minLength: 1, maxLength: 4 }),
    actorId: fc.constant('ref'),
    decidedAtMs: fc.nat({ max: 10 }),
    reason: fc.constant('r'),
    type: fc.constant('SET_STATUS' as const),
    status: fc.constantFrom('Disqualified' as const, 'NotCompeting' as const),
  })
);

const maybeTime = fc.option(fc.integer({ min: T0 - 3_600_000, max: T0 + 7_200_000 }), {
  nil: null,
});

const inputArb: fc.Arbitrary<EvaluateCompetitorInput> = fc.record({
  ruleset: fc.constant(CZ_OB_2026),
  course: courseArb.map((elements): CourseDefinition => ({
    id: 'c',
    elements: elements.map(item => item.element),
  })),
  startMode: fc.constantFrom<StartModeKind>('INTERVAL', 'PUNCHING', 'FREE', 'MASS'),
  scheduledStartMs: maybeTime,
  startObservationMs: maybeTime,
  finishObservationMs: maybeTime,
  punches: punchesArb,
  timeLimitMs: fc.option(fc.integer({ min: 1, max: 7_200_000 }), { nil: null }),
  flags: fc.record(
    { notCompeting: fc.boolean(), didNotStart: fc.boolean(), didNotFinish: fc.boolean() },
    { requiredKeys: [] }
  ),
  decisions: fc.array(decisionArb, { maxLength: 3 }),
  lateStartOwnFault: fc.boolean(),
  readoutAvailable: fc.boolean(),
});

describe('timing properties', () => {
  it('evaluation is deterministic and does not mutate its input', () => {
    fc.assert(
      fc.property(inputArb, input => {
        const before = JSON.stringify(input);
        const first = evaluateCompetitor(input);
        const second = evaluateCompetitor(input);
        expect(second).toEqual(first);
        expect(JSON.stringify(input)).toBe(before);
        // Official time never exceeds raw time and is a multiple of the precision.
        if (first.officialTimeMs !== null && first.rawTimeMs !== null) {
          expect(first.officialTimeMs).toBeLessThanOrEqual(first.rawTimeMs);
          expect(first.officialTimeMs % CZ_OB_2026.timing.officialPrecisionMs).toBe(0);
        }
      })
    );
  });

  it('ranking positions are monotonic and ranked entries come first', () => {
    const statusArb = fc.constantFrom<ResultStatus>(
      'OK',
      'OK',
      'OK',
      'MissingPunch',
      'DidNotFinish',
      'NotCompeting',
      'Active'
    );
    const resultsArb = fc.uniqueArray(
      fc.record({
        competitorId: fc.string({ minLength: 1, maxLength: 6 }),
        status: statusArb,
        officialTimeMs: fc.option(
          fc.integer({ min: 0, max: 20 }).map(s => s * 1000),
          {
            nil: null,
          }
        ),
      }),
      { selector: item => item.competitorId, maxLength: 30 }
    );
    fc.assert(
      fc.property(resultsArb, results => {
        const ranked = rankClass(results);
        expect(ranked).toHaveLength(results.length);
        let seenUnranked = false;
        let previous: { position: number; time: number } | null = null;
        ranked.forEach((entry, index) => {
          if (entry.position === null) {
            seenUnranked = true;
            return;
          }
          expect(seenUnranked).toBe(false);
          const time = entry.result.officialTimeMs ?? -1;
          if (previous === null) {
            expect(entry.position).toBe(1);
            expect(entry.behindMs).toBe(0);
          } else {
            expect(time).toBeGreaterThanOrEqual(previous.time);
            expect(entry.position).toBe(time === previous.time ? previous.position : index + 1);
          }
          previous = { position: entry.position, time };
        });
      })
    );
  });

  it('a complete in-order punch set on a random course is always OK', () => {
    fc.assert(
      fc.property(courseArb, fc.integer({ min: 1, max: 120_000 }), (elements, gapMs) => {
        const visits = elements.flatMap(item => item.visit);
        const punches = visits.map((controlCode, index): PunchEvidence => ({
          controlCode,
          timeMs: T0 + (index + 1) * gapMs,
        }));
        const result = evaluateCompetitor({
          ruleset: CZ_OB_2026,
          course: { id: 'random', elements: elements.map(item => item.element) },
          startMode: 'INTERVAL',
          scheduledStartMs: T0,
          startObservationMs: null,
          finishObservationMs: T0 + (visits.length + 1) * gapMs,
          punches,
          timeLimitMs: null,
          flags: {},
          decisions: [],
          readoutAvailable: true,
        });
        expect(result.status).toBe('OK');
        expect(result.missing).toEqual([]);
        expect(result.wrongOrder).toEqual([]);
        expect(result.extraPunches).toEqual([]);
        expect(result.splits.every(split => split.legMs === gapMs)).toBe(true);
      })
    );
  });
});
