import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { formatCompetitorStatus } from '@/lib/competitor-status';

const t = ((key: string) =>
  key === 'Favorites.Status'
    ? { OK: 'Finished', DNS: 'Did not start' }
    : key) as unknown as TFunction;

describe('formatCompetitorStatus', () => {
  it('translates known statuses', () => {
    expect(formatCompetitorStatus('OK', t)).toBe('Finished');
  });

  it('returns unknown statuses verbatim', () => {
    expect(formatCompetitorStatus('Custom', t)).toBe('Custom');
  });

  it('renders a dash for missing statuses', () => {
    expect(formatCompetitorStatus(null, t)).toBe('—');
    expect(formatCompetitorStatus(undefined, t)).toBe('—');
  });

  it('does not resolve inherited object keys', () => {
    expect(formatCompetitorStatus('toString', t)).toBe('toString');
  });
});
