/**
 * Course evaluation: matches the punch sequence of a card against a resolved course.
 *
 * A course is an ordered list of elements; each element is a single control or an unordered
 * free-order group (CZ 4.1, partial free order). Variants/forks are supported by evaluating
 * the competitor-specific resolved course. Codes may repeat (e.g. 31, 32, 31, 33).
 *
 * Algorithm: a longest-common-subsequence style dynamic programme over (element, punch)
 * that maximises the number of matched course positions while keeping fixed controls in
 * order. A free-order group consumes a contiguous window of punches between the preceding
 * and following matched controls and matches its codes in any order inside that window.
 * Ties between equally good alignments are broken deterministically: earlier punches are
 * preferred for earlier positions, and a group takes the shortest window.
 *
 * Positions are 1-based and count controls only (start and finish are not positions).
 * Inside a free-order group the reported positions follow the order in which the group's
 * controls were actually visited (unvisited group controls follow, in definition order), so
 * that leg times stay monotonic.
 */

import type { PunchEvidence } from './model.js';
import { itemAt } from './internal.js';

export interface CourseControlElement {
  readonly type?: 'CONTROL';
  readonly code: number;
}

export interface FreeOrderGroup {
  readonly type: 'FREE_ORDER';
  readonly codes: readonly number[];
}

export type CourseElement = CourseControlElement | FreeOrderGroup;

/** A competitor-specific resolved course (a variant/fork is already resolved). */
export interface CourseDefinition {
  readonly id: string;
  readonly elements: readonly CourseElement[];
}

export class CourseDefinitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CourseDefinitionError';
  }
}

export type PositionState = 'MATCHED' | 'MISSING' | 'WRONG_ORDER';

export interface PositionMatch {
  readonly position: number;
  readonly controlCode: number;
  readonly elementIndex: number;
  readonly state: PositionState;
  readonly punchIndex: number | null;
  readonly timeMs: number | null;
}

export interface MissingControl {
  readonly position: number;
  readonly controlCode: number;
}

export interface WrongOrderControl {
  readonly position: number;
  readonly controlCode: number;
  /** Unmatched punches of this code that were made out of sequence. */
  readonly punchIndices: readonly number[];
}

export type UnmatchedPunchKind = 'DUPLICATE' | 'WRONG_ORDER' | 'EXTRA';

export interface UnmatchedPunch {
  readonly punchIndex: number;
  readonly controlCode: number;
  readonly timeMs: number | null;
  readonly kind: UnmatchedPunchKind;
}

export interface CourseEvaluation {
  readonly positions: readonly PositionMatch[];
  /** Positions whose code was not punched at all (outside matched occurrences). */
  readonly missing: readonly MissingControl[];
  /** Positions whose code was punched, but only out of sequence. */
  readonly wrongOrder: readonly WrongOrderControl[];
  /** Every punch not assigned to a course position, with its classification. */
  readonly unmatchedPunches: readonly UnmatchedPunch[];
  readonly extraPunches: readonly UnmatchedPunch[];
  readonly duplicatePunches: readonly UnmatchedPunch[];
  readonly matchedCount: number;
  readonly complete: boolean;
}

function isFreeOrder(element: CourseElement): element is FreeOrderGroup {
  return element.type === 'FREE_ORDER';
}

function assertControlCode(code: number, where: string): void {
  if (!Number.isSafeInteger(code) || code < 0) {
    throw new CourseDefinitionError(`${where}: control code must be a non-negative integer`);
  }
}

export function validateCourse(course: CourseDefinition): void {
  course.elements.forEach((element, index) => {
    if (isFreeOrder(element)) {
      if (element.codes.length === 0) {
        throw new CourseDefinitionError(`Element ${index}: free-order group must not be empty`);
      }
      element.codes.forEach(code => assertControlCode(code, `Element ${index}`));
    } else {
      assertControlCode(element.code, `Element ${index}`);
    }
  });
}

/** Control codes of the course in definition order (groups expanded in definition order). */
export function flattenCourse(course: CourseDefinition): number[] {
  const codes: number[] = [];
  for (const element of course.elements) {
    if (isFreeOrder(element)) codes.push(...element.codes);
    else codes.push(element.code);
  }
  return codes;
}

/** Counts how many group codes are matched by `punchCodes[from..to)` (multiset intersection). */
function groupMatchCount(
  groupCodes: readonly number[],
  punchCodes: readonly number[],
  from: number,
  to: number
): number {
  const remaining = new Map<number, number>();
  for (const code of groupCodes) remaining.set(code, (remaining.get(code) ?? 0) + 1);
  let matched = 0;
  for (let index = from; index < to; index += 1) {
    const code = itemAt(punchCodes, index);
    const left = remaining.get(code) ?? 0;
    if (left > 0) {
      remaining.set(code, left - 1);
      matched += 1;
    }
  }
  return matched;
}

/**
 * Evaluates a punch sequence (in card order) against a resolved course. Pure: inputs are
 * not modified.
 */
