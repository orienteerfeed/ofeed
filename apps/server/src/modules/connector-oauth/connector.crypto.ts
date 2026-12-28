import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256-bit random secret, base64url. Used for codes and refresh tokens. */
export const newOpaqueSecret = () => randomBytes(32).toString('base64url');

/** Codes and refresh tokens are stored only as SHA-256 digests. */
export const hashSecret = (secret: string) => createHash('sha256').update(secret).digest('hex');

const PKCE_VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const PKCE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export const isValidCodeChallenge = (value: string) => PKCE_CHALLENGE.test(value);

/** RFC 7636 S256 verification with a constant-time comparison. */
export function verifyPkceS256(verifier: string, challenge: string): boolean {
  if (!PKCE_VERIFIER.test(verifier) || !PKCE_CHALLENGE.test(challenge)) return false;
  const computed = Buffer.from(createHash('sha256').update(verifier).digest('base64url'));
  const expected = Buffer.from(challenge);
  return computed.length === expected.length && timingSafeEqual(computed, expected);
}
