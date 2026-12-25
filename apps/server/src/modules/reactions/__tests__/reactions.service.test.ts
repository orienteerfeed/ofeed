import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppPrismaClient } from '../../../db/prisma-client.js';

vi.mock('../../../lib/pubsub.js', () => ({
  pubsub: { publish: vi.fn().mockResolvedValue(undefined) },
  REACTIONS_UPDATED: (id: string) => `REACTIONS_UPDATED_${id}`,
}));

const { setCompetitorReaction, flushReactionBatches } = await import('../reactions.service.js');
const { pubsub } = await import('../../../lib/pubsub.js');
const { reactionLimiter } = await import('../reactions.rate-limit.js');

const KEY = '3f0f0b6e-6a52-4d6b-9d49-3c2b6a8f4a10';
const anonymous = (key: string | null = KEY) => ({
  auth: { isAuthenticated: false as const, type: null },
  request: new Request('http://localhost/graphql', {
    headers: key ? { 'x-ofeed-viewer-key': key, 'x-forwarded-for': '203.0.113.7' } : {},
  }),
});
const signedIn = {
  auth: { isAuthenticated: true as const, type: 'jwt' as const, userId: 7 },
  request: new Request('http://localhost/graphql'),
};

type EventOverrides = Partial<{
  published: boolean;
  date: Date;
  reactionsEnabled: boolean;
  reactionsNegativePolicy: 'ALLOW' | 'YOUTH_POSITIVE_ONLY' | 'POSITIVE_ONLY';
  reactionsRequireSignIn: boolean;
}>;

function database(
  options: {
    event?: EventOverrides;
    cls?: { name: string; maxAge: number | null };
    prev?: string | null;
  } = {},
) {
  const event = {
    id: 'evt',
    published: true,
    date: new Date(),
    timezone: 'Europe/Prague',
    reactionsEnabled: true,
    reactionsNegativePolicy: 'ALLOW',
    reactionsRequireSignIn: false,
    ...options.event,
  };
  const cls = options.cls ?? { name: 'H21', maxAge: null };
  const tx = {
    competitorReaction: {
      findUnique: vi.fn().mockResolvedValue(options.prev ? { reaction: options.prev } : null),
      deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      createMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    competitorReactionCount: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      upsert: vi.fn().mockResolvedValue({}),
    },
  };
  const db = {
    competitor: {
      findFirst: vi.fn().mockResolvedValue({ id: 5, class: { ...cls, event } }),
    },
    class: { findMany: vi.fn().mockResolvedValue([{ id: 1, ...cls }]) },
    competitorReactionCount: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { competitorId: 5, reaction: 'like', count: 2, competitor: { classId: 1 } },
        ]),
    },
    event: { findUnique: vi.fn().mockResolvedValue(event) },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  return { db: db as unknown as AppPrismaClient, tx, raw: db };
}

const input = (reaction: string | null) => ({ eventId: 'evt', competitorId: 5, reaction });

