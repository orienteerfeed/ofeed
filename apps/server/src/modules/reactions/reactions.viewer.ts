import { createHash } from 'node:crypto';
import { REACTION_VIEWER_HEADER, reactionViewerKeySchema } from '@repo/shared';
import type { GraphQLContext } from '../../graphql/context.types.js';
import { extractClientIp } from '../../utils/sanitize.js';

export type ReactionViewer = {
  /** Stable pseudonymous id stored with the reaction: `u:<userId>` or `d:<sha256(deviceKey)>`. */
  id: string;
  signedIn: boolean;
};

/** Resolves the viewer without ever exposing or logging the raw device key. */
export function resolveReactionViewer(
  ctx: Pick<GraphQLContext, 'auth' | 'request'>,
): ReactionViewer | null {
  const { auth } = ctx;
  if (auth.isAuthenticated && auth.type === 'jwt' && auth.userId !== undefined) {
    return { id: `u:${String(auth.userId)}`, signedIn: true };
  }
  const header = ctx.request?.headers.get(REACTION_VIEWER_HEADER);
  const parsed = reactionViewerKeySchema.safeParse(header);
  if (!parsed.success) return null;
  const digest = createHash('sha256').update(parsed.data.toLowerCase()).digest('hex');
  return { id: `d:${digest}`, signedIn: false };
}

/** Transient limiter key only; never stored with reactions. */
export function reactionClientIp(ctx: Pick<GraphQLContext, 'request'>): string {
  const headers = ctx.request?.headers;
  return extractClientIp(
    headers?.get('x-forwarded-for') ?? undefined,
    headers?.get('x-real-ip') ?? undefined,
  );
}
