import { createHash } from 'node:crypto';
import { REACTION_VIEWER_HEADER, reactionViewerKeySchema } from '@repo/shared';
import type { GraphQLContext } from '../../graphql/context.types.js';

export type ReactionViewer = {
  /** Stable pseudonymous id stored with the reaction: `u:<userId>` or `d:<sha256(deviceKey)>`. */
  id: string;
  signedIn: boolean;
  /**
   * Hashed device key sent with the request, if any. For a signed-in viewer it identifies the
   * reactions made anonymously on this device, which are adopted on the next change.
   */
  deviceId: string | null;
};

function deviceId(ctx: Pick<GraphQLContext, 'request'>): string | null {
  const header = ctx.request?.headers.get(REACTION_VIEWER_HEADER);
  const parsed = reactionViewerKeySchema.safeParse(header);
  if (!parsed.success) return null;
  return `d:${createHash('sha256').update(parsed.data.toLowerCase()).digest('hex')}`;
}

/** Resolves the viewer without ever exposing or logging the raw device key. */
export function resolveReactionViewer(
  ctx: Pick<GraphQLContext, 'auth' | 'request'>,
): ReactionViewer | null {
  const { auth } = ctx;
  const device = deviceId(ctx);
  if (auth.isAuthenticated && auth.type === 'jwt' && auth.userId !== undefined) {
    return { id: `u:${String(auth.userId)}`, signedIn: true, deviceId: device };
  }
  return device ? { id: device, signedIn: false, deviceId: device } : null;
}

/**
 * Transient limiter key only; never stored with reactions. Uses the LAST `x-forwarded-for` entry:
 * that is the address appended by the nearest trusted proxy, whereas earlier entries are
 * client-supplied and forgeable. This assumes exactly one trusted proxy hop in front of the API
 * (ingress). Without a forwarded address there is no trustworthy key, so null is returned.
 */
export function reactionClientIp(ctx: Pick<GraphQLContext, 'request'>): string | null {
  const forwarded = ctx.request?.headers.get('x-forwarded-for');
  const last = forwarded?.split(',').at(-1)?.trim();
  return last ? last : null;
}
