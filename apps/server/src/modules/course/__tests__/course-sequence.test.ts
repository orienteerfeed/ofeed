import { describe, expect, it } from 'vitest';

import {
  controlCodesOf,
  newSequence,
  rebuildSequence,
  type SequenceRow,
} from '../course-sequence.js';

const row = (
  controlCode: string,
  type: SequenceRow['type'] = 'CONTROL',
  patch: Partial<SequenceRow> = {},
): SequenceRow => ({
  controlId: Number.parseInt(controlCode, 10) || null,
  controlCode,
  type,
  mapText: null,
  mapTextX: null,
  mapTextY: null,
  mapTextUnit: null,
  legLength: null,
  score: null,
  randomOrder: false,
  specialInstruction: 'NONE',
  tapedRouteLength: null,
  ...patch,
});
const controls = (...codes: number[]) => codes.map((id) => ({ id, code: String(id) }));
const rows = [
  row('S1', 'START'),
  row('31', null, { legLength: 100, mapText: '1' }),
  row('X1', 'CROSSING_POINT', { legLength: 20 }),
  row('32', 'CONTROL', { legLength: 200 }),
  row('33', 'CONTROL', { legLength: 300 }),
  row('F1', 'FINISH', { legLength: 50 }),
];
const shape = (result: SequenceRow[]) => result.map((item) => [item.controlCode, item.legLength]);

describe('rebuildSequence', () => {
  it('replaces one control and forgets only the legs that changed', () => {
    const result = rebuildSequence(rows, controls(31, 45, 33));
    expect(shape(result)).toEqual([
      ['S1', null],
      ['31', 100],
      ['X1', 20],
      ['45', null],
      ['33', null],
      ['F1', 50],
    ]);
    expect(result[1]!.mapText).toBe('1');
  });

  it('keeps every row when the order stays', () => {
    expect(rebuildSequence(rows, controls(31, 32, 33))).toEqual([
      rows[0],
      rows[1],
      ...rows.slice(2),
    ]);
  });

  it('supports a control visited twice', () => {
    const result = rebuildSequence(rows, controls(31, 32, 31, 33));
    expect(controlCodesOf(result)).toEqual(['31', '32', '31', '33']);
    expect(result[4]).toMatchObject({ type: 'CONTROL', mapText: null, legLength: null });
  });

  it('adds free-order controls to a free-order course', () => {
    const score = [row('31', 'CONTROL', { randomOrder: true })];
    expect(rebuildSequence(score, controls(31, 32)).map((item) => item.randomOrder)).toEqual([
      true,
      true,
    ]);
  });
});

describe('newSequence', () => {
  const terminal = (id: number, code: string, type: string) => ({ id, code, type });

  it('runs from the start to the finish of the event', () => {
    const base = newSequence([terminal(1, 'S1', 'START'), terminal(2, 'F1', 'FINISH')]);
    expect(rebuildSequence(base, controls(31)).map((item) => item.controlCode)).toEqual([
      'S1',
      '31',
      'F1',
    ]);
  });

  it('does not guess between several starts', () => {
    expect(newSequence([terminal(1, 'S1', 'START'), terminal(2, 'S2', 'START')])).toEqual([]);
  });
});
