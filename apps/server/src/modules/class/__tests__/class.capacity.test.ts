import { describe, expect, it } from 'vitest';

import { computeClassCapacity, UNLIMITED_PLACES } from '../class.capacity.js';

describe('computeClassCapacity — FreeStart mode', () => {
  it('returns max minus live count when max is set', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'FreeStart',
        maxNumberOfCompetitors: 50,
        competitorCount: 17,
        vacancyCount: 0,
      }),
    ).toEqual({ availableCount: 33, unlimited: false, capacityMode: 'FreeStart', isFull: false });
  });

  it('has no limit when max is null', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'FreeStart',
        maxNumberOfCompetitors: null,
        competitorCount: 5,
        vacancyCount: 0,
      }),
    ).toEqual({
      availableCount: UNLIMITED_PLACES,
      unlimited: true,
      capacityMode: 'FreeStart',
      isFull: false,
    });
  });

  it('clamps to 0 when competitors exceed max', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'FreeStart',
        maxNumberOfCompetitors: 10,
        competitorCount: 12,
        vacancyCount: 0,
      }),
    ).toEqual({ availableCount: 0, unlimited: false, capacityMode: 'FreeStart', isFull: true });
  });

  it('is full when max equals competitor count', () => {
    const result = computeClassCapacity({
      effectiveStartMode: 'FreeStart',
      maxNumberOfCompetitors: 20,
      competitorCount: 20,
      vacancyCount: 0,
    });
    expect(result.isFull).toBe(true);
    expect(result.availableCount).toBe(0);
  });

  it('subtracts pending entries that have not yet become competitors', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'FreeStart',
        maxNumberOfCompetitors: 20,
        competitorCount: 12,
        pendingEntryCount: 3,
        vacancyCount: 0,
      }),
    ).toEqual({ availableCount: 5, unlimited: false, capacityMode: 'FreeStart', isFull: false });
  });
});

describe('computeClassCapacity — StartSlot mode', () => {
  it('is bound by the slots when max is null', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'StartList',
        maxNumberOfCompetitors: null,
        competitorCount: 10,
        vacancyCount: 7,
      }),
    ).toEqual({ availableCount: 7, unlimited: false, capacityMode: 'StartSlot', isFull: false });
  });

  it('is full when vacancyCount is 0 (max set)', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'StartList',
        maxNumberOfCompetitors: 100,
        competitorCount: 30,
        vacancyCount: 0,
      }),
    ).toEqual({ availableCount: 0, unlimited: false, capacityMode: 'StartSlot', isFull: true });
  });

  it('caps availableCount at headroom when max is the tighter constraint', () => {
    // 120 max, 105 registered → headroom = 15; but 25 slots → min(25, 15) = 15
    expect(
      computeClassCapacity({
        effectiveStartMode: 'StartList',
        maxNumberOfCompetitors: 120,
        competitorCount: 105,
        vacancyCount: 25,
      }),
    ).toEqual({ availableCount: 15, unlimited: false, capacityMode: 'StartSlot', isFull: false });
  });

  it('caps availableCount at vacancyCount when slots are the tighter constraint', () => {
    // 100 max, 10 registered → headroom = 90; but only 7 slots → min(7, 90) = 7
    expect(
      computeClassCapacity({
        effectiveStartMode: 'StartList',
        maxNumberOfCompetitors: 100,
        competitorCount: 10,
        vacancyCount: 7,
      }),
    ).toEqual({ availableCount: 7, unlimited: false, capacityMode: 'StartSlot', isFull: false });
  });

  it('is full when competitors have reached max, even with slots remaining', () => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'StartList',
        maxNumberOfCompetitors: 50,
        competitorCount: 50,
        vacancyCount: 3,
      }),
    ).toEqual({ availableCount: 0, unlimited: false, capacityMode: 'StartSlot', isFull: true });
  });
});

describe('computeClassCapacity — before the draw', () => {
  it.each([
    [null, { availableCount: UNLIMITED_PLACES, unlimited: true, isFull: false }],
    [16, { availableCount: 0, unlimited: false, isFull: true }],
  ])('a StartList class with the limit %s', (maxNumberOfCompetitors, expected) => {
    expect(
      computeClassCapacity({
        effectiveStartMode: 'StartList',
        maxNumberOfCompetitors,
        competitorCount: 16,
        vacancyCount: 0,
        startListPending: true,
      }),
    ).toEqual({ ...expected, capacityMode: 'FreeStart' });
  });
});

describe('shared start modes', () => {
  it.each(['MassStart', 'WaveStart', 'PursuitStart', 'FreeStart'])(
    '%s uses capacity without exclusive vacancies',
    (effectiveStartMode) => {
      expect(
        computeClassCapacity({
          effectiveStartMode,
          maxNumberOfCompetitors: 20,
          competitorCount: 5,
          pendingEntryCount: 2,
          vacancyCount: 0,
        }),
      ).toEqual({ availableCount: 13, unlimited: false, capacityMode: 'FreeStart', isFull: false });
    },
  );
});
