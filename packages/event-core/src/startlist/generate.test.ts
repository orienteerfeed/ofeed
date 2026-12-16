import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { CZ_OB_2026, RECREATIONAL_2026 } from '../rules/registry.js';
import type { Ruleset, StartDrawMethod } from '../rules/types.js';
import { generateStartList, type StartListGenerationInput } from './generate.js';
import { canonicalJson } from './hash.js';
import type { StartClassConfig, StartCompetitor } from './types.js';
import { validateStartList } from './validator.js';

const ZERO = Date.UTC(2026, 4, 10, 8, 0, 0);
const MIN = 60_000;
const CZ_SUPPORTED: Ruleset = { ...CZ_OB_2026, support: 'SUPPORTED' };

function makeInput(overrides: Partial<StartListGenerationInput> = {}): StartListGenerationInput {
  const competitors: StartCompetitor[] = [];
  const clubs = ['SKV', 'PHK', 'TJN', 'ZLN', null];
  for (const [classId, count] of [
    ['H21', 14],
    ['D21', 10],
    ['H35', 6],
  ] as const) {
    for (let index = 0; index < count; index += 1) {
      competitors.push({
        id: `${classId}-${String(index).padStart(2, '0')}`,
        classId,
        clubId: clubs[index % clubs.length] ?? null,
      });
    }
  }
  const classes: StartClassConfig[] = [
    {
      classId: 'H21',
      courseId: 'A',
      corridorId: 'K1',
      intervalMs: 2 * MIN,
      firstStartOffsetMs: null,
      drawMethod: 'RANDOM_CLUB_SEPARATION',
      vacantSlotsAfter: 2,
    },
    {
      classId: 'D21',
      courseId: 'B',
      corridorId: 'K2',
      intervalMs: 2 * MIN,
      firstStartOffsetMs: null,
      drawMethod: 'BALANCED_CLUB_DISTRIBUTION',
    },
    {
      classId: 'H35',
      courseId: 'A',
      corridorId: 'K2',
      intervalMs: MIN,
      firstStartOffsetMs: null,
      drawMethod: 'RANDOM',
    },
  ];
  return {
    seed: 'zavod-2026-05-10',
    ruleset: CZ_SUPPORTED,
    competitionLevel: 'CZ_REGIONAL',
    discipline: 'MIDDLE',
    zeroTimeMs: ZERO,
    corridors: [
      { id: 'K1', name: 'Koridor 1' },
      { id: 'K2', name: 'Koridor 2' },
    ],
    classes,
    competitors,
    inputRevision: 7,
    generatedBy: 'user-1',
    generatedAtMs: ZERO - 86_400_000,
    ...overrides,
  };
}

/** Changes object key order and reverses the entity lists of the input. */
function reorder(input: StartListGenerationInput): StartListGenerationInput {
  const { seed, zeroTimeMs, corridors, classes, competitors, ...rest } = input;
  return {
    ...rest,
    competitors: competitors.map(({ id, ...item }) => ({ ...item, id })).reverse(),
    classes: classes.map(({ classId, ...item }) => ({ ...item, classId })).reverse(),
    corridors: corridors.map(({ id, ...item }) => ({ ...item, id })).reverse(),
    zeroTimeMs,
    seed,
  };
}

