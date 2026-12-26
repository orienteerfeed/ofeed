import {
  POSITIVE_REACTION_KEYS,
  REACTION_KEYS,
  isPositiveReaction,
  type ReactionKey,
  type ReactionNegativePolicy,
} from '@repo/shared';
import bomb from '@/assets/reactions/bomb.svg?url';
import dislike from '@/assets/reactions/dislike.svg?url';
import fire from '@/assets/reactions/fire.svg?url';
import heart from '@/assets/reactions/heart.svg?url';
import like from '@/assets/reactions/like.svg?url';
import poop from '@/assets/reactions/poop.svg?url';
import rocket from '@/assets/reactions/rocket.svg?url';
import seeNoEvil from '@/assets/reactions/seeNoEvil.svg?url';

/** Reaction keys, not emoji characters, travel over the API; images render the same everywhere. */
export const REACTION_IMAGES: Record<ReactionKey, string> = {
  like,
  heart,
  fire,
  rocket,
  bomb,
  poop,
  seeNoEvil,
  dislike,
};

export { REACTION_KEYS, POSITIVE_REACTION_KEYS, isPositiveReaction };
export type { ReactionKey, ReactionNegativePolicy };

export interface ReactionCount {
  reaction: ReactionKey;
  count: number;
}

export const MAX_SUMMARY_EMOJI = 3;

export interface ReactionSummaryData {
  total: number;
  top: ReactionKey[];
  /** Every received reaction with its count, most frequent first (canonical order on ties). */
  breakdown: ReactionCount[];
}

/** Up to three most frequent reactions, the full breakdown (ties keep the canonical order) and the total. */
export function summarizeReactions(
  counts: readonly ReactionCount[]
): ReactionSummaryData {
  const positive = counts.filter(entry => entry.count > 0);
  const total = positive.reduce((sum, entry) => sum + entry.count, 0);
  const breakdown = [...positive].sort(
    (a, b) =>
      b.count - a.count ||
      REACTION_KEYS.indexOf(a.reaction) - REACTION_KEYS.indexOf(b.reaction)
  );
  const top = breakdown
    .slice(0, MAX_SUMMARY_EMOJI)
    .map(entry => entry.reaction);
  return { total, top, breakdown };
}

/** Reactions the picker offers for a class under the event policy. */
export function pickerReactions(
  policy: ReactionNegativePolicy,
  positiveOnlyClass: boolean
): readonly ReactionKey[] {
  if (policy === 'ALLOW' && !positiveOnlyClass) return REACTION_KEYS;
  return positiveOnlyClass || policy === 'POSITIVE_ONLY'
    ? POSITIVE_REACTION_KEYS
    : REACTION_KEYS;
}

/** Optimistic count change for one competitor when a viewer switches or clears a reaction. */
export function applyOptimistic(
  counts: readonly ReactionCount[],
  previous: ReactionKey | null,
  next: ReactionKey | null
): ReactionCount[] {
  const map = new Map(counts.map(entry => [entry.reaction, entry.count]));
  if (previous) map.set(previous, Math.max(0, (map.get(previous) ?? 0) - 1));
  if (next) map.set(next, (map.get(next) ?? 0) + 1);
  return [...map]
    .map(([reaction, count]) => ({ reaction, count }))
    .filter(e => e.count > 0);
}

export interface Burst {
  competitorId: number;
  reaction: ReactionKey;
  n: number;
}
