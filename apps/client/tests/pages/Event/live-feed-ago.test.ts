import { describe, expect, it } from 'vitest';
import { formatLiveFeedAgo } from '@/pages/Event/live-feed.utils';

describe('formatLiveFeedAgo', () => {
  const now = Date.UTC(2026, 11, 4, 10, 0, 0);

  it('formats seconds, minutes and hours in the active language', () => {
    expect(formatLiveFeedAgo('en', now - 4_000, now)).toMatch(/4\s?s/);
    expect(formatLiveFeedAgo('en', now - 125_000, now)).toMatch(/2\s?m/);
    expect(formatLiveFeedAgo('en', now - 7_300_000, now)).toMatch(/2\s?h/);
    expect(formatLiveFeedAgo('cs', now - 4_000, now)).toMatch(/4/);
  });

  it('never reports a time in the future', () => {
    expect(formatLiveFeedAgo('en', now + 5_000, now)).toMatch(/0\s?s/);
  });
});
