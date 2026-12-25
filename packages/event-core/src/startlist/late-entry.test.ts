import { describe, expect, it } from 'vitest';

import { CZ_OB_2026 } from '../rules/registry.js';
import type { Ruleset } from '../rules/types.js';
import { generateStartList, type StartListGenerationInput } from './generate.js';
import { insertLateEntry } from './late-entry.js';
import type { StartCompetitor } from './types.js';

const ZERO = Date.UTC(2026, 4, 10, 8, 0, 0);
const MIN = 60_000;
const CZ_SUPPORTED: Ruleset = { ...CZ_OB_2026, support: 'SUPPORTED' };

function baseInput(overrides: Partial<StartListGenerationInput> = {}): StartListGenerationInput {
  const competitors: StartCompetitor[] = Array.from({ length: 6 }, (_, index) => ({
    id: `h${index}`,
    classId: 'H21',
    clubId: `club${index % 3}`,
  }));
  return {
    seed: 'late',
    ruleset: CZ_SUPPORTED,
    competitionLevel: null,
    discipline: 'MIDDLE',
    zeroTimeMs: ZERO,
    corridors: [{ id: 'K1', name: 'K1' }],
    classes: [
      {
        classId: 'H21',
        courseId: 'A',
        corridorId: 'K1',
        intervalMs: 2 * MIN,
        firstStartOffsetMs: 0,
        vacantSlotsAfter: 2,
        drawMethod: 'RANDOM',
      },
    ],
    competitors,
    inputRevision: 1,
    generatedBy: 'user-1',
    generatedAtMs: ZERO,
    ...overrides,
  };
}

