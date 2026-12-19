import { describe, expect, it } from 'vitest';
import type { ClassVisibility } from '../../visibility/event-visibility.policy.js';
import { presentResults } from '../tools/results.tools.js';

const rows = [
  { id: 1, firstname: 'Ana', lastname: 'Zed', status: 'OK', time: 1300, organisation: null },
  { id: 2, firstname: 'Bo', lastname: 'Alp', status: 'OK', time: 1200, organisation: null },
  {
    id: 3,
    firstname: 'Cy',
    lastname: 'Mid',
    status: 'MissingPunch',
    time: 1100,
    organisation: null,
  },
];

const visibility = (mode: ClassVisibility['resultMode']): ClassVisibility => ({
  classId: 1,
  resultMode: mode,
  showRanks: mode === 'Default',
  showTimes: mode !== 'UnorderedNoTimes',
  splitsVisible: mode === 'Default',
  splitsReason: 'PUBLISHED',
  analyticsAllowed: mode === 'Default',
});

describe('result list presentation', () => {
  it('Default ranks by time and shows time behind', () => {
    const result = presentResults(rows, visibility('Default'));
    expect(result.map((row) => [row.competitorId, row.rank, row.behindSeconds])).toEqual([
      [2, 1, 0],
      [1, 2, 100],
      [3, null, null],
    ]);
  });

  it('Unordered sorts alphabetically with times but no ranks', () => {
    const result = presentResults(rows, visibility('Unordered'));
    expect(result.map((row) => row.competitorId)).toEqual([2, 1, 3]);
    expect(result.every((row) => row.rank === null && row.behindSeconds === null)).toBe(true);
    expect(result[0]!.timeSeconds).toBe(1200);
  });

  it('UnorderedNoTimes reveals neither ranks nor times', () => {
    const result = presentResults(rows, visibility('UnorderedNoTimes'));
    expect(
      result.every(
        (row) => row.rank === null && row.timeSeconds === null && row.behindSeconds === null,
      ),
    ).toBe(true);
    // Alphabetical order must not leak the ranking.
    expect(result.map((row) => row.competitorId)).toEqual([2, 1, 3]);
  });
});
