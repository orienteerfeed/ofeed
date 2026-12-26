import {
  REACTION_KEYS,
  isPositiveReaction,
  reactionSettingsSchema,
  setCompetitorReactionInputSchema,
  reactionEventInputSchema,
  type ReactionKey,
  type ReactionSettings,
} from '@repo/shared';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { GraphQLContext } from '../../graphql/context.types.js';
import { ValidationError } from '../../exceptions/index.js';
import { AuthzError, type AuthzAuthContext } from '../../utils/authz.js';
import { logger } from '../../lib/logging.js';
import { pubsub, REACTIONS_UPDATED } from '../../lib/pubsub.js';
import { requireEventPermission } from '../organizer/access.service.js';
import { writeAudit } from '../organizer/audit.js';
import {
  ReactionBatcher,
  mergeBursts,
  type ReactionBurst,
  type ReactionChange,
} from './reactions.batcher.js';
import { isPositiveOnly, isReactionWindowOpen } from './reactions.policy.js';
import { allowReaction } from './reactions.rate-limit.js';
import { reactionClientIp, resolveReactionViewer } from './reactions.viewer.js';

type Db = AppPrismaClient | Prisma.TransactionClient;
type ReactionCtx = Pick<GraphQLContext, 'auth' | 'request'>;

export type ReactionCount = { reaction: ReactionKey; count: number };
export type CompetitorReactionCounts = { competitorId: number; counts: ReactionCount[] };
export type MyReaction = { competitorId: number; reaction: ReactionKey };
export type ReactionsSnapshot = {
  settings: ReactionSettings;
  /** False once the reaction window has closed: counts stay visible, reacting is rejected. */
  windowOpen: boolean;
  positiveOnlyClassIds: number[];
  competitors: CompetitorReactionCounts[];
  mine: MyReaction[];
};
export type ReactionsUpdate = {
  full: boolean;
  competitors: CompetitorReactionCounts[];
  bursts: ReactionBurst[];
};
export type SetReactionResult = { reaction: ReactionKey | null; counts: ReactionCount[] };

const eventSelect = {
  id: true,
  published: true,
  date: true,
  timezone: true,
  reactionsEnabled: true,
  reactionsNegativePolicy: true,
  reactionsRequireSignIn: true,
} satisfies Prisma.EventSelect;

type ReactionEvent = Prisma.EventGetPayload<{ select: typeof eventSelect }>;

const settingsOf = (event: ReactionEvent): ReactionSettings => ({
  enabled: event.reactionsEnabled,
  negativePolicy: event.reactionsNegativePolicy,
  requireSignIn: event.reactionsRequireSignIn,
});

function parse<T>(
  schema: { safeParse: (v: unknown) => { success: boolean; data?: T } },
  v: unknown,
) {
  const parsed = schema.safeParse(v);
  if (!parsed.success) throw new ValidationError('Invalid reaction request');
  return parsed.data as T;
}

async function loadPublishedEvent(db: Db, eventId: string): Promise<ReactionEvent> {
  const event = await db.event.findFirst({
    where: { id: eventId, published: true },
    select: eventSelect,
  });
  if (!event) throw new AuthzError('Event unavailable', 404);
  return event;
}

/** Class ids whose negative reactions are hidden under the event policy. */
async function positiveOnlyClassIds(db: Db, event: ReactionEvent): Promise<number[]> {
  if (event.reactionsNegativePolicy === 'ALLOW') return [];
  const classes = await db.class.findMany({
    where: { eventId: event.id },
    select: { id: true, name: true, maxAge: true },
  });
  return classes
    .filter((cls) => isPositiveOnly(event.reactionsNegativePolicy, cls))
    .map((cls) => cls.id);
}

const NEGATIVE = new Set<ReactionKey>(REACTION_KEYS.filter((key) => !isPositiveReaction(key)));

/** Aggregates per competitor; negative counts of positive-only classes are not exposed. */
export async function loadCompetitorCounts(
  db: Db,
  event: ReactionEvent,
  competitorIds?: number[],
): Promise<CompetitorReactionCounts[]> {
  const hidden = new Set(await positiveOnlyClassIds(db, event));
  const rows = await db.competitorReactionCount.findMany({
    where: {
      count: { gt: 0 },
      competitor: {
        class: { eventId: event.id },
        ...(competitorIds ? { id: { in: competitorIds } } : {}),
      },
    },
    select: {
      competitorId: true,
      reaction: true,
      count: true,
      competitor: { select: { classId: true } },
    },
  });
  const byCompetitor = new Map<number, ReactionCount[]>();
  for (const row of rows) {
    if (hidden.has(row.competitor.classId) && NEGATIVE.has(row.reaction)) continue;
    const list = byCompetitor.get(row.competitorId) ?? [];
    list.push({ reaction: row.reaction, count: row.count });
    byCompetitor.set(row.competitorId, list);
  }
  // Competitors that lost their last reaction are reported with an empty list so clients clear them.
  for (const id of competitorIds ?? []) if (!byCompetitor.has(id)) byCompetitor.set(id, []);
  return [...byCompetitor].map(([competitorId, counts]) => ({
    competitorId,
    counts: counts.sort((a, b) => b.count - a.count),
  }));
}

