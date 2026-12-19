import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context } from 'hono';
import env from '../../config/env.js';
import { resolveClientIp } from '../../lib/client-ip.js';

/** Client address under the configured proxy trust (TRUSTED_PROXY_HOPS, TRUST_CLOUDFLARE_IP). */
export function connectorClientIp(c: Context): string | null {
  let socketAddress: string | undefined;
  try {
    socketAddress = getConnInfo(c).remote.address;
  } catch {
    socketAddress = undefined;
  }
  return resolveClientIp(c.req.raw.headers, socketAddress, {
    trustedProxyHops: env.TRUSTED_PROXY_HOPS,
    trustCloudflare: env.TRUST_CLOUDFLARE_IP,
  });
}
