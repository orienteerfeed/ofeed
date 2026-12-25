import { REACTION_KEYS, reactionNegativePolicySchema, type ReactionKey } from '@repo/shared';
import { builder } from '../../graphql/builder.js';
import { REACTIONS_UPDATED, subscribeWithInitial } from '../../lib/pubsub.js';
import {
  getEventReactions,
  getReactionSettings,
  reactionsFullUpdate,
  setCompetitorReaction,
  updateReactionSettings,
  type CompetitorReactionCounts,
  type MyReaction,
  type ReactionCount,
  type ReactionsSnapshot,
  type ReactionsUpdate,
  type SetReactionResult,
} from './reactions.service.js';
import type { ReactionBurst } from './reactions.batcher.js';
import type { ReactionSettings } from '@repo/shared';

const ReactionKeyEnum = builder.enumType('ReactionKey', { values: REACTION_KEYS });
const NegativePolicyEnum = builder.enumType('ReactionNegativePolicy', {
  values: reactionNegativePolicySchema.options,
});

const ReactionCountRef = builder.objectRef<ReactionCount>('ReactionCount').implement({
  fields: (t) => ({
    reaction: t.field({ type: ReactionKeyEnum, resolve: (v) => v.reaction }),
    count: t.exposeInt('count'),
  }),
});
const CompetitorReactionCountsRef = builder
  .objectRef<CompetitorReactionCounts>('CompetitorReactionCounts')
  .implement({
    fields: (t) => ({
      competitorId: t.exposeInt('competitorId'),
      counts: t.field({ type: [ReactionCountRef], resolve: (v) => v.counts }),
    }),
  });
const MyReactionRef = builder.objectRef<MyReaction>('MyCompetitorReaction').implement({
  fields: (t) => ({
    competitorId: t.exposeInt('competitorId'),
    reaction: t.field({ type: ReactionKeyEnum, resolve: (v) => v.reaction }),
  }),
});
const ReactionSettingsRef = builder.objectRef<ReactionSettings>('EventReactionSettings').implement({
  fields: (t) => ({
    enabled: t.exposeBoolean('enabled'),
    negativePolicy: t.field({ type: NegativePolicyEnum, resolve: (v) => v.negativePolicy }),
    requireSignIn: t.exposeBoolean('requireSignIn'),
  }),
});
const SnapshotRef = builder.objectRef<ReactionsSnapshot>('EventReactions').implement({
  fields: (t) => ({
    settings: t.field({ type: ReactionSettingsRef, resolve: (v) => v.settings }),
    windowOpen: t.exposeBoolean('windowOpen'),
    positiveOnlyClassIds: t.exposeIntList('positiveOnlyClassIds'),
    competitors: t.field({ type: [CompetitorReactionCountsRef], resolve: (v) => v.competitors }),
    mine: t.field({ type: [MyReactionRef], resolve: (v) => v.mine }),
  }),
});
const BurstRef = builder.objectRef<ReactionBurst>('ReactionBurst').implement({
  fields: (t) => ({
    competitorId: t.exposeInt('competitorId'),
    reaction: t.field({ type: ReactionKeyEnum, resolve: (v) => v.reaction }),
    n: t.exposeInt('n'),
  }),
});
const UpdateRef = builder.objectRef<ReactionsUpdate>('ReactionsUpdate').implement({
  fields: (t) => ({
    full: t.exposeBoolean('full'),
    competitors: t.field({ type: [CompetitorReactionCountsRef], resolve: (v) => v.competitors }),
    bursts: t.field({ type: [BurstRef], resolve: (v) => v.bursts }),
  }),
});
const SetResultRef = builder.objectRef<SetReactionResult>('SetCompetitorReactionResult').implement({
  fields: (t) => ({
    reaction: t.field({
      type: ReactionKeyEnum,
      nullable: true,
      resolve: (v): ReactionKey | null => v.reaction,
    }),
    counts: t.field({ type: [ReactionCountRef], resolve: (v) => v.counts }),
  }),
});
const SettingsInputRef = builder.inputType('EventReactionSettingsInput', {
  fields: (t) => ({
    enabled: t.boolean({ required: true }),
    negativePolicy: t.field({ type: NegativePolicyEnum, required: true }),
    requireSignIn: t.boolean({ required: true }),
  }),
});

builder.queryFields((t) => ({
  eventReactions: t.field({
    type: SnapshotRef,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getEventReactions(ctx.prisma, ctx, { eventId: args.eventId }),
  }),
  eventReactionSettings: t.field({
    type: ReactionSettingsRef,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getReactionSettings(ctx.prisma, ctx.auth, args.eventId),
  }),
}));

builder.mutationFields((t) => ({
  setCompetitorReaction: t.field({
    type: SetResultRef,
    args: {
      eventId: t.arg.string({ required: true }),
      competitorId: t.arg.int({ required: true }),
      reaction: t.arg({ type: ReactionKeyEnum }),
    },
    resolve: (_, args, ctx) =>
      setCompetitorReaction(ctx.prisma, ctx, {
        eventId: args.eventId,
        competitorId: args.competitorId,
        reaction: args.reaction ?? null,
      }),
  }),
  updateEventReactionSettings: t.field({
    type: ReactionSettingsRef,
    args: {
      eventId: t.arg.string({ required: true }),
      input: t.arg({ type: SettingsInputRef, required: true }),
    },
    resolve: (_, args, ctx) =>
      updateReactionSettings(ctx.prisma, ctx.auth, args.eventId, args.input),
  }),
}));

builder.subscriptionFields((t) => ({
  reactionsUpdated: t.field({
    type: UpdateRef,
    args: { eventId: t.arg.string({ required: true }) },
    subscribe: (_, args, ctx) =>
      subscribeWithInitial<
        { reactionsUpdated: ReactionsUpdate },
        { reactionsUpdated: ReactionsUpdate }
      >(
        REACTIONS_UPDATED(args.eventId),
        async () => ({ reactionsUpdated: await reactionsFullUpdate(ctx.prisma, args.eventId) }),
        (payload) => payload,
        ctx.pubsub,
      ),
    resolve: (payload) => payload.reactionsUpdated,
  }),
}));
