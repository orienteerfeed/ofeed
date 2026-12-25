import type { AppPrismaClient } from '../../db/prisma-client.js';
import { reactionWindowClosesAt, REACTION_RETENTION_DAYS } from './reactions.policy.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 1000;

/**
 * Deletes per-viewer reaction records of events whose reaction window has closed (ADR 0035,
 * GDPR Art. 5(1)(e)). Aggregates are kept. Idempotent and bounded, so every replica may run it.
 */
export async function purgeClosedReactionWindows(
  prisma: AppPrismaClient,
  now: Date = new Date(),
): Promise<number> {
  // Cheap pre-filter: nothing can have closed before date + retention days. Exact close time
  // (event timezone, end of local day) is checked per event below.
  const candidates = await prisma.event.findMany({
    where: {
      date: { lte: new Date(now.getTime() - REACTION_RETENTION_DAYS * DAY_MS) },
      competitorReactions: { some: {} },
    },
    select: { id: true, date: true, timezone: true },
    take: 100,
  });
  let deleted = 0;
  for (const event of candidates) {
    if (reactionWindowClosesAt(event).getTime() > now.getTime()) continue;
    for (;;) {
      const rows = await prisma.competitorReaction.findMany({
        where: { eventId: event.id },
        select: { viewerKey: true, competitorId: true },
        take: BATCH,
      });
      if (!rows.length) break;
      const removed = await prisma.competitorReaction.deleteMany({
        where: { eventId: event.id, OR: rows },
      });
      deleted += removed.count;
    }
  }
  return deleted;
}

export function startReactionsCleanup(
  prisma: AppPrismaClient,
  reportError: (error: unknown) => void,
  intervalMs: number = DAY_MS,
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void>;
  const clean = async () => {
    try {
      await purgeClosedReactionWindows(prisma);
    } catch (error) {
      reportError(error);
    } finally {
      if (!stopped) {
        timer = setTimeout(() => {
          running = clean();
        }, intervalMs);
        timer.unref();
      }
    }
  };
  running = clean();
  return async () => {
    stopped = true;
    clearTimeout(timer);
    await running;
  };
}
