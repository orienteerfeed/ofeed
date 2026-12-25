import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';

import { withPunchStoreLabel } from '@/pages/Event/Report/punch-store-label';
import type { ChangelogEntry } from '@/types/reportTable';

const t = ((key: string, options?: Record<string, unknown>) =>
  `${key.split('.').at(-1)}${options ? ` ${Object.values(options).join(',')}` : ''}`) as unknown as TFunction;

const entry = (type: string, newValue: string | null) =>
  ({ id: 1, type, newValue }) as unknown as ChangelogEntry;

const payload = (controlCode: number) =>
  JSON.stringify({
    punchId: 1,
    card: 2055123,
    controlCode,
    punchTime: '2026-06-14T08:00:00.000Z',
    source: 'SRR',
  });

describe('withPunchStoreLabel', () => {
  it('labels a radio punch in the event time zone', () => {
    const labelled = withPunchStoreLabel(
      entry('punch_store', payload(31)),
      t,
      'cs-CZ',
      'Europe/Prague'
    );

    expect(labelled.newValueLabel).toBe(
      'Control 31 · 10:00:00 · Card 2055123 · Radio'
    );
  });

  it('names the finish instead of its internal code', () => {
    const labelled = withPunchStoreLabel(
      entry('punch_store', payload(-1)),
      t,
      'cs-CZ',
      'Europe/Prague'
    );

    expect(labelled.newValueLabel?.startsWith('Finish · ')).toBe(true);
  });

  it('leaves unreadable values and other types unchanged', () => {
    for (const item of [
      entry('punch_store', 'not json'),
      entry('punch_store', '{}'),
      entry('status_change', 'OK'),
    ]) {
      expect(withPunchStoreLabel(item, t, 'cs-CZ', 'UTC')).toBe(item);
    }
  });
});
