import {
  ENTRIES_CLOSING_SOON_MS,
  getEntriesPhase,
  msUntilEntriesPhaseChange,
} from '@/lib/entriesDeadline';
import { describe, expect, it } from 'vitest';

const NOW = Date.parse('2026-12-05T10:00:00.000Z');
const at = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();
const HOUR = 60 * 60 * 1000;

describe('getEntriesPhase', () => {
  it('keeps closed entries closed whatever the deadline says', () => {
    expect(getEntriesPhase('CLOSED', at(HOUR), NOW)).toBe('CLOSED');
  });

  it.each([null, undefined, '', 'not a date'])(
    'keeps open entries open without a usable deadline (%s)',
    closeAt => {
      expect(getEntriesPhase('OPEN', closeAt, NOW)).toBe('OPEN');
    }
  );

  it('is open while the deadline is more than three hours away', () => {
    expect(getEntriesPhase('OPEN', at(3 * HOUR + 1), NOW)).toBe('OPEN');
    expect(getEntriesPhase('OPEN', at(2 * 24 * HOUR), NOW)).toBe('OPEN');
  });

  it('is closing soon inside the last three hours, boundary included', () => {
    expect(ENTRIES_CLOSING_SOON_MS).toBe(3 * HOUR);
    expect(getEntriesPhase('OPEN', at(3 * HOUR), NOW)).toBe('CLOSING_SOON');
    expect(getEntriesPhase('OPEN', at(1), NOW)).toBe('CLOSING_SOON');
  });

  it('falls back to the server status once the deadline has passed', () => {
    expect(getEntriesPhase('OPEN', at(0), NOW)).toBe('OPEN');
    expect(getEntriesPhase('OPEN', at(-HOUR), NOW)).toBe('OPEN');
  });
});

describe('msUntilEntriesPhaseChange', () => {
  it('waits until the three-hour window starts', () => {
    expect(msUntilEntriesPhaseChange('OPEN', at(5 * HOUR), NOW)).toBe(2 * HOUR);
  });

  it('waits until the deadline inside the window', () => {
    expect(msUntilEntriesPhaseChange('OPEN', at(HOUR), NOW)).toBe(HOUR);
  });

  it.each([
    ['closed entries', 'CLOSED' as const, at(HOUR)],
    ['no deadline', 'OPEN' as const, null],
    ['invalid deadline', 'OPEN' as const, 'nope'],
    ['passed deadline', 'OPEN' as const, at(-HOUR)],
  ])('has nothing to wait for with %s', (_label, status, closeAt) => {
    expect(msUntilEntriesPhaseChange(status, closeAt, NOW)).toBeNull();
  });
});
