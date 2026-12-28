import { describe, expect, it } from 'vitest';
import { resolveClientIp } from '../client-ip.js';

const headers = (values: Record<string, string>) => new Headers(values);

describe('resolveClientIp', () => {
  it('uses the socket address when no proxy is trusted, ignoring spoofed headers', () => {
    expect(
      resolveClientIp(headers({ 'x-forwarded-for': '1.2.3.4' }), '::ffff:203.0.113.9', {
        trustedProxyHops: 0,
        trustCloudflare: false,
      }),
    ).toBe('203.0.113.9');
  });

  it('takes the entry written by the outermost trusted proxy', () => {
    // client-supplied, real client (appended by Traefik), Traefik (appended by nginx)
    const h = headers({ 'x-forwarded-for': '6.6.6.6, 198.51.100.7, 10.0.0.2' });
    expect(resolveClientIp(h, '10.0.0.3', { trustedProxyHops: 2, trustCloudflare: false })).toBe(
      '198.51.100.7',
    );
    expect(resolveClientIp(h, '10.0.0.3', { trustedProxyHops: 1, trustCloudflare: false })).toBe(
      '10.0.0.2',
    );
  });

  it('returns null when the chain is shorter than the trusted hops or invalid', () => {
    expect(
      resolveClientIp(headers({ 'x-forwarded-for': '198.51.100.7' }), '10.0.0.3', {
        trustedProxyHops: 2,
        trustCloudflare: false,
      }),
    ).toBeNull();
    expect(
      resolveClientIp(headers({ 'x-forwarded-for': 'not-an-ip, 10.0.0.2' }), '10.0.0.3', {
        trustedProxyHops: 2,
        trustCloudflare: false,
      }),
    ).toBeNull();
  });

  it('trusts CF-Connecting-IP only when configured', () => {
    const h = headers({
      'cf-connecting-ip': '198.51.100.8',
      'x-forwarded-for': '1.1.1.1, 10.0.0.2',
    });
    expect(resolveClientIp(h, '10.0.0.3', { trustedProxyHops: 1, trustCloudflare: true })).toBe(
      '198.51.100.8',
    );
    expect(resolveClientIp(h, '10.0.0.3', { trustedProxyHops: 1, trustCloudflare: false })).toBe(
      '10.0.0.2',
    );
  });
});