describe('generateStartList', () => {
  it('produces a valid, fully assigned start list with a reproducibility record', () => {
    const result = generateStartList(makeInput());
    expect(result.assignments).toHaveLength(30);
    expect(result.vacancies).toHaveLength(2);
    expect(result.rulesetId).toBe('cz-ob');
    expect(result.rulesetVersion).toBe('2026.1');
    expect(result.inputRevision).toBe(7);
    expect(result.inputHash).toMatch(/^[0-9a-f]{32}$/);
    expect(
      result.classDraws.map(item => [item.classId, item.algorithmId, item.algorithmVersion])
    ).toEqual([
      ['D21', 'BALANCED_CLUB_DISTRIBUTION', '1'],
      ['H21', 'RANDOM_CLUB_SEPARATION', '1'],
      ['H35', 'RANDOM', '1'],
    ]);
    expect(result.validation.violations).toEqual([]);
    expect(result.validation.compliant).toBe(true);
    // H35 shares course A with H21 (other corridor): gap ≥ 2 × 2 min after H21's last slot.
    const h21Last = Math.max(
      ...result.assignments.filter(item => item.classId === 'H21').map(item => item.startTimeMs),
      ...result.vacancies.map(item => item.startTimeMs)
    );
    const h35First = Math.min(
      ...result.assignments.filter(item => item.classId === 'H35').map(item => item.startTimeMs)
    );
    expect(h35First - h21Last).toBeGreaterThanOrEqual(4 * MIN);
  });

  it('is deterministic: same input and seed give the identical record', () => {
    expect(canonicalJson(generateStartList(makeInput()))).toBe(
      canonicalJson(generateStartList(makeInput()))
    );
  });

  it('is insensitive to object key order and entity order of the input', () => {
    const original = generateStartList(makeInput());
    const shuffled = generateStartList(reorder(makeInput()));
    expect(canonicalJson(shuffled)).toBe(canonicalJson(original));
    expect(shuffled.inputHash).toBe(original.inputHash);
  });

  it('changes the order for a different seed but keeps the input hash', () => {
    const first = generateStartList(makeInput());
    const second = generateStartList(makeInput({ seed: 'another-seed' }));
    const order = (result: typeof first): string[] =>
      result.assignments.filter(item => item.classId === 'H21').map(item => item.competitorId);
    expect(order(first)).not.toEqual(order(second));
    expect(second.inputHash).toBe(first.inputHash);
  });

  it('changes the input hash when the dataset changes', () => {
    const base = makeInput();
    const changed = makeInput({ zeroTimeMs: ZERO + MIN });
    expect(generateStartList(changed).inputHash).not.toBe(generateStartList(base).inputHash);
  });

  it('keeps other classes unchanged when a class is added', () => {
    const base = generateStartList(makeInput());
    const input = makeInput();
    const extended = generateStartList({
      ...input,
      classes: [
        ...input.classes,
        {
          classId: 'D10',
          courseId: 'Z',
          corridorId: 'K3',
          intervalMs: MIN,
          firstStartOffsetMs: null,
          drawMethod: 'RANDOM',
        },
      ],
      corridors: [...input.corridors, { id: 'K3', name: 'Koridor 3' }],
      competitors: [...input.competitors, { id: 'D10-00', classId: 'D10', clubId: null }],
    });
    const without = extended.assignments.filter(item => item.classId !== 'D10');
    expect(without).toEqual(base.assignments);
  });

  it('preserves fixed assignments', () => {
    const fixedAt = ZERO + 10 * MIN;
    const result = generateStartList(
      makeInput({ fixedAssignments: [{ competitorId: 'H21-03', startTimeMs: fixedAt }] })
    );
    expect(result.assignments.find(item => item.competitorId === 'H21-03')?.startTimeMs).toBe(
      fixedAt
    );
    expect(result.validation.violations.filter(item => item.strength === 'MANDATORY')).toEqual([]);
  });

  it('reports a fixed assignment of an unknown competitor', () => {
    const result = generateStartList(
      makeInput({ fixedAssignments: [{ competitorId: 'ghost', startTimeMs: ZERO }] })
    );
    const finding = result.validation.violations.find(
      item => item.code === 'START_FIXED_UNKNOWN_COMPETITOR'
    );
    expect(finding?.subjects?.competitorIds).toEqual(['ghost']);
    expect(result.validation.compliant).toBe(false);
  });

  it('returns structured violations for an infeasible window instead of throwing', () => {
    const input = makeInput();
    const result = generateStartList({
      ...input,
      classes: input.classes.map(config =>
        config.classId === 'H21'
          ? { ...config, windowFromOffsetMs: 0, windowToOffsetMs: 10 * MIN, vacantSlotsAfter: 0 }
          : config
      ),
    });
    const violation = result.validation.violations.find(
      item => item.code === 'START_OUTSIDE_WINDOW'
    );
    expect(violation?.subjects?.classIds).toEqual(['H21']);
    expect(violation?.subjects?.competitorIds?.length).toBe(8);
    expect(violation?.suggestion).toBeTruthy();
    expect(result.validation.compliant).toBe(false);
    expect(result.assignments).toHaveLength(30);
  });

  it('reports mandatory club separation that cannot be satisfied', () => {
    const competitors: StartCompetitor[] = [
      ...['a1', 'a2', 'a3', 'a4', 'a5'].map(id => ({ id, classId: 'H21', clubId: 'A' })),
      { id: 'b1', classId: 'H21', clubId: 'B' },
      { id: 'c1', classId: 'H21', clubId: 'C' },
    ];
    const result = generateStartList(
      makeInput({
        competitionLevel: 'CZ_MCR',
        classes: [
          {
            classId: 'H21',
            courseId: null,
            corridorId: 'K1',
            intervalMs: 3 * MIN,
            firstStartOffsetMs: 0,
            drawMethod: 'RANDOM_CLUB_SEPARATION',
          },
        ],
        competitors,
      })
    );
    expect(result.classDraws[0]?.remainingClubAdjacencies).toBe(2);
    const violation = result.validation.violations.find(
      item => item.code === 'START_CLUB_ADJACENT'
    );
    expect(violation?.strength).toBe('COMPETITION');
    expect(violation?.subjects?.clubIds).toEqual(['A']);
    expect(violation?.suggestion).toMatch(/5 of 7/);
    expect(result.validation.violations.map(item => item.code)).toContain('COMPLIANCE_NOT_CLAIMED');
    expect(result.validation.compliant).toBe(false);
  });

  it('validates a manual edit of a generated list with the same validator', () => {
    const input = makeInput();
    const result = generateStartList(input);
    const first = result.assignments[0];
    const second = result.assignments.find(
      item => item.classId === first?.classId && item !== first
    );
    if (first === undefined || second === undefined) throw new Error('fixture');
    const edited = result.assignments.map(item =>
      item === first
        ? { ...item, startTimeMs: second.startTimeMs, corridorId: second.corridorId }
        : item
    );
    const validation = validateStartList(input, {
      assignments: edited,
      vacancies: result.vacancies,
    });
    expect(validation.violations.map(item => item.code)).toContain('START_SAME_TIME_IN_CLASS');
  });
});

