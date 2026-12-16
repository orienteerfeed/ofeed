import { describe, expect, it } from 'vitest';

import { allocateStartSlots, type AllocatorClassInput, type AllocatorInput } from './allocator.js';
import type { StartClassConfig, StartCompetitor } from './types.js';

const ZERO = Date.UTC(2026, 4, 10, 8, 0, 0);
const MIN = 60_000;

function classInput(
  config: Partial<StartClassConfig> & { classId: string },
  count: number,
  clubs: readonly (string | null)[] = []
): AllocatorClassInput {
  const order: StartCompetitor[] = Array.from({ length: count }, (_, index) => ({
    id: `${config.classId}-${String(index).padStart(2, '0')}`,
    classId: config.classId,
    clubId: clubs[index] ?? null,
  }));
  return {
    config: {
      courseId: null,
      corridorId: 'K1',
      intervalMs: MIN,
      firstStartOffsetMs: null,
      drawMethod: 'RANDOM',
      ...config,
    },
    order,
  };
}

function input(
  classes: AllocatorClassInput[],
  extra: Partial<AllocatorInput> = {}
): AllocatorInput {
  return {
    zeroTimeMs: ZERO,
    // One start per interval, the strictest corridor.
    corridors: [
      { id: 'K1', name: 'Corridor 1', maxPerStart: 1 },
      { id: 'K2', name: 'Corridor 2', maxPerStart: 1 },
    ],
    classes,
    competitors: classes.flatMap(item => item.order),
    sharedCourseGapIntervalMultiple: 2,
    ...extra,
  };
}

function timesOf(classId: string, result: ReturnType<typeof allocateStartSlots>): number[] {
  return result.assignments
    .filter(item => item.classId === classId)
    .map(item => (item.startTimeMs - ZERO) / MIN);
}

