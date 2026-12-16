import { describe, expect, it } from 'vitest';

import {
  classGaps,
  clubNeighbours,
  corridorLimit,
  corridorLoads,
  corridorOverloads,
  firstControlClashes,
  type GridSlot,
} from './start-grid.js';
import type { StartCorridor } from './types.js';

const MIN = 60_000;

function slot(
  classId: string,
  minute: number,
  competitorId: string | null,
  clubId: string | null = null,
  corridorId = 'K1'
): GridSlot {
  return { classId, corridorId, startTimeMs: minute * MIN, competitorId, clubId };
}

const corridors: StartCorridor[] = [
  { id: 'K1', name: 'K1', startLocationId: 'S1', maxPerStart: 2 },
  { id: 'K2', name: 'K2', startLocationId: 'S1' },
  { id: 'K3', name: 'K3', startLocationId: 'S2' },
];

describe('start grid helpers', () => {
  it('treats only a positive integer as a corridor limit', () => {
    expect(corridorLimit({ maxPerStart: 3 })).toBe(3);
    expect(corridorLimit({ maxPerStart: 0 })).toBeNull();
    expect(corridorLimit({ maxPerStart: null })).toBeNull();
    expect(corridorLimit({ maxPerStart: 1.5 })).toBeNull();
    expect(corridorLimit(undefined)).toBeNull();
  });

  it('counts starts and vacant slots per corridor and instant', () => {
    const loads = corridorLoads([
      slot('A', 0, 'a1'),
      slot('B', 0, null),
      slot('A', 1, 'a2'),
      slot('C', 0, 'c1', null, 'K2'),
    ]);
    expect(loads.map(item => [item.corridorId, item.startTimeMs / MIN, item.slots.length])).toEqual(
      [
        ['K1', 0, 2],
        ['K2', 0, 1],
        ['K1', 1, 1],
      ]
    );
  });

  it('reports only the instants above the limit of the corridor', () => {
    const overloads = corridorOverloads(
      [slot('A', 0, 'a1'), slot('B', 0, 'b1'), slot('C', 0, 'c1'), slot('A', 1, 'a2')],
      corridors
    );
    expect(overloads).toHaveLength(1);
    expect(overloads[0]).toMatchObject({ corridorId: 'K1', limit: 2 });
    expect(overloads[0]?.slots).toHaveLength(3);
  });

  it('finds classes starting to one first control at one instant of one physical start', () => {
    const classes = [
      { classId: 'A', intervalMs: MIN, firstControl: '31' },
      { classId: 'B', intervalMs: MIN, firstControl: '31' },
      { classId: 'C', intervalMs: MIN, firstControl: '31' },
      { classId: 'D', intervalMs: MIN, firstControl: null },
      { classId: 'E', intervalMs: MIN, firstControl: null },
    ];
    const clashes = firstControlClashes(
      [
        slot('A', 0, 'a1'),
        slot('B', 0, 'b1', null, 'K2'),
        // Another physical start: no clash with A and B.
        slot('C', 0, 'c1', null, 'K3'),
        slot('D', 5, 'd1'),
        slot('E', 5, 'e1'),
        // A vacant slot is a start place too.
        slot('A', 3, 'a2'),
        slot('B', 3, null),
      ],
      corridors,
      classes
    );
    expect(clashes.map(item => [item.startTimeMs / MIN, item.classIds])).toEqual([
      [0, ['A', 'B']],
      [3, ['A', 'B']],
    ]);
  });

  it('measures gaps in whole intervals and ignores off-grid distances', () => {
    const classes = [{ classId: 'A', intervalMs: 2 * MIN }];
    expect(
      classGaps([slot('A', 0, 'a1'), slot('A', 2, 'a2'), slot('A', 8, 'a3')], classes)
    ).toEqual([{ classId: 'A', fromMs: 2 * MIN, toMs: 8 * MIN, missing: 2 }]);
    expect(classGaps([slot('A', 0, 'a1'), slot('A', 3, 'a2')], classes)).toEqual([]);
    expect(
      classGaps([slot('A', 0, 'a1'), slot('A', 4, null), slot('A', 6, 'a2')], classes)
    ).toEqual([{ classId: 'A', fromMs: 0, toMs: 4 * MIN, missing: 1 }]);
  });

  it('finds clubmates in directly consecutive intervals only', () => {
    const classes = [{ classId: 'A', intervalMs: 2 * MIN }];
    const pairs = clubNeighbours(
      [
        slot('A', 0, 'a1', 'club1'),
        slot('A', 2, 'a2', 'club1'),
        // A reserved slot between clubmates separates them.
        slot('A', 4, 'a3', 'club2'),
        slot('A', 6, null),
        slot('A', 8, 'a4', 'club2'),
        // No club, never clubmates.
        slot('A', 10, 'a5', null),
        slot('A', 12, 'a6', null),
        // A gap separates clubmates too.
        slot('A', 14, 'a7', 'club3'),
        slot('A', 18, 'a8', 'club3'),
      ],
      classes
    );
    expect(pairs.map(item => [item.first.competitorId, item.second.competitorId])).toEqual([
      ['a1', 'a2'],
    ]);
  });
});
