import { describe, expect, it, vi } from 'vitest';

const KEY = 'ab'.repeat(32);
const OTHER_KEY = 'cd'.repeat(32);

async function load(key: string) {
  vi.resetModules();
  vi.doMock('../../config/env.js', () => ({ default: { ENCRYPTION_SECRET_KEY: key } }));
  return import('../crypto/encryption.js');
}

describe('stored third-party secrets', () => {
  it('round-trips a value and never repeats the ciphertext', async () => {
    const { encryptStoredSecret, decryptStoredSecret } = await load(KEY);
    const first = encryptStoredSecret('test-api-key', 'event:a');
    const second = encryptStoredSecret('test-api-key', 'event:a');
    expect(first).not.toBe(second);
    expect(first).not.toContain('test-api-key');
    expect(first).toMatch(/^v1\.[0-9a-f]{8}\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(decryptStoredSecret(first, 'event:a')).toBe('test-api-key');
  });

  it('refuses a value copied to another record', async () => {
    const { encryptStoredSecret, decryptStoredSecret, StoredSecretUnreadableError } =
      await load(KEY);
    const stored = encryptStoredSecret('test-api-key', 'event:a');
    expect(() => decryptStoredSecret(stored, 'event:b')).toThrow(StoredSecretUnreadableError);
  });

  it('refuses changed and malformed values', async () => {
    const { encryptStoredSecret, decryptStoredSecret, StoredSecretUnreadableError } =
      await load(KEY);
    const parts = encryptStoredSecret('test-api-key', 'event:a').split('.');
    const content = Buffer.from(parts[4], 'base64url');
    content[0] ^= 1;
    parts[4] = content.toString('base64url');
    for (const value of [parts.join('.'), '', 'v2.a.b.c.d', 'plain-key']) {
      expect(() => decryptStoredSecret(value, 'event:a')).toThrow(StoredSecretUnreadableError);
    }
  });

  it('recognizes a value encrypted with another master key', async () => {
    const stored = (await load(OTHER_KEY)).encryptStoredSecret('test-api-key', 'event:a');
    const { decryptStoredSecret, StoredSecretUnreadableError } = await load(KEY);
    expect(() => decryptStoredSecret(stored, 'event:a')).toThrow(StoredSecretUnreadableError);
  });
});
