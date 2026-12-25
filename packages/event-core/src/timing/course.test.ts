import { describe, expect, it } from 'vitest';

import {
  CourseDefinitionError,
  evaluateCourse,
  flattenCourse,
  type CourseDefinition,
  type CourseElement,
} from './course.js';
import type { PunchEvidence } from './model.js';

const courseOf = (...elements: (number | readonly number[])[]): CourseDefinition => ({
  id: 'test',
  elements: elements.map((element): CourseElement =>
    typeof element === 'number' ? { code: element } : { type: 'FREE_ORDER', codes: element }
  ),
});

/** Punches one minute apart. */
const punchesOf = (...codes: number[]): PunchEvidence[] =>
  codes.map((controlCode, index) => ({ controlCode, timeMs: (index + 1) * 60_000 }));

const states = (course: CourseDefinition, punches: PunchEvidence[]) =>
  evaluateCourse(course, punches).positions.map(p => [p.controlCode, p.state, p.punchIndex]);

describe('evaluateCourse', () => {
  it('matches a valid ordered course', () => {
    const result = evaluateCourse(courseOf(31, 32, 33), punchesOf(31, 32, 33));
    expect(result.complete).toBe(true);
    expect(result.matchedCount).toBe(3);
    expect(result.positions.map(p => [p.position, p.punchIndex, p.timeMs])).toEqual([
      [1, 0, 60_000],
      [2, 1, 120_000],
      [3, 2, 180_000],
    ]);
    expect(result.unmatchedPunches).toEqual([]);
  });

  it('reports a missing control', () => {
    const result = evaluateCourse(courseOf(31, 32, 33), punchesOf(31, 33));
    expect(result.complete).toBe(false);
    expect(result.missing).toEqual([{ position: 2, controlCode: 32 }]);
    expect(result.wrongOrder).toEqual([]);
  });

  it('reports a control punched only out of sequence as WRONG_ORDER', () => {
    const result = evaluateCourse(courseOf(31, 32, 33), punchesOf(32, 31, 33));
    expect(result.missing).toEqual([]);
    expect(result.wrongOrder).toEqual([{ position: 2, controlCode: 32, punchIndices: [0] }]);
    expect(result.unmatchedPunches).toEqual([
      { punchIndex: 0, controlCode: 32, timeMs: 60_000, kind: 'WRONG_ORDER' },
    ]);
  });

  it('handles repeated controls (31, 32, 31, 33)', () => {
    const course = courseOf(31, 32, 31, 33);
    expect(states(course, punchesOf(31, 32, 31, 33))).toEqual([
      [31, 'MATCHED', 0],
      [32, 'MATCHED', 1],
      [31, 'MATCHED', 2],
      [33, 'MATCHED', 3],
    ]);
    // Second visit of 31 skipped: the single 31 punch is used by position 1, so position 3
    // is MISSING (not wrong order).
    expect(states(course, punchesOf(31, 32, 33))).toEqual([
      [31, 'MATCHED', 0],
      [32, 'MATCHED', 1],
      [31, 'MISSING', null],
      [33, 'MATCHED', 2],
    ]);
    // First visit skipped: the 31 punch belongs to the later occurrence.
    expect(states(course, punchesOf(32, 31, 33))).toEqual([
      [31, 'MISSING', null],
      [32, 'MATCHED', 0],
      [31, 'MATCHED', 1],
      [33, 'MATCHED', 2],
    ]);
  });

  it('accepts a free-order group in any order and reports visit order', () => {
    const course = courseOf(31, [32, 33, 34], 35);
    const result = evaluateCourse(course, punchesOf(31, 34, 32, 33, 35));
    expect(result.complete).toBe(true);
    expect(result.positions.map(p => [p.position, p.controlCode])).toEqual([
      [1, 31],
      [2, 34],
      [3, 32],
      [4, 33],
      [5, 35],
    ]);
    expect(flattenCourse(course)).toEqual([31, 32, 33, 34, 35]);
  });

  it('requires every group code between the surrounding fixed controls', () => {
    const course = courseOf(31, [32, 33, 34], 35);
    const missingOne = evaluateCourse(course, punchesOf(31, 34, 33, 35));
    expect(missingOne.missing).toEqual([{ position: 4, controlCode: 32 }]);

    const afterFollowing = evaluateCourse(course, punchesOf(31, 34, 33, 35, 32));
    expect(afterFollowing.wrongOrder).toEqual([
      { position: 4, controlCode: 32, punchIndices: [4] },
    ]);
    expect(afterFollowing.positions.find(p => p.controlCode === 35)?.state).toBe('MATCHED');
  });

  it('evaluates competitor-specific variants independently', () => {
    const variantA = courseOf(31, 32, 35);
    const variantB = courseOf(31, 33, 35);
    const punchesA = punchesOf(31, 32, 35);
    const punchesB = punchesOf(31, 33, 35);
    expect(evaluateCourse(variantA, punchesA).complete).toBe(true);
    expect(evaluateCourse(variantB, punchesB).complete).toBe(true);
    // Running the other fork is detected.
    const wrongFork = evaluateCourse(variantB, punchesA);
    expect(wrongFork.missing).toEqual([{ position: 2, controlCode: 33 }]);
    expect(wrongFork.extraPunches.map(p => p.controlCode)).toEqual([32]);
  });

  it('classifies extra and duplicate punches', () => {
    const result = evaluateCourse(courseOf(31, 32, 33), punchesOf(31, 31, 40, 32, 33));
    expect(result.complete).toBe(true);
    expect(result.duplicatePunches.map(p => p.punchIndex)).toEqual([1]);
    expect(result.extraPunches.map(p => [p.punchIndex, p.controlCode])).toEqual([[2, 40]]);
  });

  it('handles an empty course and no punches', () => {
    expect(evaluateCourse(courseOf(), punchesOf(31)).extraPunches).toHaveLength(1);
    const nothing = evaluateCourse(courseOf(31), []);
    expect(nothing.missing).toEqual([{ position: 1, controlCode: 31 }]);
  });

  it('rejects invalid course definitions', () => {
    expect(() => evaluateCourse(courseOf([]), [])).toThrow(CourseDefinitionError);
    expect(() => evaluateCourse(courseOf(-1), [])).toThrow(CourseDefinitionError);
  });
});
