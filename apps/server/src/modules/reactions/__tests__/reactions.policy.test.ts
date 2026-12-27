import { describe, expect, it } from 'vitest';
import {
  allowedReactions,
  isPositiveOnly,
  isReactionWindowOpen,
  isYouthClass,
  reactionWindowClosesAt,
} from '../reactions.policy.js';

describe('isYouthClass', () => {
  it('prefers maxAge when known', () => {
    expect(isYouthClass({ name: 'Open', maxAge: 16 })).toBe(true);
    expect(isYouthClass({ name: 'D10', maxAge: 21 })).toBe(false);
  });

  it.each(['D10', 'H14E', 'W16', 'M18', 'B12', 'G9', 'D 12'])('detects %s by name', (name) => {
    expect(isYouthClass({ name, maxAge: null })).toBe(true);
  });

  it.each(['D20', 'H21E', 'M35', 'Open', 'D105'])('does not flag %s', (name) => {
    expect(isYouthClass({ name, maxAge: null })).toBe(false);
  });
});

describe('policy', () => {
  const youth = { name: 'D12', maxAge: 12 };
  const adult = { name: 'H21', maxAge: null };

  it('applies the negative policy per class', () => {
    expect(isPositiveOnly('ALLOW', youth)).toBe(false);
    expect(isPositiveOnly('YOUTH_POSITIVE_ONLY', youth)).toBe(true);
    expect(isPositiveOnly('YOUTH_POSITIVE_ONLY', adult)).toBe(false);
    expect(isPositiveOnly('POSITIVE_ONLY', adult)).toBe(true);
  });

  it('hides negative reactions when positive only', () => {
    expect(allowedReactions('POSITIVE_ONLY', adult)).toEqual([
      'like',
      'heart',
      'fire',
      'rocket',
      'hat',
    ]);
    expect(allowedReactions('ALLOW', adult)).toHaveLength(8);
  });
});

describe('reactionWindowClosesAt', () => {
  it('closes at local midnight 8 days after the event start day (CET)', () => {
    const closes = reactionWindowClosesAt({
      date: new Date('2026-03-10T09:00:00Z'),
      timezone: 'Europe/Prague',
    });
    expect(closes.toISOString()).toBe('2026-03-17T23:00:00.000Z');
  });

  it('is DST-safe across the spring change', () => {
    const closes = reactionWindowClosesAt({
      date: new Date('2026-03-25T09:00:00Z'),
      timezone: 'Europe/Prague',
    });
    // Local midnight 2026-04-02 is CEST (UTC+2).
    expect(closes.toISOString()).toBe('2026-04-01T22:00:00.000Z');
  });

  it('uses the event timezone day, not the UTC day', () => {
    const closes = reactionWindowClosesAt({
      date: new Date('2026-06-10T22:30:00Z'),
      timezone: 'Europe/Prague',
    });
    // 00:30 local on 11 June, so closes local midnight of 19 June.
    expect(closes.toISOString()).toBe('2026-06-18T22:00:00.000Z');
  });

  it('falls back to UTC for an invalid timezone', () => {
    const closes = reactionWindowClosesAt({
      date: new Date('2026-01-01T10:00:00Z'),
      timezone: 'Not/AZone',
    });
    expect(closes.toISOString()).toBe('2026-01-09T00:00:00.000Z');
  });

  it('reports open and closed', () => {
    const event = { date: new Date('2026-03-10T09:00:00Z'), timezone: 'Europe/Prague' };
    expect(isReactionWindowOpen(event, new Date('2026-03-17T22:59:00Z'))).toBe(true);
    expect(isReactionWindowOpen(event, new Date('2026-03-17T23:00:00Z'))).toBe(false);
  });
});
