import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config', () => ({
  config: { BASE_API_URL: 'https://api.test//' },
}));

import { resolveFeaturedImageUrl } from '@/lib/images';

describe('resolveFeaturedImageUrl', () => {
  it('returns null without an image', () => {
    expect(resolveFeaturedImageUrl()).toBeNull();
    expect(resolveFeaturedImageUrl(null)).toBeNull();
    expect(resolveFeaturedImageUrl('')).toBeNull();
  });

  it('prefixes API-relative paths with the API base URL', () => {
    expect(resolveFeaturedImageUrl('/uploads/a.jpg')).toBe(
      'https://api.test/uploads/a.jpg'
    );
  });

  it('keeps absolute URLs unchanged', () => {
    expect(resolveFeaturedImageUrl('https://cdn.test/a.jpg')).toBe(
      'https://cdn.test/a.jpg'
    );
  });
});