describe('setCompetitorReaction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    reactionLimiter.sweep(0);
  });
  afterEach(() => vi.useRealTimers());

  it('creates a first reaction and increments the aggregate', async () => {
    const { db, tx } = database();
    const result = await setCompetitorReaction(db, anonymous(), input('like'));
    expect(tx.competitorReaction.createMany).toHaveBeenCalledWith(
      expect.objectContaining({ skipDuplicates: true }),
    );
    const viewerKey = (
      tx.competitorReaction.createMany.mock.calls[0][0] as { data: Array<{ viewerKey: string }> }
    ).data[0].viewerKey;
    expect(viewerKey).toMatch(/^d:[0-9a-f]{64}$/);
    expect(viewerKey).not.toContain(KEY);
    expect(tx.competitorReactionCount.upsert).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ reaction: 'like', counts: [{ reaction: 'like', count: 2 }] });
  });

  it('replaces a different reaction (decrement old, increment new)', async () => {
    const { db, tx } = database({ prev: 'like' });
    await setCompetitorReaction(db, anonymous(), input('fire'));
    expect(tx.competitorReaction.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { reaction: 'fire' } }),
    );
    expect(tx.competitorReactionCount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ reaction: 'like', count: { gt: 0 } }),
      }),
    );
    expect(tx.competitorReactionCount.upsert).toHaveBeenCalledTimes(1);
  });

  it('clears the reaction with null and never goes below zero', async () => {
    const { db, tx } = database({ prev: 'heart' });
    const result = await setCompetitorReaction(db, anonymous(), input(null));
    expect(tx.competitorReaction.deleteMany).toHaveBeenCalled();
    expect(tx.competitorReactionCount.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ count: { gt: 0 } }) }),
    );
    expect(result.reaction).toBeNull();
  });

  it('is a no-op when the reaction is unchanged (de-duplication)', async () => {
    const { db, tx } = database({ prev: 'like' });
    await setCompetitorReaction(db, anonymous(), input('like'));
    expect(tx.competitorReaction.updateMany).not.toHaveBeenCalled();
    expect(tx.competitorReaction.createMany).not.toHaveBeenCalled();
    expect(tx.competitorReactionCount.upsert).not.toHaveBeenCalled();
  });

  it('does not double count when a concurrent request wins the compare-and-set', async () => {
    const { db, tx } = database();
    tx.competitorReaction.createMany.mockResolvedValue({ count: 0 });
    tx.competitorReaction.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValue({ reaction: 'like' });
    await setCompetitorReaction(db, anonymous(), input('like'));
    expect(tx.competitorReactionCount.upsert).not.toHaveBeenCalled();
  });

  it('rejects unavailable, disabled and unpublished events', async () => {
    await expect(
      setCompetitorReaction(
        database({ event: { published: false } }).db,
        anonymous(),
        input('like'),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      setCompetitorReaction(
        database({ event: { reactionsEnabled: false } }).db,
        anonymous(),
        input('like'),
      ),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects reactions after the window closed', async () => {
    const { db } = database({ event: { date: new Date('2020-01-01T10:00:00Z') } });
    await expect(setCompetitorReaction(db, anonymous(), input('like'))).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('rejects a missing or malformed viewer key', async () => {
    await expect(
      setCompetitorReaction(database().db, anonymous(null), input('like')),
    ).rejects.toThrow(/viewer key/);
    await expect(
      setCompetitorReaction(database().db, anonymous('not-a-uuid'), input('like')),
    ).rejects.toThrow(/viewer key/);
  });

  it('requires sign-in when the organizer asks for it', async () => {
    const event = { reactionsRequireSignIn: true };
    await expect(
      setCompetitorReaction(database({ event }).db, anonymous(), input('like')),
    ).rejects.toMatchObject({ statusCode: 401 });
    const { db, tx } = database({ event });
    await setCompetitorReaction(db, signedIn, input('like'));
    const viewerKey = (
      tx.competitorReaction.createMany.mock.calls[0][0] as { data: Array<{ viewerKey: string }> }
    ).data[0].viewerKey;
    expect(viewerKey).toBe('u:7');
  });

  it('blocks negative reactions in youth classes under the default policy only', async () => {
    const youth = {
      event: { reactionsNegativePolicy: 'YOUTH_POSITIVE_ONLY' as const },
      cls: { name: 'D12', maxAge: 12 },
    };
    await expect(
      setCompetitorReaction(database(youth).db, anonymous(), input('bomb')),
    ).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(
      setCompetitorReaction(database(youth).db, anonymous(), input('fire')),
    ).resolves.toBeDefined();
    const adult = {
      event: { reactionsNegativePolicy: 'YOUTH_POSITIVE_ONLY' as const },
      cls: { name: 'H21', maxAge: null },
    };
    await expect(
      setCompetitorReaction(database(adult).db, anonymous(), input('bomb')),
    ).resolves.toBeDefined();
  });

  it('rejects unknown reaction keys', async () => {
    await expect(setCompetitorReaction(database().db, anonymous(), input('laugh'))).rejects.toThrow(
      /Invalid reaction/,
    );
  });

  it('rate limits a viewer', async () => {
    const { db } = database();
    for (let i = 0; i < 30; i += 1) await setCompetitorReaction(db, anonymous(), input('like'));
    await expect(setCompetitorReaction(db, anonymous(), input('like'))).rejects.toMatchObject({
      statusCode: 429,
    });
  });

  it('broadcasts a batched update with bursts', async () => {
    const { db } = database();
    await setCompetitorReaction(db, anonymous(), input('like'));
    await flushReactionBatches(db);
    expect(pubsub.publish).toHaveBeenCalledWith('REACTIONS_UPDATED_evt', {
      reactionsUpdated: expect.objectContaining({
        full: false,
        bursts: [{ competitorId: 5, reaction: 'like', n: 1 }],
      }),
    });
  });
});
