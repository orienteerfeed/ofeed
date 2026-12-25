import { describe, expect, it, vi } from 'vitest';

import { isStartListPending, loadStartListPending } from '../class.start-slots.js';

const presence = {
  effectiveStartMode: 'StartList',
  event: { dataSource: 'OFEED' as const, startListRevisions: [] },
  vacancyCount: 0,
  timedCount: 0,
};

describe('isStartListPending', () => {
  it('holds for a StartList class that OFeed has not drawn', () => {
    expect(isStartListPending(presence)).toBe(true);
    expect(isStartListPending({ ...presence, event: { dataSource: 'ORIS' } })).toBe(true);
  });

  it.each([
    ['free start', { effectiveStartMode: 'FreeStart' }],
    ['another data source', { event: { dataSource: 'QUICKEVENT' as const } }],
    ['no data source', { event: { dataSource: null } }],
    ['a published start list', { event: { ...presence.event, startListRevisions: [{}] } }],
    ['vacant slots', { vacancyCount: 1 }],
    ['competitors with a start time', { timedCount: 1 }],
  ])('does not hold with %s', (_, overrides) => {
    expect(isStartListPending({ ...presence, ...overrides })).toBe(false);
  });
});

describe('loadStartListPending', () => {
  it('reads the class only when its start mode has slots', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      event: presence.event,
      competitors: [],
      _count: { startSlotVacancies: 0 },
    });
    const db = { class: { findUnique } } as never;
    expect(await loadStartListPending(db, 3, 'FreeStart')).toBe(false);
    expect(findUnique).not.toHaveBeenCalled();
    expect(await loadStartListPending(db, 3, 'StartList')).toBe(true);
    findUnique.mockResolvedValue(null);
    expect(await loadStartListPending(db, 3, 'StartList')).toBe(false);
  });
});
