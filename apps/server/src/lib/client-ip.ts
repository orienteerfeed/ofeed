import { isIP } from 'node:net';

export interface ClientIpOptions {
  /** Number of reverse proxies in front of the API whose X-Forwarded-For entries are trusted. */
  trustedProxyHops: number;
  /** Trust CF-Connecting-IP (only safe when the origin accepts Cloudflare traffic exclusively). */
  trustCloudflare: boolean;
}

/**
 * Resolves the client address without trusting arbitrary forwarding headers.
 *
 * Each trusted proxy appends the address it received the request from, so the
 * client is the entry `trustedProxyHops` positions from the right. Entries to
 * the left of it were written by the client and are ignored. With zero hops
 * the socket address is used. Returns null when nothing trustworthy is known.
 */
export function resolveClientIp(
  headers: Headers,
  socketAddress: string | null | undefined,
  options: ClientIpOptions,
): string | null {
  if (options.trustCloudflare) {
    const cf = normalize(headers.get('cf-connecting-ip'));
    if (cf) return cf;
  }
  if (options.trustedProxyHops > 0) {
    const chain = (headers.get('x-forwarded-for') ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    const index = chain.length - options.trustedProxyHops;
    if (index >= 0) {
      const candidate = normalize(chain[index]);
      if (candidate) return candidate;
    }
    return null;
  }
  return normalize(socketAddress);
}

function normalize(value: string | null | undefined): string | null {
  if (!value) return null;
  let candidate = value.trim();
  if (candidate.startsWith('::ffff:') && isIP(candidate.slice(7)) === 4) {
    candidate = candidate.slice(7);
  }
  return isIP(candidate) === 0 ? null : candidate;
}
