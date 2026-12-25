import { describe, expect, it, vi } from 'vitest';
import { purgeClosedReactionWindows } from '../reactions-cleanup.js';
import type { AppPrismaClient } from '../../../db/prisma-client.js';

function database(events: Array<{ id: string; date: Date; timezone: string }>) {
  const rows = [{ viewerKey: 'd:a', competitorId: 1 }];
  const findMany = vi.fn().mockResolvedValueOnce(rows).mockResolvedValue([]);
  const deleteMany = vi.fn().mockResolvedValue({ count: 1 });
  return {
    db: {
      event: { findMany: vi.fn().mockResolvedValue(events) },
      competitorReaction: { findMany, deleteMany },
    } as unknown as AppPrismaClient,
    deleteMany,
  };
}

describe('purgeClosedReactionWindows', () => {
  const now = new Date('2026-03-20T12:00:00Z');

  it('deletes per-viewer records of events whose window closed', async () => {
    const { db, deleteMany } = database([
      { id: 'old', date: new Date('2026-03-10T09:00:00Z'), timezone: 'Europe/Prague' },
    ]);
    await expect(purgeClosedReactionWindows(db, now)).resolves.toBe(1);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { eventId: 'old', OR: [{ viewerKey: 'd:a', competitorId: 1 }] },
    });
  });

  it('keeps events whose window is still open', async () => {
    const { db, deleteMany } = database([
      { id: 'recent', date: new Date('2026-03-13T09:00:00Z'), timezone: 'Europe/Prague' },
    ]);
    await expect(purgeClosedReactionWindows(db, now)).resolves.toBe(0);
    expect(deleteMany).not.toHaveBeenCalled();
  });
});
