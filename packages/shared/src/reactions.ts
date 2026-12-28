import { z } from 'zod';

export const REACTION_KEYS = [
  'like',
  'heart',
  'fire',
  'rocket',
  'hat',
  'bomb',
  'seeNoEvil',
  'dislike',
] as const;
export const POSITIVE_REACTION_KEYS = ['like', 'heart', 'fire', 'rocket', 'hat'] as const;

export const reactionKeySchema = z.enum(REACTION_KEYS);
export type ReactionKey = z.infer<typeof reactionKeySchema>;

export const reactionNegativePolicySchema = z.enum([
  'ALLOW',
  'YOUTH_POSITIVE_ONLY',
  'POSITIVE_ONLY',
]);
export type ReactionNegativePolicy = z.infer<typeof reactionNegativePolicySchema>;

export const isPositiveReaction = (key: ReactionKey): boolean =>
  (POSITIVE_REACTION_KEYS as readonly string[]).includes(key);

export const reactionSettingsSchema = z.object({
  enabled: z.boolean(),
  negativePolicy: reactionNegativePolicySchema,
  requireSignIn: z.boolean(),
});
export type ReactionSettings = z.infer<typeof reactionSettingsSchema>;

export const reactionEventInputSchema = z.object({ eventId: z.string().min(1).max(191) });

/** `reaction: null` clears the viewer's reaction. */
export const setCompetitorReactionInputSchema = reactionEventInputSchema.extend({
  competitorId: z.number().int().positive().max(2147483647),
  reaction: reactionKeySchema.nullable(),
});
export type SetCompetitorReactionInput = z.infer<typeof setCompetitorReactionInputSchema>;

/** Header carrying the pseudonymous, device-generated viewer key (random UUID). */
export const REACTION_VIEWER_HEADER = 'x-ofeed-viewer-key';
export const reactionViewerKeySchema = z.string().uuid();

/** Mirrors the server rule: a class is "youth" up to this maximum age. */
export const YOUTH_MAX_AGE = 18;
