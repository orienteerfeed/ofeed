import { createHash, randomBytes } from 'node:crypto';
import type { LookupAddress } from 'node:dns';
import { describe, expect, it } from 'vitest';
import {
  CimdFetchError,
  assertCimdUrl,
  fetchClientMetadataDocument,
  isPublicAddress,
} from '../cimd.fetcher.js';
import {
  clientMetadataSchema,
  isAcceptableRedirectUri,
  matchRedirectUri,
} from '../connector-client.service.js';
import {
  hashSecret,
  isValidCodeChallenge,
  newOpaqueSecret,
  verifyPkceS256,
} from '../connector.crypto.js';

const lookupReturning =
  (...addresses: string[]) =>
  (
    _host: string,
    _options: unknown,
    callback: (error: Error | null, result: LookupAddress[]) => void,
  ) =>
    callback(
      null,
      addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    );

describe('PKCE and secrets', () => {
  it('accepts only S256 verifiers that match', () => {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    expect(isValidCodeChallenge(challenge)).toBe(true);
    expect(verifyPkceS256(verifier, challenge)).toBe(true);
    expect(verifyPkceS256(`${verifier}x`, challenge)).toBe(false);
    // "plain" style: verifier equal to challenge must not pass.
    expect(verifyPkceS256(challenge, challenge)).toBe(false);
    expect(verifyPkceS256('short', challenge)).toBe(false);
    expect(isValidCodeChallenge('too-short')).toBe(false);
  });

  it('creates high-entropy opaque secrets and stores only hashes', () => {
    const a = newOpaqueSecret();
    const b = newOpaqueSecret();
    expect(a).not.toBe(b);
    expect(Buffer.from(a, 'base64url').length).toBeGreaterThanOrEqual(32);
    expect(hashSecret(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashSecret(a)).not.toContain(a);
  });
});

describe('redirect URI policy', () => {
  it('allows https, loopback http and private-use schemes only', () => {
    expect(isAcceptableRedirectUri('https://assistant.example/callback')).toBe(true);
    expect(isAcceptableRedirectUri('http://127.0.0.1:8080/cb')).toBe(true);
    expect(isAcceptableRedirectUri('http://[::1]:8080/cb')).toBe(true);
    expect(isAcceptableRedirectUri('com.example.app:/oauth')).toBe(true);
    expect(isAcceptableRedirectUri('http://assistant.example/cb')).toBe(false);
    expect(isAcceptableRedirectUri('javascript:alert(1)')).toBe(false);
    expect(isAcceptableRedirectUri('data:text/html,hi')).toBe(false);
    expect(isAcceptableRedirectUri('https://assistant.example/cb#frag')).toBe(false);
  });

  it('matches exactly, ignoring only the loopback port (RFC 8252)', () => {
    const registered = ['https://assistant.example/cb', 'http://127.0.0.1/cb'];
    expect(matchRedirectUri(registered, 'https://assistant.example/cb')).toBe(true);
    expect(matchRedirectUri(registered, 'https://assistant.example/cb/')).toBe(false);
    expect(matchRedirectUri(registered, 'https://assistant.example/cb?x=1')).toBe(false);
    expect(matchRedirectUri(registered, 'https://assistant.example.evil/cb')).toBe(false);
    expect(matchRedirectUri(registered, 'http://127.0.0.1:51234/cb')).toBe(true);
    expect(matchRedirectUri(registered, 'http://127.0.0.1:51234/other')).toBe(false);
  });

  it('accepts public clients only in registration metadata', () => {
    expect(
      clientMetadataSchema.safeParse({
        redirect_uris: ['https://assistant.example/cb'],
        token_endpoint_auth_method: 'client_secret_basic',
      }).success,
    ).toBe(false);
    expect(
      clientMetadataSchema.safeParse({ redirect_uris: ['https://assistant.example/cb'] }).success,
    ).toBe(true);
  });
});

describe('CIMD fetcher SSRF guards', () => {
  it('refuses non-https, custom ports, credentials, IP literals and root paths', () => {
    for (const url of [
      'http://client.example/meta.json',
      'https://client.example:8443/meta.json',
      'https://user:pass@client.example/meta.json',
      'https://127.0.0.1/meta.json',
      'https://[::1]/meta.json',
      'https://client.example/',
      'https://client.example/meta.json#x',
      'file:///etc/passwd',
    ]) {
      expect(() => assertCimdUrl(url), url).toThrow(CimdFetchError);
    }
    expect(assertCimdUrl('https://client.example/oauth/meta.json').hostname).toBe('client.example');
  });

  it('classifies private, loopback, link-local, metadata and mapped addresses as non-public', () => {
    for (const address of [
      '10.0.0.1',
      '172.16.5.4',
      '192.168.1.1',
      '127.0.0.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fc00::1',
      'fe80::1',
      '::ffff:10.0.0.1',
      '::ffff:a00:1',
      '::ffff:169.254.169.254',
    ]) {
      expect(isPublicAddress(address), address).toBe(false);
    }
    expect(isPublicAddress('93.184.216.34')).toBe(true);
    expect(isPublicAddress('2606:4700::1111')).toBe(true);
    expect(isPublicAddress('::ffff:93.184.216.34')).toBe(true);
  });

  it('refuses hosts that resolve to any private address (DNS rebinding guard)', async () => {
    await expect(
      fetchClientMetadataDocument('https://client.example/meta.json', {
        lookup: lookupReturning('93.184.216.34', '10.0.0.5') as never,
      }),
    ).rejects.toMatchObject({ code: 'address_not_allowed' });
    await expect(
      fetchClientMetadataDocument('https://client.example/meta.json', {
        lookup: lookupReturning('169.254.169.254') as never,
      }),
    ).rejects.toMatchObject({ code: 'address_not_allowed' });
  });
});