describe('insertLateEntry', () => {
  it('takes the earliest vacant slot and leaves every other start untouched', () => {
    const input = baseInput();
    const generated = generateStartList(input);
    const late: StartCompetitor = { id: 'late1', classId: 'H21', clubId: 'clubX' };
    const result = insertLateEntry({
      context: input,
      state: { assignments: generated.assignments, vacancies: generated.vacancies },
      competitor: late,
    });
    if (!result.ok) throw new Error(JSON.stringify(result.violations));
    expect(result.usedVacancy?.startTimeMs).toBe(ZERO + 12 * MIN);
    expect(result.assignment).toEqual({
      competitorId: 'late1',
      classId: 'H21',
      corridorId: 'K1',
      startTimeMs: ZERO + 12 * MIN,
    });
    expect(result.state.assignments.slice(0, generated.assignments.length)).toEqual(
      generated.assignments
    );
    expect(result.state.vacancies).toHaveLength(1);
    expect(result.validation.compliant).toBe(true);
  });

  it('appends after the last start when no vacancy is left', () => {
    const input = baseInput({
      classes: baseInput().classes.map(config => ({ ...config, vacantSlotsAfter: 0 })),
    });
    const generated = generateStartList(input);
    const result = insertLateEntry({
      context: input,
      state: { assignments: generated.assignments, vacancies: generated.vacancies },
      competitor: { id: 'late1', classId: 'H21', clubId: null },
    });
    expect(result.ok && result.usedVacancy).toBe(null);
    expect(result.ok && result.assignment.startTimeMs).toBe(ZERO + 12 * MIN);
  });

  describe('with mandatory club separation (SŘ II.1.5)', () => {
    const context = {
      ...baseInput(),
      competitionLevel: 'CZ_MCR' as const,
      competitors: [
        { id: 'h0', classId: 'H21', clubId: 'A' },
        { id: 'h1', classId: 'H21', clubId: 'B' },
      ],
    };
    const state = {
      assignments: [
        { competitorId: 'h0', classId: 'H21', corridorId: 'K1', startTimeMs: ZERO },
        { competitorId: 'h1', classId: 'H21', corridorId: 'K1', startTimeMs: ZERO + 4 * MIN },
      ],
      vacancies: [
        { classId: 'H21', corridorId: 'K1', startTimeMs: ZERO + 2 * MIN },
        { classId: 'H21', corridorId: 'K1', startTimeMs: ZERO + 6 * MIN },
      ],
    };

    it('skips a vacancy next to a clubmate and takes the next one', () => {
      const result = insertLateEntry({
        context,
        state,
        competitor: { id: 'late', classId: 'H21', clubId: 'A' },
      });
      expect(result.ok && result.usedVacancy?.startTimeMs).toBe(ZERO + 6 * MIN);
    });

    it('rejects with a clear reason when every slot would follow a clubmate', () => {
      const result = insertLateEntry({
        context,
        state: { ...state, vacancies: state.vacancies.slice(1) },
        competitor: { id: 'late', classId: 'H21', clubId: 'B' },
      });
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.violations[0]?.code).toBe('START_LATE_ENTRY_NO_SLOT');
      expect(result.violations[0]?.subjects).toEqual({
        classIds: ['H21'],
        competitorIds: ['late'],
      });
      expect(result.violations[0]?.suggestion).toBeTruthy();
      expect(result.violations.map(item => item.code)).toContain('START_CLUB_ADJACENT');
    });
  });

  it('respects the class window when appending', () => {
    const input = baseInput({
      classes: baseInput().classes.map(config => ({
        ...config,
        vacantSlotsAfter: 0,
        windowFromOffsetMs: 0,
        windowToOffsetMs: 10 * MIN,
      })),
    });
    const generated = generateStartList(input);
    const result = insertLateEntry({
      context: input,
      state: { assignments: generated.assignments, vacancies: generated.vacancies },
      competitor: { id: 'late1', classId: 'H21', clubId: null },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.violations.map(item => item.code)).toEqual([
      'START_LATE_ENTRY_NO_SLOT',
      'START_OUTSIDE_WINDOW',
    ]);
  });

  it('rejects a competitor who already has a start time', () => {
    const input = baseInput();
    const generated = generateStartList(input);
    const result = insertLateEntry({
      context: input,
      state: { assignments: generated.assignments, vacancies: generated.vacancies },
      competitor: { id: 'h0', classId: 'H21', clubId: 'club0' },
    });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.violations[0]?.code).toBe('START_DUPLICATE_ASSIGNMENT');
  });

  it('rejects a competitor of an unconfigured class', () => {
    const input = baseInput();
    const result = insertLateEntry({
      context: input,
      state: { assignments: [], vacancies: [] },
      competitor: { id: 'x', classId: 'NOPE', clubId: null },
    });
    expect(!result.ok && result.violations[0]?.code).toBe('START_INVALID_CONFIG');
  });

  it('prefers a slot that does not overload the corridor or share a first control', () => {
    const input = baseInput({
      corridors: [{ id: 'K1', name: 'K1', maxPerStart: 1 }],
      classes: [
        {
          classId: 'H21',
          courseId: 'A',
          corridorId: 'K1',
          intervalMs: 2 * MIN,
          firstStartOffsetMs: 0,
          vacantSlotsAfter: 2,
          drawMethod: 'RANDOM',
        },
        {
          classId: 'D21',
          courseId: 'B',
          corridorId: 'K1',
          intervalMs: 2 * MIN,
          firstStartOffsetMs: 12 * MIN,
          drawMethod: 'RANDOM',
        },
      ],
      competitors: [
        ...Array.from({ length: 6 }, (_, index) => ({
          id: `h${index}`,
          classId: 'H21',
          clubId: `club${index % 3}`,
        })),
        { id: 'd0', classId: 'D21', clubId: 'clubD' },
      ],
    });
    const generated = generateStartList(input);
    // The first vacant slot of H21 (12 min) is taken by D21 despite the limit of one.
    const result = insertLateEntry({
      context: input,
      state: { assignments: generated.assignments, vacancies: generated.vacancies },
      competitor: { id: 'late1', classId: 'H21', clubId: 'clubX' },
    });
    if (!result.ok) throw new Error(JSON.stringify(result.violations));
    expect(result.usedVacancy?.startTimeMs).toBe(ZERO + 14 * MIN);
    // The reserved slot at 12 min stays overloaded by the manual D21 start; the late entry is not part of it.
    const overloaded = result.validation.violations.filter(
      item => item.code === 'START_CORRIDOR_OVERLOADED'
    );
    expect(overloaded.flatMap(item => item.subjects?.competitorIds ?? [])).not.toContain('late1');
  });
});
