import { describe, expect, it } from 'vitest';

import { planSmartBreaks } from '@/pages/Event/Reports/report-layout';

const plan = (heights: number[], columns = 2) =>
  planSmartBreaks({ heights, columns, firstHeight: 100, pageHeight: 120 });

describe('planSmartBreaks', () => {
  it('leaves groups that fit the column alone', () => {
    expect(plan([30, 30, 30])).toEqual([false, false, false]);
  });

  it('moves a group that would be cut to the next column when this one is well filled', () => {
    // 70 used of 100, 40 does not fit the rest and fits a column.
    expect(plan([70, 40])).toEqual([false, true]);
  });

  it('lets the group flow when the column is still mostly empty', () => {
    // 30 used of 100: moving the group would waste 70.
    expect(plan([30, 90])).toEqual([false, false]);
  });

  it('never keeps a group taller than a column', () => {
    expect(plan([70, 130])).toEqual([false, false]);
  });

  it('counts what a cut group leaves in the next column', () => {
    // 110 is taller than a column: 40 stay in the first, 70 go to the second.
    expect(plan([60, 110, 20])).toEqual([false, false, false]);
    // 50 does not fit the 30 left of the second column that is 70 full.
    expect(plan([60, 110, 50])).toEqual([false, false, true]);
    // The second column is only 40 full: 70 does not fit but flows on.
    expect(plan([30, 110, 70])).toEqual([false, false, false]);
  });

  it('uses the page height after the first page', () => {
    // Two columns on the first page of 100, then columns of 120.
    expect(plan([90, 90, 90, 90, 40])).toEqual([false, true, true, true, true]);
    // The second page has columns of 120: 90 and 30 fill the third exactly.
    expect(plan([100, 100, 90, 30])).toEqual([false, true, true, false]);
  });

  it('works with a single column', () => {
    expect(plan([80, 50], 1)).toEqual([false, true]);
  });
});