export function evaluateCourse(
  course: CourseDefinition,
  punches: readonly PunchEvidence[]
): CourseEvaluation {
  validateCourse(course);
  const elements = course.elements;
  const elementCount = elements.length;
  const punchCodes = punches.map(punch => punch.controlCode);
  const punchCount = punchCodes.length;
  const width = punchCount + 1;

  // best[e * width + j] = max matched positions for elements e.. and punches j..
  const best = new Int32Array((elementCount + 1) * width);
  const cell = (e: number, j: number): number => itemAt(best, e * width + j);

  for (let e = elementCount - 1; e >= 0; e -= 1) {
    const element = itemAt(elements, e);
    for (let j = punchCount; j >= 0; j -= 1) {
      let value = cell(e + 1, j);
      if (isFreeOrder(element)) {
        const remaining = new Map<number, number>();
        for (const code of element.codes) remaining.set(code, (remaining.get(code) ?? 0) + 1);
        let matched = 0;
        for (let end = j; end <= punchCount; end += 1) {
          value = Math.max(value, matched + cell(e + 1, end));
          if (end < punchCount) {
            const code = itemAt(punchCodes, end);
            const left = remaining.get(code) ?? 0;
            if (left > 0) {
              remaining.set(code, left - 1);
              matched += 1;
            }
          }
        }
      } else if (j < punchCount) {
        value = Math.max(value, cell(e, j + 1));
        if (itemAt(punchCodes, j) === element.code) value = Math.max(value, 1 + cell(e + 1, j + 1));
      }
      best[e * width + j] = value;
    }
  }

  // Reconstruct the alignment: per element, the list of (code, punchIndex | null).
  interface Slot {
    code: number;
    punchIndex: number | null;
    elementIndex: number;
  }
  const assignments: Slot[][] = [];
  let j = 0;
  for (let e = 0; e < elementCount; e += 1) {
    const element = itemAt(elements, e);
    const target = cell(e, j);
    if (!isFreeOrder(element)) {
      // Skip punches while the optimum allows it, unless this punch is an optimal match.
      let matchedAt: number | null = null;
      while (j < punchCount) {
        if (itemAt(punchCodes, j) === element.code && cell(e, j) === 1 + cell(e + 1, j + 1)) {
          matchedAt = j;
          j += 1;
          break;
        }
        if (cell(e, j) === cell(e, j + 1)) {
          j += 1;
          continue;
        }
        break;
      }
      assignments.push([{ code: element.code, punchIndex: matchedAt, elementIndex: e }]);
      continue;
    }

    let end = j;
    while (end <= punchCount) {
      if (groupMatchCount(element.codes, punchCodes, j, end) + cell(e + 1, end) === target) break;
      end += 1;
    }
    const slots: Slot[] = element.codes.map(code => ({ code, punchIndex: null, elementIndex: e }));
    for (let index = j; index < end; index += 1) {
      const code = itemAt(punchCodes, index);
      const slot = slots.find(
        candidate => candidate.code === code && candidate.punchIndex === null
      );
      if (slot) slot.punchIndex = index;
    }
    const visited = slots
      .filter(slot => slot.punchIndex !== null)
      .sort((a, b) => (a.punchIndex ?? 0) - (b.punchIndex ?? 0));
    const unvisited = slots.filter(slot => slot.punchIndex === null);
    assignments.push([...visited, ...unvisited]);
    j = end;
  }

  const matchedPunches = new Set<number>();
  for (const group of assignments) {
    for (const slot of group) if (slot.punchIndex !== null) matchedPunches.add(slot.punchIndex);
  }

  // Classify unmatched punches: consecutive repeats are duplicates first.
  const unmatchedIndices: number[] = [];
  for (let index = 0; index < punchCount; index += 1) {
    if (!matchedPunches.has(index)) unmatchedIndices.push(index);
  }
  const isDuplicate = (index: number): boolean =>
    index > 0 && itemAt(punchCodes, index) === itemAt(punchCodes, index - 1);

  const unmatchedPositionCodes = new Set<number>();
  for (const group of assignments) {
    for (const slot of group) if (slot.punchIndex === null) unmatchedPositionCodes.add(slot.code);
  }

  const unmatchedPunches: UnmatchedPunch[] = unmatchedIndices.map(index => {
    const punch = itemAt(punches, index);
    const kind: UnmatchedPunchKind = isDuplicate(index)
      ? 'DUPLICATE'
      : unmatchedPositionCodes.has(punch.controlCode)
        ? 'WRONG_ORDER'
        : 'EXTRA';
    return { punchIndex: index, controlCode: punch.controlCode, timeMs: punch.timeMs, kind };
  });

  const outOfSequenceByCode = new Map<number, number[]>();
  for (const punch of unmatchedPunches) {
    if (punch.kind !== 'WRONG_ORDER') continue;
    const list = outOfSequenceByCode.get(punch.controlCode) ?? [];
    list.push(punch.punchIndex);
    outOfSequenceByCode.set(punch.controlCode, list);
  }

  const positions: PositionMatch[] = [];
  const missing: MissingControl[] = [];
  const wrongOrder: WrongOrderControl[] = [];
  let position = 0;
  for (const group of assignments) {
    for (const slot of group) {
      position += 1;
      if (slot.punchIndex !== null) {
        positions.push({
          position,
          controlCode: slot.code,
          elementIndex: slot.elementIndex,
          state: 'MATCHED',
          punchIndex: slot.punchIndex,
          timeMs: itemAt(punches, slot.punchIndex).timeMs,
        });
        continue;
      }
      const outOfSequence = outOfSequenceByCode.get(slot.code);
      const state: PositionState = outOfSequence ? 'WRONG_ORDER' : 'MISSING';
      positions.push({
        position,
        controlCode: slot.code,
        elementIndex: slot.elementIndex,
        state,
        punchIndex: null,
        timeMs: null,
      });
      if (outOfSequence) {
        wrongOrder.push({ position, controlCode: slot.code, punchIndices: [...outOfSequence] });
      } else {
        missing.push({ position, controlCode: slot.code });
      }
    }
  }

  const matchedCount = cell(0, 0);
  return {
    positions,
    missing,
    wrongOrder,
    unmatchedPunches,
    extraPunches: unmatchedPunches.filter(punch => punch.kind === 'EXTRA'),
    duplicatePunches: unmatchedPunches.filter(punch => punch.kind === 'DUPLICATE'),
    matchedCount,
    complete: matchedCount === positions.length,
  };
}