describe('generateStartList properties', () => {
  const methods: StartDrawMethod[] = [
    'RANDOM',
    'RANDOM_CLUB_SEPARATION',
    'BALANCED_CLUB_DISTRIBUTION',
  ];
  const datasetArbitrary = fc.record({
    seed: fc.string(),
    corridorCount: fc.integer({ min: 1, max: 4 }),
    limit: fc.constantFrom(1, 2, null),
    classes: fc.array(
      fc.record({
        size: fc.integer({ min: 0, max: 25 }),
        intervalMinutes: fc.integer({ min: 1, max: 3 }),
        course: fc.integer({ min: 0, max: 3 }),
        corridor: fc.integer({ min: 0, max: 3 }),
        method: fc.constantFrom(...methods),
        before: fc.integer({ min: 0, max: 2 }),
        after: fc.integer({ min: 0, max: 2 }),
      }),
      { minLength: 1, maxLength: 8 }
    ),
  });

  function build(
    dataset: typeof datasetArbitrary extends fc.Arbitrary<infer T> ? T : never
  ): StartListGenerationInput {
    const corridors = Array.from({ length: dataset.corridorCount }, (_, index) => ({
      id: `K${index}`,
      name: `K${index}`,
      maxPerStart: dataset.limit,
    }));
    const competitors: StartCompetitor[] = [];
    const classes: StartClassConfig[] = dataset.classes.map((item, classIndex) => {
      const classId = `C${classIndex}`;
      for (let index = 0; index < item.size; index += 1) {
        competitors.push({
          id: `${classId}-${index}`,
          classId,
          clubId: index % 4 === 3 ? null : `club${(index * 7 + classIndex) % 5}`,
        });
      }
      return {
        classId,
        courseId: `course${item.course}`,
        firstControl: `control${item.course % 2}`,
        corridorId: `K${item.corridor % dataset.corridorCount}`,
        intervalMs: item.intervalMinutes * MIN,
        firstStartOffsetMs: null,
        vacantSlotsBefore: item.before,
        vacantSlotsAfter: item.after,
        drawMethod: item.method,
      };
    });
    return makeInput({
      seed: dataset.seed,
      ruleset: CZ_SUPPORTED,
      corridors,
      classes,
      competitors,
    });
  }

  it('assigns every competitor exactly once and keeps the corridor limit and class grids', () => {
    fc.assert(
      fc.property(datasetArbitrary, dataset => {
        const input = build(dataset);
        const result = generateStartList(input);
        const assigned = result.assignments.map(item => item.competitorId).sort();
        expect(assigned).toEqual(input.competitors.map(item => item.id).sort());
        const slots = [...result.assignments, ...result.vacancies];
        const perClass = new Set(slots.map(item => `${item.classId}@${item.startTimeMs}`));
        expect(perClass.size).toBe(slots.length);
        if (dataset.limit !== null) {
          const perCorridor = new Map<string, number>();
          for (const item of slots) {
            const key = `${item.corridorId}@${item.startTimeMs}`;
            perCorridor.set(key, (perCorridor.get(key) ?? 0) + 1);
          }
          expect(Math.max(0, ...perCorridor.values())).toBeLessThanOrEqual(dataset.limit);
          expect(
            result.validation.violations.filter(item => item.code === 'START_CORRIDOR_OVERLOADED')
          ).toEqual([]);
        }
        const blocking = result.validation.violations.filter(item => item.strength === 'MANDATORY');
        expect(blocking).toEqual([]);
      }),
      { numRuns: 150 }
    );
  });

  it('is reproducible for every generated dataset', () => {
    fc.assert(
      fc.property(datasetArbitrary, dataset => {
        const input = build(dataset);
        expect(canonicalJson(generateStartList(reorder(input)))).toBe(
          canonicalJson(generateStartList(input))
        );
      }),
      { numRuns: 50 }
    );
  });

  it('handles 3000 competitors in 60 classes over 4 corridors well under 2 s', () => {
    const competitors: StartCompetitor[] = [];
    const classes: StartClassConfig[] = [];
    for (let classIndex = 0; classIndex < 60; classIndex += 1) {
      const classId = `K${String(classIndex).padStart(2, '0')}`;
      classes.push({
        classId,
        courseId: `course${classIndex % 25}`,
        corridorId: `S${classIndex % 4}`,
        intervalMs: (1 + (classIndex % 2)) * MIN,
        firstStartOffsetMs: null,
        vacantSlotsAfter: 1,
        drawMethod: methods[classIndex % 3] ?? 'RANDOM',
      });
      for (let index = 0; index < 50; index += 1) {
        competitors.push({
          id: `${classId}-${String(index).padStart(2, '0')}`,
          classId,
          clubId: `club${(index * 13 + classIndex) % 40}`,
        });
      }
    }
    const input = makeInput({
      ruleset: RECREATIONAL_2026,
      competitionLevel: null,
      corridors: [0, 1, 2, 3].map(index => ({ id: `S${index}`, name: `S${index}` })),
      classes,
      competitors,
    });
    // Test-only wall clock; the engine itself never reads clocks.
    const started = Date.now();
    const result = generateStartList(input);
    const elapsed = Date.now() - started;
    expect(result.assignments).toHaveLength(3000);
    expect(result.validation.violations.filter(item => item.strength === 'MANDATORY')).toEqual([]);
    expect(elapsed).toBeLessThan(2000);
  });
});