describe('start slot allocator', () => {
  it('keeps the drawn order and the class interval', () => {
    const cls = classInput({ classId: 'H21', intervalMs: 2 * MIN }, 4);
    const result = allocateStartSlots(input([cls]));
    expect(result.assignments.map(item => item.competitorId)).toEqual(cls.order.map(c => c.id));
    expect(timesOf('H21', result)).toEqual([0, 2, 4, 6]);
    expect(result.findings).toEqual([]);
  });

  it('runs classes one after another in a corridor limited to one start and in parallel across corridors', () => {
    const result = allocateStartSlots(
      input([
        classInput({ classId: 'A', corridorId: 'K1' }, 3),
        classInput({ classId: 'B', corridorId: 'K1', intervalMs: 2 * MIN }, 2),
        classInput({ classId: 'C', corridorId: 'K2' }, 2),
      ])
    );
    // Default order: more competitors first, then classId.
    expect(timesOf('A', result)).toEqual([0, 1, 2]);
    expect(timesOf('B', result)).toEqual([3, 5]);
    expect(timesOf('C', result)).toEqual([0, 1]);
  });

  it('honours the configured class order', () => {
    const result = allocateStartSlots(
      input([classInput({ classId: 'A' }, 3), classInput({ classId: 'B' }, 2)], {
        classOrder: ['B'],
      })
    );
    expect(timesOf('B', result)).toEqual([0, 1]);
    expect(timesOf('A', result)).toEqual([2, 3, 4]);
  });

  it('keeps the shared-course gap of 2× the longer interval across corridors', () => {
    const result = allocateStartSlots(
      input([
        classInput({ classId: 'D21', courseId: 'C1', corridorId: 'K1', intervalMs: 2 * MIN }, 3),
        classInput({ classId: 'D35', courseId: 'C1', corridorId: 'K2', intervalMs: MIN }, 2),
      ])
    );
    expect(timesOf('D21', result)).toEqual([0, 2, 4]);
    // Last D21 start at 4 + 2 × max(2, 1) = 8.
    expect(timesOf('D35', result)).toEqual([8, 9]);
  });

  it('reserves vacant slots before and after the class', () => {
    const result = allocateStartSlots(
      input([classInput({ classId: 'H21', vacantSlotsBefore: 1, vacantSlotsAfter: 2 }, 2)])
    );
    expect(timesOf('H21', result)).toEqual([1, 2]);
    expect(result.vacancies.map(item => (item.startTimeMs - ZERO) / MIN)).toEqual([0, 3, 4]);
  });

  it('places manual classes exactly and packs automatic ones around them', () => {
    const result = allocateStartSlots(
      input([
        classInput({ classId: 'M', firstStartOffsetMs: 3 * MIN }, 2),
        classInput({ classId: 'A' }, 2),
        classInput({ classId: 'B' }, 2),
      ])
    );
    expect(timesOf('M', result)).toEqual([3, 4]);
    expect(timesOf('A', result)).toEqual([0, 1]);
    expect(timesOf('B', result)).toEqual([5, 6]);
  });

  it('preserves fixed assignments and builds the class grid around them', () => {
    const cls = classInput({ classId: 'H21' }, 4);
    const fixedId = cls.order[2]?.id ?? '';
    const result = allocateStartSlots(
      input([cls], { fixedAssignments: [{ competitorId: fixedId, startTimeMs: ZERO + MIN }] })
    );
    expect(result.assignments.find(item => item.competitorId === fixedId)?.startTimeMs).toBe(
      ZERO + MIN
    );
    expect(timesOf('H21', result)).toEqual([0, 1, 2, 3]);
    expect(new Set(result.assignments.map(item => item.competitorId)).size).toBe(4);
  });

  it('avoids blocked corridor slots', () => {
    const other = classInput({ classId: 'Z', firstStartOffsetMs: 30 * MIN }, 1);
    const result = allocateStartSlots(
      input([classInput({ classId: 'A' }, 3), other], {
        blockedSlots: [{ corridorId: 'K1', fromMs: ZERO + MIN, toMs: ZERO + 2 * MIN }],
      })
    );
    expect(timesOf('A', result)).toEqual([2, 3, 4]);
  });

  it('aligns automatic first starts to the granularity', () => {
    const result = allocateStartSlots(
      input(
        [
          classInput({ classId: 'A', intervalMs: 30_000 }, 3),
          classInput({ classId: 'B', intervalMs: 30_000 }, 1),
        ],
        { autoPlacementGranularityMs: MIN }
      )
    );
    expect(timesOf('A', result)).toEqual([0, 0.5, 1]);
    expect(timesOf('B', result)).toEqual([2]);
  });

  it('assigns bib numbers in start order when requested', () => {
    const result = allocateStartSlots(
      input([classInput({ classId: 'A' }, 2), classInput({ classId: 'B', corridorId: 'K2' }, 1)], {
        firstBibNumber: 101,
      })
    );
    expect(result.assignments.map(item => item.bibNumber)).toEqual([101, 102, 103]);
  });

  it('starts classes side by side in a corridor without a limit', () => {
    const result = allocateStartSlots(
      input([classInput({ classId: 'A' }, 3), classInput({ classId: 'B' }, 2)], {
        corridors: [{ id: 'K1', name: 'Corridor 1' }],
      })
    );
    expect(timesOf('A', result)).toEqual([0, 1, 2]);
    expect(timesOf('B', result)).toEqual([0, 1]);
  });

  it('keeps the corridor limit by moving the later class', () => {
    const result = allocateStartSlots(
      input(
        [
          classInput({ classId: 'A' }, 3),
          classInput({ classId: 'B' }, 3),
          classInput({ classId: 'C' }, 2),
        ],
        { corridors: [{ id: 'K1', name: 'Corridor 1', maxPerStart: 2 }] }
      )
    );
    expect(timesOf('A', result)).toEqual([0, 1, 2]);
    expect(timesOf('B', result)).toEqual([0, 1, 2]);
    expect(timesOf('C', result)).toEqual([3, 4]);
  });

  it('counts reserved vacant slots against the corridor limit', () => {
    const result = allocateStartSlots(
      input([classInput({ classId: 'A', vacantSlotsAfter: 1 }, 1), classInput({ classId: 'B' }, 1)])
    );
    expect(timesOf('A', result)).toEqual([0]);
    expect(timesOf('B', result)).toEqual([2]);
  });

  it('does not start two classes to the same first control at one instant of one start', () => {
    const result = allocateStartSlots(
      input(
        [
          classInput({ classId: 'A', firstControl: '31' }, 2),
          classInput({ classId: 'B', firstControl: '31' }, 2),
          classInput({ classId: 'C', firstControl: '32' }, 2),
        ],
        {
          corridors: [
            { id: 'K1', name: 'Corridor 1', startLocationId: 'S1' },
            { id: 'K2', name: 'Corridor 2', startLocationId: 'S1' },
          ],
        }
      )
    );
    expect(timesOf('A', result)).toEqual([0, 1]);
    expect(timesOf('B', result)).toEqual([2, 3]);
    expect(timesOf('C', result)).toEqual([0, 1]);
  });

  it('lets classes of different physical starts share a first control and an instant', () => {
    const result = allocateStartSlots(
      input(
        [
          classInput({ classId: 'A', corridorId: 'K1', firstControl: '31' }, 2),
          classInput({ classId: 'B', corridorId: 'K2', firstControl: '31' }, 2),
        ],
        {
          corridors: [
            { id: 'K1', name: 'Corridor 1', startLocationId: 'S1' },
            { id: 'K2', name: 'Corridor 2', startLocationId: 'S2' },
          ],
        }
      )
    );
    expect(timesOf('A', result)).toEqual([0, 1]);
    expect(timesOf('B', result)).toEqual([0, 1]);
  });

  it('does not place a class before the beginning of its start', () => {
    const result = allocateStartSlots(
      input(
        [
          classInput({ classId: 'A', corridorId: 'K1' }, 2),
          classInput({ classId: 'B', corridorId: 'K2' }, 2),
        ],
        {
          corridors: [
            { id: 'K1', name: 'Corridor 1', startLocationId: 'S1' },
            { id: 'K2', name: 'Corridor 2', startLocationId: 'S2' },
          ],
          starts: [
            { id: 'S1', name: 'Start A', firstStartOffsetMs: null },
            { id: 'S2', name: 'Start B', firstStartOffsetMs: 30 * MIN },
          ],
        }
      )
    );
    expect(timesOf('A', result)).toEqual([0, 1]);
    expect(timesOf('B', result)).toEqual([30, 31]);
  });

  it('counts fixed starts of other classes against the corridor limit', () => {
    const fixed = classInput({ classId: 'F' }, 1);
    const result = allocateStartSlots(
      input([classInput({ classId: 'A' }, 2), fixed], {
        fixedAssignments: [{ competitorId: fixed.order[0]?.id ?? '', startTimeMs: ZERO }],
      })
    );
    expect(timesOf('A', result)).toEqual([1, 2]);
  });

  it('skips classes with an invalid interval instead of looping', () => {
    const result = allocateStartSlots(input([classInput({ classId: 'A', intervalMs: 0 }, 2)]));
    expect(result.assignments).toEqual([]);
  });
});
