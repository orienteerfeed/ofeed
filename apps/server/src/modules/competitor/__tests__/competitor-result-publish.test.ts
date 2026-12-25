import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  findCompetitor: vi.fn(),
  publishCompetitor: vi.fn(),
  publishClass: vi.fn(),
}));
vi.mock('../../../utils/context.js', () => ({
  default: { competitor: { findMany: mocks.findMany } },
}));
vi.mock('../competitor.service.js', () => ({
  findCompetitorByIdWithLegacyShape: mocks.findCompetitor,
}));
vi.mock('../../../utils/subscriptionUtils.js', () => ({
  publishUpdatedCompetitor: mocks.publishCompetitor,
  publishUpdatedCompetitors: mocks.publishClass,
}));

import { publishCompetitorResultChanges } from '../competitor-change.service.js';

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findCompetitor.mockImplementation(async (_db: unknown, id: number) => ({ id }));
  mocks.findMany.mockResolvedValue([{ classId: 3 }, { classId: 3 }, { classId: 4 }]);
});

describe('publishCompetitorResultChanges', () => {
  it('publishes each competitor once and every affected class result list', async () => {
    await publishCompetitorResultChanges('e1', [7, 7, 8]);
    expect(mocks.publishCompetitor).toHaveBeenCalledTimes(2);
    expect(mocks.publishCompetitor).toHaveBeenCalledWith('e1', { id: 7 });
    expect(mocks.findMany).toHaveBeenCalledWith({
      where: { id: { in: [7, 8] }, class: { eventId: 'e1' } },
      select: { classId: true },
    });
    expect(mocks.publishClass.mock.calls.map(([classId]) => classId)).toEqual([3, 4]);
  });

  it('reports a failed class publication and continues', async () => {
    const onError = vi.fn();
    mocks.publishClass.mockRejectedValueOnce(new Error('broker down'));
    await publishCompetitorResultChanges('e1', [7, 8], onError);
    expect(onError).toHaveBeenCalledWith(3, expect.any(Error));
    expect(mocks.publishClass).toHaveBeenCalledTimes(2);
  });

  it('does nothing without competitors', async () => {
    await publishCompetitorResultChanges('e1', []);
    expect(mocks.findMany).not.toHaveBeenCalled();
  });
});
