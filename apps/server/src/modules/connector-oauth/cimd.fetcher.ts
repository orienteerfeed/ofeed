import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

/**
 * Fetches a Client ID Metadata Document without becoming an SSRF primitive:
 * https only, default port, no credentials in the URL, every resolved address
 * must be public, the connection is pinned to the checked address (no DNS
 * rebinding), no redirects, small body, short timeout.
 */
export const CIMD_MAX_BYTES = 5 * 1024;
export const CIMD_TIMEOUT_MS = 3000;

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

/**
 * IPv4-mapped IPv6 (::ffff:a.b.c.d or ::ffff:XXXX:XXXX) is checked as IPv4.
 * It is not added to the IPv6 block list: Node's BlockList matches every IPv4
 * address against a ::ffff:0:0/96 subnet, which would block all IPv4 hosts.
 */
function mappedIpv4(address: string): string | null {
  const match = /^(?:0{0,4}:){0,4}:?(?:0{0,4}:)?ffff:(.+)$/i.exec(address);
  if (!match) return null;
  const tail = match[1]!;
  if (isIP(tail) === 4) return tail;
  const groups = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(tail);
  if (!groups) return null;
  const high = Number.parseInt(groups[1]!, 16);
  const low = Number.parseInt(groups[2]!, 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) {
    const mapped = mappedIpv4(address);
    if (mapped) return !blocked.check(mapped, 'ipv4');
    return !blocked.check(address, 'ipv6');
  }
  return false;
}

export class CimdFetchError extends Error {
  constructor(readonly code: string) {
    super(`Client metadata document unavailable (${code})`);
    this.name = 'CimdFetchError';
  }
}

export function assertCimdUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new CimdFetchError('invalid_url');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    (url.port !== '' && url.port !== '443') ||
    url.pathname === '/' ||
    raw.length > 512 ||
    isIP(url.hostname.replace(/^\[|\]$/g, '')) !== 0
  ) {
    throw new CimdFetchError('invalid_url');
  }
  return url;
}

type LookupFn = typeof dnsLookup;

export interface CimdFetchOptions {
  lookup?: LookupFn;
  timeoutMs?: number;
}

export async function fetchClientMetadataDocument(
  rawUrl: string,
  options: CimdFetchOptions = {},
): Promise<unknown> {
  const url = assertCimdUrl(rawUrl);
  const lookupImpl = options.lookup ?? dnsLookup;
  const timeoutMs = options.timeoutMs ?? CIMD_TIMEOUT_MS;
  // One deadline for the whole fetch (DNS, connect, headers, body). The socket
  // `timeout` alone is an idle timeout that a slow-drip server keeps resetting.
  const deadline = Date.now() + timeoutMs;

  // Resolve once, require every address to be public, then pin the socket to it.
  let dnsTimer: NodeJS.Timeout | undefined;
  const addresses = await Promise.race([
    new Promise<LookupAddress[]>((resolve, reject) => {
      lookupImpl(url.hostname, { all: true }, (error, result) => {
        if (error) reject(new CimdFetchError('dns_failed'));
        else resolve(result as LookupAddress[]);
      });
    }),
    new Promise<never>((_, reject) => {
      dnsTimer = setTimeout(() => reject(new CimdFetchError('timeout')), timeoutMs);
    }),
  ]).finally(() => clearTimeout(dnsTimer));
  if (addresses.length === 0 || !addresses.every((entry) => isPublicAddress(entry.address))) {
    throw new CimdFetchError('address_not_allowed');
  }
  const pinned = addresses[0]!;

  return new Promise<unknown>((resolveOuter, rejectOuter) => {
    let settled = false;
    let totalTimer: NodeJS.Timeout | undefined;
    const finish = () => {
      settled = true;
      clearTimeout(totalTimer);
    };
    const resolve = (value: unknown) => {
      if (settled) return;
      finish();
      resolveOuter(value);
    };
    const reject = (error: CimdFetchError) => {
      if (settled) return;
      finish();
      rejectOuter(error);
    };
    const req = request(
      {
        protocol: 'https:',
        hostname: url.hostname,
        servername: url.hostname,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        headers: { accept: 'application/json', 'user-agent': 'OFeed-Connector/1.0' },
        lookup: (_host, _opts, callback) => {
          // Node may request all addresses; answer with the single checked one.
          const cb = callback as unknown as (
            err: NodeJS.ErrnoException | null,
            address: string | LookupAddress[],
            family?: number,
          ) => void;
          if ((_opts as { all?: boolean }).all) cb(null, [pinned]);
          else cb(null, pinned.address, pinned.family);
        },
        timeout: timeoutMs,
      },
      (res) => {
        if ((res.statusCode ?? 0) !== 200) {
          res.resume();
          reject(
            new CimdFetchError(
              (res.statusCode ?? 0) >= 300 && (res.statusCode ?? 0) < 400
                ? 'redirect_refused'
                : 'http_status',
            ),
          );
          return;
        }
        const type = String(res.headers['content-type'] ?? '');
        if (!/^application\/(?:[a-z0-9.+-]+\+)?json\b/i.test(type)) {
          res.resume();
          reject(new CimdFetchError('content_type'));
          return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (chunk: Buffer) => {
          size += chunk.length;
          if (size > CIMD_MAX_BYTES) {
            req.destroy();
            reject(new CimdFetchError('too_large'));
            return;
          }
          chunks.push(chunk);
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
          } catch {
            reject(new CimdFetchError('invalid_json'));
          }
        });
        res.on('error', () => reject(new CimdFetchError('read_failed')));
      },
    );
    totalTimer = setTimeout(
      () => {
        reject(new CimdFetchError('timeout'));
        req.destroy();
      },
      Math.max(0, deadline - Date.now()),
    );
    req.on('timeout', () => {
      reject(new CimdFetchError('timeout'));
      req.destroy();
    });
    req.on('error', () => reject(new CimdFetchError('connect_failed')));
    req.end();
  });
}