const batchers = new WeakMap<object, ReactionBatcher>();

function batcherFor(db: AppPrismaClient): ReactionBatcher {
  const existing = batchers.get(db);
  if (existing) return existing;
  const created = new ReactionBatcher(
    async (eventId, changes) => {
      const event = await db.event.findUnique({ where: { id: eventId }, select: eventSelect });
      if (!event) return;
      const ids = [...new Set(changes.map((change) => change.competitorId))];
      const update: ReactionsUpdate = {
        full: false,
        competitors: await loadCompetitorCounts(db, event, ids),
        bursts: mergeBursts(changes),
      };
      await pubsub.publish(REACTIONS_UPDATED(eventId), { reactionsUpdated: update });
    },
    (error) => logger.warn('Reactions batch publish failed', { error }),
  );
  batchers.set(db, created);
  return created;
}

export async function flushReactionBatches(db: AppPrismaClient): Promise<void> {
  await batchers.get(db)?.flushAll();
}

/**
 * A reaction made anonymously on this device before signing in becomes the user's own, so one
 * person never counts twice. If the user already reacted, the anonymous duplicate is removed.
 */
async function adoptDeviceReaction(
  tx: Prisma.TransactionClient,
  viewerKey: string,
  deviceKey: string,
  competitorId: number,
  eventId: string,
): Promise<ReactionChange[]> {
  const legacy = await tx.competitorReaction.findUnique({
    where: { viewerKey_competitorId: { viewerKey: deviceKey, competitorId } },
    select: { reaction: true },
  });
  if (!legacy) return [];
  const removed = await tx.competitorReaction.deleteMany({
    where: { viewerKey: deviceKey, competitorId, reaction: legacy.reaction },
  });
  if (removed.count !== 1) return [];
  const moved = await tx.competitorReaction.createMany({
    data: [{ viewerKey, competitorId, eventId, reaction: legacy.reaction }],
    skipDuplicates: true,
  });
  if (moved.count === 1) return [];
  await tx.competitorReactionCount.updateMany({
    where: { competitorId, reaction: legacy.reaction, count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
  return [{ competitorId, reaction: legacy.reaction, delta: -1 }];
}

async function applyChange(
  tx: Prisma.TransactionClient,
  viewerKey: string,
  competitorId: number,
  eventId: string,
  next: ReactionKey | null,
): Promise<ReactionChange[] | null> {
  // Compare-and-set against the observed row so concurrent taps cannot double count.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const prev = await tx.competitorReaction.findUnique({
      where: { viewerKey_competitorId: { viewerKey, competitorId } },
      select: { reaction: true },
    });
    if ((prev?.reaction ?? null) === next) return [];
    let won: boolean;
    if (next === null) {
      const removed = await tx.competitorReaction.deleteMany({
        where: { viewerKey, competitorId, reaction: prev?.reaction },
      });
      won = removed.count === 1;
    } else if (prev) {
      const updated = await tx.competitorReaction.updateMany({
        where: { viewerKey, competitorId, reaction: prev.reaction },
        data: { reaction: next },
      });
      won = updated.count === 1;
    } else {
      const created = await tx.competitorReaction.createMany({
        data: [{ viewerKey, competitorId, eventId, reaction: next }],
        skipDuplicates: true,
      });
      won = created.count === 1;
    }
    if (!won) continue;
    const changes: ReactionChange[] = [];
    if (prev) {
      await tx.competitorReactionCount.updateMany({
        where: { competitorId, reaction: prev.reaction, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      });
      changes.push({ competitorId, reaction: prev.reaction, delta: -1 });
    }
    if (next) {
      await tx.competitorReactionCount.upsert({
        where: { competitorId_reaction: { competitorId, reaction: next } },
        create: { competitorId, reaction: next, count: 1 },
        update: { count: { increment: 1 } },
      });
      changes.push({ competitorId, reaction: next, delta: 1 });
    }
    return changes;
  }
  return null;
}

export async function setCompetitorReaction(
  db: AppPrismaClient,
  ctx: ReactionCtx,
  input: unknown,
): Promise<SetReactionResult> {
  const data = parse<ReturnType<typeof setCompetitorReactionInputSchema.parse>>(
    setCompetitorReactionInputSchema,
    input,
  );
  const competitor = await db.competitor.findFirst({
    where: { id: data.competitorId, class: { eventId: data.eventId } },
    select: {
      id: true,
      class: { select: { name: true, maxAge: true, event: { select: eventSelect } } },
    },
  });
  if (!competitor || !competitor.class.event.published) {
    throw new AuthzError('Competitor unavailable', 404);
  }
  const event = competitor.class.event;
  if (!event.reactionsEnabled) throw new AuthzError('Reactions are disabled for this event', 403);
  if (!isReactionWindowOpen(event))
    throw new AuthzError('Reactions are closed for this event', 403);

  const viewer = resolveReactionViewer(ctx);
  if (!viewer) throw new ValidationError('Missing or invalid viewer key');
  if (event.reactionsRequireSignIn && !viewer.signedIn) {
    throw new AuthzError('Sign in to react', 401);
  }
  if (
    data.reaction &&
    isPositiveOnly(event.reactionsNegativePolicy, competitor.class) &&
    !isPositiveReaction(data.reaction)
  ) {
    throw new AuthzError('This reaction is not available for this class', 403);
  }
  if (
    !allowReaction({
      viewerId: viewer.id,
      ip: reactionClientIp(ctx),
      competitorId: data.competitorId,
      eventId: event.id,
    })
  ) {
    throw new AuthzError('Too many reactions, slow down', 429);
  }

  // READ COMMITTED so each compare-and-set retry sees rows committed by a concurrent request;
  // under the default REPEATABLE READ the first read pins a snapshot and a lost race never clears.
  const changes = await db.$transaction(
    async (tx) => {
      const adopted =
        viewer.signedIn && viewer.deviceId
          ? await adoptDeviceReaction(tx, viewer.id, viewer.deviceId, data.competitorId, event.id)
          : [];
      const applied = await applyChange(tx, viewer.id, data.competitorId, event.id, data.reaction);
      return applied === null ? null : [...adopted, ...applied];
    },
    { isolationLevel: 'ReadCommitted' },
  );
  if (changes === null) throw new AuthzError('Reaction conflict, try again', 409);
  const batcher = batcherFor(db);
  for (const change of changes) batcher.record(event.id, change);

  const [counts] = await loadCompetitorCounts(db, event, [data.competitorId]);
  return { reaction: data.reaction, counts: counts?.counts ?? [] };
}

export async function getEventReactions(
  db: AppPrismaClient,
  ctx: ReactionCtx,
  input: unknown,
): Promise<ReactionsSnapshot> {
  const { eventId } = parse<{ eventId: string }>(reactionEventInputSchema, input);
  const event = await loadPublishedEvent(db, eventId);
  const viewer = resolveReactionViewer(ctx);
  const [competitors, hidden, mine] = await Promise.all([
    loadCompetitorCounts(db, event),
    positiveOnlyClassIds(db, event),
    viewer
      ? db.competitorReaction.findMany({
          where: {
            eventId,
            viewerKey: {
              in: viewer.signedIn && viewer.deviceId ? [viewer.id, viewer.deviceId] : [viewer.id],
            },
          },
          select: { viewerKey: true, competitorId: true, reaction: true },
        })
      : Promise.resolve([]),
  ]);
  // The user's own row wins over an anonymous one made earlier on the same device.
  const own = new Map<number, ReactionKey>();
  for (const row of [...mine].sort(
    (a, b) => Number(a.viewerKey.startsWith('u:')) - Number(b.viewerKey.startsWith('u:')),
  )) {
    own.set(row.competitorId, row.reaction);
  }
  return {
    settings: settingsOf(event),
    windowOpen: isReactionWindowOpen(event),
    positiveOnlyClassIds: hidden,
    competitors,
    mine: [...own].map(([competitorId, reaction]) => ({ competitorId, reaction })),
  };
}

export async function reactionsFullUpdate(
  db: AppPrismaClient,
  eventId: string,
): Promise<ReactionsUpdate> {
  const event = await loadPublishedEvent(db, eventId);
  return { full: true, competitors: await loadCompetitorCounts(db, event), bursts: [] };
}

export async function getReactionSettings(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
): Promise<ReactionSettings> {
  await requireEventPermission(db, auth, eventId, 'event.read');
  const event = await db.event.findUniqueOrThrow({ where: { id: eventId }, select: eventSelect });
  return settingsOf(event);
}

export async function updateReactionSettings(
  db: AppPrismaClient,
  auth: AuthzAuthContext,
  eventId: string,
  input: unknown,
): Promise<ReactionSettings> {
  const access = await requireEventPermission(db, auth, eventId, 'event.update');
  const next = parse<ReactionSettings>(reactionSettingsSchema, input);
  return db.$transaction(async (tx) => {
    const before = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: eventSelect,
    });
    const updated = await tx.event.update({
      where: { id: eventId },
      data: {
        reactionsEnabled: next.enabled,
        reactionsNegativePolicy: next.negativePolicy,
        reactionsRequireSignIn: next.requireSignIn,
      },
      select: eventSelect,
    });
    await writeAudit(tx, {
      actorId: access.userId,
      eventId,
      organizationId: access.organizationId,
      action: 'event.reactions.settings',
      targetType: 'event',
      targetId: eventId,
      details: { from: settingsOf(before), to: next },
    });
    return settingsOf(updated);
  });
}
