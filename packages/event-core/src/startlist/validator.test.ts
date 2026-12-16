import { describe, expect, it } from 'vitest';

import { CZ_OB_2026, IOF_FOOT_UNSUPPORTED, RECREATIONAL_2026 } from '../rules/registry.js';
import type { Ruleset } from '../rules/types.js';
import type {
  StartAssignment,
  StartClassConfig,
  StartCompetitor,
  StartListContext,
  VacantStartSlot,
} from './types.js';
import { validateStartList } from './validator.js';

const ZERO = Date.UTC(2026, 4, 10, 8, 0, 0);
const MIN = 60_000;
/** CZ rules marked as fully supported, to observe `compliant: true` paths. */
const CZ_SUPPORTED: Ruleset = { ...CZ_OB_2026, support: 'SUPPORTED' };

function classConfig(config: Partial<StartClassConfig> & { classId: string }): StartClassConfig {
  return {
    courseId: null,
    corridorId: 'K1',
    intervalMs: MIN,
    firstStartOffsetMs: null,
    drawMethod: 'RANDOM',
    ...config,
  };
}

function competitor(id: string, classId: string, clubId: string | null = null): StartCompetitor {
  return { id, classId, clubId };
}

function at(
  competitorId: string,
  classId: string,
  minute: number,
  corridorId = 'K1'
): StartAssignment {
  return { competitorId, classId, corridorId, startTimeMs: ZERO + minute * MIN };
}

function context(overrides: Partial<StartListContext>): StartListContext {
  return {
    ruleset: CZ_SUPPORTED,
    competitionLevel: null,
    discipline: 'MIDDLE',
    zeroTimeMs: ZERO,
    corridors: [
      { id: 'K1', name: 'K1', startLocationId: 'S1' },
      { id: 'K2', name: 'K2', startLocationId: 'S1' },
    ],
    classes: [],
    competitors: [],
    ...overrides,
  };
}

function codes(result: ReturnType<typeof validateStartList>): string[] {
  return result.violations.map(item => item.code);
}

