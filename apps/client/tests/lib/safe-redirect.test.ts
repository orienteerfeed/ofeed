import { describe, expect, it } from 'vitest';
import { safeRedirectPath } from '@/lib/safe-redirect';

const ORIGIN = 'https://ofeed.live';

describe('safeRedirectPath', () => {
  it('keeps same-origin paths with query and hash', () => {
    expect(safeRedirectPath('/connect/consent?request=abc', ORIGIN)).toBe(
      '/connect/consent?request=abc'
    );
    expect(safeRedirectPath('/profile/connections#top', ORIGIN)).toBe(
      '/profile/connections#top'
    );
  });

  it.each([
    'https://evil.example/',
    '//evil.example/path',
    '/\\evil.example',
    'javascript:alert(1)',
    'connect/consent',
    '/auth/signin?redirect=/x',
    '/\u0000x',
    '',
    null,
    undefined,
    42,
  ])('rejects %s', value => {
    expect(safeRedirectPath(value, ORIGIN)).toBeNull();
  });
});