describe('start list validator', () => {
  it('accepts a clean list as compliant under a supported ruleset', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21' })],
      competitors: [competitor('a', 'H21'), competitor('b', 'H21')],
    });
    const result = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'H21', 1)],
      vacancies: [],
    });
    expect(result.violations).toEqual([]);
    expect(result.compliant).toBe(true);
  });

  describe('shared course gap (CZ 10.2)', () => {
    const classes = [
      classConfig({ classId: 'D21', courseId: 'C1', intervalMs: 2 * MIN }),
      classConfig({ classId: 'D35', courseId: 'C1', corridorId: 'K2', intervalMs: MIN }),
    ];
    const competitors = [
      competitor('d1', 'D21'),
      competitor('d2', 'D21'),
      competitor('e1', 'D35'),
      competitor('e2', 'D35'),
    ];

    it('passes with exactly 2× the longer interval free', () => {
      const result = validateStartList(context({ classes, competitors }), {
        assignments: [
          at('d1', 'D21', 0),
          at('d2', 'D21', 2),
          at('e1', 'D35', 6, 'K2'),
          at('e2', 'D35', 7, 'K2'),
        ],
        vacancies: [],
      });
      expect(codes(result)).toEqual([]);
    });

    it('fails when the gap is shorter, regardless of corridor', () => {
      const result = validateStartList(context({ classes, competitors }), {
        assignments: [
          at('d1', 'D21', 0),
          at('d2', 'D21', 2),
          at('e1', 'D35', 5, 'K2'),
          at('e2', 'D35', 6, 'K2'),
        ],
        vacancies: [],
      });
      const violation = result.violations.find(item => item.code === 'START_SHARED_COURSE_GAP');
      expect(violation?.ruleKey).toBe('start.sharedCourseGap');
      expect(violation?.strength).toBe('MANDATORY');
      expect(violation?.subjects?.classIds).toEqual(['D21', 'D35']);
      expect(violation?.suggestion).toMatch(/00:06:00/);
      expect(result.compliant).toBe(false);
    });

    it('fails for interleaved classes and counts vacant slots in the range', () => {
      const vacancies: VacantStartSlot[] = [
        { classId: 'D21', corridorId: 'K1', startTimeMs: ZERO + 4 * MIN },
      ];
      const result = validateStartList(context({ classes, competitors }), {
        assignments: [
          at('d1', 'D21', 0),
          at('d2', 'D21', 2),
          at('e1', 'D35', 7, 'K2'),
          at('e2', 'D35', 8, 'K2'),
        ],
        vacancies,
      });
      expect(codes(result)).toContain('START_SHARED_COURSE_GAP');
    });

    it('does not apply when the ruleset has no gap', () => {
      const result = validateStartList(
        context({ ruleset: RECREATIONAL_2026, classes, competitors }),
        {
          assignments: [
            at('d1', 'D21', 0),
            at('d2', 'D21', 2),
            at('e1', 'D35', 1, 'K2'),
            at('e2', 'D35', 2, 'K2'),
          ],
          vacancies: [],
        }
      );
      expect(codes(result)).toEqual([]);
    });
  });

  it('reports mandatory integrity constraints with affected ids', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21' }), classConfig({ classId: 'D21' })],
      competitors: [
        competitor('a', 'H21'),
        competitor('b', 'H21'),
        competitor('c', 'H21'),
        competitor('d', 'D21'),
      ],
      fixedAssignments: [{ competitorId: 'b', startTimeMs: ZERO + 5 * MIN }],
      blockedSlots: [{ corridorId: 'K1', fromMs: ZERO + 10 * MIN, toMs: ZERO + 11 * MIN }],
    });
    const result = validateStartList(ctx, {
      assignments: [
        at('a', 'H21', -1),
        at('a', 'H21', 1),
        at('b', 'H21', 2),
        at('x', 'H21', 3),
        at('d', 'H21', 10),
      ],
      vacancies: [],
    });
    const byCode = new Map(result.violations.map(item => [item.code, item]));
    expect(byCode.get('START_DUPLICATE_ASSIGNMENT')?.subjects?.competitorIds).toEqual(['a']);
    expect(byCode.get('START_UNKNOWN_COMPETITOR')?.subjects?.competitorIds).toEqual(['x']);
    expect(byCode.get('START_CLASS_MISMATCH')?.subjects?.competitorIds).toEqual(['d']);
    expect(byCode.get('START_MISSING_START_TIME')?.subjects?.competitorIds).toEqual(['c']);
    expect(byCode.get('START_BEFORE_ZERO_TIME')?.subjects?.competitorIds).toEqual(['a']);
    expect(byCode.get('START_FIXED_CHANGED')?.subjects?.competitorIds).toEqual(['b']);
    expect(byCode.get('START_IN_BLOCKED_SLOT')?.subjects?.competitorIds).toEqual(['d']);
    expect(result.compliant).toBe(false);
  });

  it('allows several classes to start at the same instant in a corridor without a limit', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21' }), classConfig({ classId: 'D21' })],
      competitors: [competitor('a', 'H21'), competitor('b', 'D21'), competitor('c', 'D21')],
    });
    const result = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'D21', 0), at('c', 'D21', 1, 'K2')],
      vacancies: [],
    });
    expect(codes(result)).toEqual([]);
  });

  it('reports two starts of one class at the same instant, also next to a vacant slot', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21' })],
      competitors: [competitor('a', 'H21'), competitor('b', 'H21'), competitor('c', 'H21')],
    });
    const result = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'H21', 0, 'K2'), at('c', 'H21', 1)],
      vacancies: [{ classId: 'H21', corridorId: 'K1', startTimeMs: ZERO + MIN }],
    });
    const found = result.violations.filter(item => item.code === 'START_SAME_TIME_IN_CLASS');
    expect(found).toHaveLength(1);
    expect(found[0]?.strength).toBe('MANDATORY');
    expect(found[0]?.subjects).toMatchObject({
      classIds: ['H21'],
      competitorIds: ['a', 'b', 'c'],
    });
    expect(result.compliant).toBe(false);
  });

  it('warns when a corridor holds more starts than its limit', () => {
    const ctx = context({
      corridors: [
        { id: 'K1', name: 'K1', startLocationId: 'S1', maxPerStart: 2 },
        { id: 'K2', name: 'K2', startLocationId: 'S1' },
      ],
      classes: [
        classConfig({ classId: 'H21' }),
        classConfig({ classId: 'D21' }),
        classConfig({ classId: 'H35' }),
      ],
      competitors: [competitor('a', 'H21'), competitor('b', 'D21'), competitor('c', 'H35')],
    });
    const result = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'D21', 0), at('c', 'H35', 0)],
      vacancies: [],
    });
    const found = result.violations.find(item => item.code === 'START_CORRIDOR_OVERLOADED');
    expect(found?.strength).toBe('PREFERENCE');
    expect(found?.subjects).toMatchObject({ corridorIds: ['K1'], competitorIds: ['a', 'b', 'c'] });
    expect(found?.message).toMatch(/limit of 2.*most is 3/);
    expect(result.compliant).toBe(true);
  });

  it('warns about classes starting to the same first control at one instant of one start', () => {
    const classes = [
      classConfig({ classId: 'H21', firstControl: '31' }),
      classConfig({ classId: 'D21', firstControl: '31', corridorId: 'K2' }),
      classConfig({ classId: 'H35', firstControl: '32' }),
    ];
    const ctx = context({
      classes,
      competitors: [competitor('a', 'H21'), competitor('b', 'D21'), competitor('c', 'H35')],
    });
    const result = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'D21', 0, 'K2'), at('c', 'H35', 0)],
      vacancies: [],
    });
    const found = result.violations.filter(item => item.code === 'START_SAME_FIRST_CONTROL');
    expect(found).toHaveLength(1);
    expect(found[0]?.strength).toBe('RECOMMENDATION');
    expect(found[0]?.subjects).toMatchObject({
      classIds: ['D21', 'H21'],
      competitorIds: ['a', 'b'],
    });
    expect(result.compliant).toBe(true);

    const apart = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'D21', 1, 'K2'), at('c', 'H35', 0)],
      vacancies: [],
    });
    expect(codes(apart)).toEqual([]);
  });

  it('does not compare first controls of different physical starts or unknown ones', () => {
    const ctx = context({
      corridors: [
        { id: 'K1', name: 'K1', startLocationId: 'S1' },
        { id: 'K2', name: 'K2', startLocationId: 'S2' },
      ],
      classes: [
        classConfig({ classId: 'H21', firstControl: '31' }),
        classConfig({ classId: 'D21', firstControl: '31', corridorId: 'K2' }),
        classConfig({ classId: 'H35' }),
        classConfig({ classId: 'D35' }),
      ],
      competitors: [
        competitor('a', 'H21'),
        competitor('b', 'D21'),
        competitor('c', 'H35'),
        competitor('d', 'D35'),
      ],
    });
    const result = validateStartList(ctx, {
      assignments: [
        at('a', 'H21', 0),
        at('b', 'D21', 0, 'K2'),
        at('c', 'H35', 5),
        at('d', 'D35', 5),
      ],
      vacancies: [],
    });
    expect(codes(result)).toEqual([]);
  });

  it('warns about a gap in the start grid of a class but not about a vacant slot', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21', intervalMs: 2 * MIN })],
      competitors: [competitor('a', 'H21'), competitor('b', 'H21'), competitor('c', 'H21')],
    });
    const gap = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'H21', 2), at('c', 'H21', 8)],
      vacancies: [],
    });
    const found = gap.violations.find(item => item.code === 'START_CLASS_GAP');
    expect(found?.strength).toBe('RECOMMENDATION');
    expect(found?.message).toMatch(/2 start interval\(s\) are missing in 1 gap/);
    expect(gap.compliant).toBe(true);

    const reserved = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'H21', 2), at('c', 'H21', 8)],
      vacancies: [
        { classId: 'H21', corridorId: 'K1', startTimeMs: ZERO + 4 * MIN },
        { classId: 'H21', corridorId: 'K1', startTimeMs: ZERO + 6 * MIN },
      ],
    });
    expect(codes(reserved)).toEqual([]);
  });

  it('requires an equal interval within the class (CZ 10.1) but allows vacant gaps', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21', intervalMs: 2 * MIN })],
      competitors: [competitor('a', 'H21'), competitor('b', 'H21'), competitor('c', 'H21')],
    });
    const onGrid = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'H21', 2), at('c', 'H21', 8)],
      vacancies: [],
    });
    expect(codes(onGrid)).toEqual(['START_CLASS_GAP']);
    const offGrid = validateStartList(ctx, {
      assignments: [at('a', 'H21', 0), at('b', 'H21', 2), at('c', 'H21', 3)],
      vacancies: [],
    });
    const violation = offGrid.violations.find(item => item.code === 'START_UNEQUAL_INTERVAL');
    expect(violation?.ruleKey).toBe('start.equalInterval');
    expect(violation?.subjects?.competitorIds).toEqual(['c']);
  });

  it('checks the competition minimum interval for the class size', () => {
    const competitors = Array.from({ length: 30 }, (_, index) => competitor(`c${index}`, 'H21'));
    const ctx = context({
      competitionLevel: 'CZ_ZB',
      discipline: 'LONG',
      classes: [classConfig({ classId: 'H21', intervalMs: 3 * MIN })],
      competitors,
    });
    const result = validateStartList(ctx, {
      assignments: competitors.map((item, index) => at(item.id, 'H21', index * 3)),
      vacancies: [],
    });
    const violation = result.violations.find(item => item.code === 'START_INTERVAL_TOO_SHORT');
    expect(violation?.strength).toBe('COMPETITION');
    expect(violation?.message).toMatch(/240 s/);
  });

  it('reports an infeasible window with capacity and a suggestion', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21', windowFromOffsetMs: 0, windowToOffsetMs: 2 * MIN })],
      competitors: ['a', 'b', 'c', 'd'].map(id => competitor(id, 'H21')),
    });
    const result = validateStartList(ctx, {
      assignments: ['a', 'b', 'c', 'd'].map((id, index) => at(id, 'H21', index)),
      vacancies: [],
    });
    const violation = result.violations.find(item => item.code === 'START_OUTSIDE_WINDOW');
    expect(violation?.subjects).toEqual({ classIds: ['H21'], competitorIds: ['d'] });
    expect(violation?.message).toMatch(/fits 3 start\(s\).*4 are needed/);
    expect(violation?.suggestion).toMatch(/Widen the start window/);
  });

  describe('club separation (SŘ II.1.5 / IV.2.4)', () => {
    const competitors = [
      competitor('a1', 'H21', 'A'),
      competitor('a2', 'H21', 'A'),
      competitor('b1', 'H21', 'B'),
    ];
    const state = {
      assignments: [at('a1', 'H21', 0), at('a2', 'H21', 1), at('b1', 'H21', 2)],
      vacancies: [],
    };

    it('is a competition violation when the profile requires it', () => {
      const result = validateStartList(
        context({
          competitionLevel: 'CZ_MCR',
          classes: [classConfig({ classId: 'H21' })],
          competitors,
        }),
        state
      );
      const violation = result.violations.find(item => item.code === 'START_CLUB_ADJACENT');
      expect(violation?.strength).toBe('COMPETITION');
      expect(violation?.subjects?.competitorIds).toEqual(['a1', 'a2']);
      expect(violation?.message).toMatch(/II\.1\.5/);
    });

    it('is a preference when only the draw method asks for it', () => {
      const result = validateStartList(
        context({
          classes: [classConfig({ classId: 'H21', drawMethod: 'RANDOM_CLUB_SEPARATION' })],
          competitors,
        }),
        state
      );
      const violation = result.violations.find(item => item.code === 'START_CLUB_ADJACENT');
      expect(violation?.strength).toBe('PREFERENCE');
      expect(result.compliant).toBe(true);
    });

    it('is not reported for RANDOM without a profile requirement', () => {
      const result = validateStartList(
        context({ classes: [classConfig({ classId: 'H21' })], competitors }),
        state
      );
      expect(codes(result)).toEqual([]);
    });

    it('explains infeasibility when one club has more than half of the class', () => {
      const big = [
        competitor('a1', 'H21', 'A'),
        competitor('a2', 'H21', 'A'),
        competitor('a3', 'H21', 'A'),
        competitor('b1', 'H21', 'B'),
      ];
      const result = validateStartList(
        context({
          competitionLevel: 'CZ_MCR',
          classes: [classConfig({ classId: 'H21' })],
          competitors: big,
        }),
        {
          assignments: [
            at('a1', 'H21', 0),
            at('b1', 'H21', 1),
            at('a2', 'H21', 2),
            at('a3', 'H21', 3),
          ],
          vacancies: [],
        }
      );
      const violation = result.violations.find(item => item.code === 'START_CLUB_ADJACENT');
      expect(violation?.subjects).toMatchObject({ classIds: ['H21'], clubIds: ['A'] });
      expect(violation?.suggestion).toMatch(/3 of 4 competitors; at most 2/);
    });
  });

  describe('compliance claims', () => {
    const base = {
      classes: [classConfig({ classId: 'H21' })],
      competitors: [competitor('a', 'H21')],
    };
    const state = { assignments: [at('a', 'H21', 0)], vacancies: [] };

    it.each([
      ['partial ruleset', { ruleset: CZ_OB_2026 }],
      ['unsupported ruleset', { ruleset: IOF_FOOT_UNSUPPORTED }],
      ['unsupported competition profile', { competitionLevel: 'CZ_ZA' as const }],
    ])('never claims compliance for a %s', (_label, overrides) => {
      const result = validateStartList(context({ ...base, ...overrides }), state);
      const finding = result.violations.find(item => item.code === 'COMPLIANCE_NOT_CLAIMED');
      expect(finding?.strength).toBe('RECOMMENDATION');
      expect(result.compliant).toBe(false);
    });
  });

  it('validates manual edits with the same rules (swap into a collision)', () => {
    const ctx = context({
      classes: [classConfig({ classId: 'H21' })],
      competitors: [competitor('a', 'H21'), competitor('b', 'H21')],
    });
    const edited = validateStartList(ctx, {
      assignments: [at('a', 'H21', 1), at('b', 'H21', 1)],
      vacancies: [],
    });
    expect(codes(edited)).toEqual(['START_SAME_TIME_IN_CLASS']);
  });

  it('flags invalid configuration and unconfigured classes', () => {
    const result = validateStartList(
      context({
        classes: [classConfig({ classId: 'H21', corridorId: 'K9', intervalMs: -1 })],
        competitors: [competitor('a', 'H21'), competitor('z', 'NOPE')],
      }),
      { assignments: [at('a', 'H21', 0, 'K9')], vacancies: [] }
    );
    const invalid = result.violations.filter(item => item.code === 'START_INVALID_CONFIG');
    expect(invalid.map(item => item.subjects?.classIds)).toEqual([['H21'], ['NOPE']]);
  });
});
