import { describe, expect, it } from 'vitest';

import {
  matchUnlinkedRecords,
  normalizePersonName,
  normalizeRegistration,
  type MatchCandidate,
  type MatchSubject,
} from './matcher.js';

const subject = (overrides: Partial<MatchSubject> & { externalId: string }): MatchSubject => ({
  registration: null,
  firstname: 'Jana',
  lastname: 'Nováková',
  scope: '10',
  ...overrides,
});

const local = (
  overrides: Partial<MatchCandidate<number>> & { localId: number }
): MatchCandidate<number> => ({
  registration: null,
  firstname: 'Jana',
  lastname: 'Nováková',
  scope: '10',
  ...overrides,
});

describe('normalization', () => {
  it('compares registrations case-insensitively and treats blanks as missing', () => {
    expect(normalizeRegistration(' abc1234 ')).toBe('ABC1234');
    expect(normalizeRegistration('  ')).toBeNull();
    expect(normalizeRegistration(null)).toBeNull();
  });

  it('ignores case and extra spaces in names but keeps diacritics', () => {
    expect(normalizePersonName(' Jana ', 'NOVÁKOVÁ')).toBe(normalizePersonName('jana', 'Nováková'));
    expect(normalizePersonName('Jana', 'Novakova')).not.toBe(
      normalizePersonName('Jana', 'Nováková')
    );
    expect(normalizePersonName('', 'Nováková')).toBeNull();
  });
});

describe('matchUnlinkedRecords', () => {
  it('links by registration number regardless of class and name spelling', () => {
    const result = matchUnlinkedRecords(
      [subject({ externalId: 'o1', registration: 'ABC1234', scope: '11' })],
      [local({ localId: 7, registration: 'abc1234', lastname: 'Novakova' })]
    );
    expect(result).toEqual({
      matches: [{ externalId: 'o1', localId: 7, matchedBy: 'REGISTRATION' }],
      ambiguous: [],
    });
  });

  it('falls back to the name within the same class when a registration is missing', () => {
    const result = matchUnlinkedRecords(
      [
        subject({ externalId: 'o1', registration: 'ABC1234' }),
        subject({ externalId: 'o2', firstname: 'Petr', lastname: 'Svoboda', scope: '11' }),
      ],
      [
        local({ localId: 7 }),
        // Same name in another class is a different entry.
        local({ localId: 8, firstname: 'Petr', lastname: 'Svoboda', scope: '12' }),
      ]
    );
    expect(result.matches).toEqual([{ externalId: 'o1', localId: 7, matchedBy: 'NAME' }]);
    expect(result.ambiguous).toEqual([]);
  });

  it('never matches two different registration numbers by name', () => {
    const result = matchUnlinkedRecords(
      [subject({ externalId: 'o1', registration: 'ABC1234' })],
      [local({ localId: 7, registration: 'XYZ9999' })]
    );
    expect(result).toEqual({ matches: [], ambiguous: [] });
  });

  it('reports several local candidates as ambiguous instead of guessing', () => {
    const result = matchUnlinkedRecords(
      [subject({ externalId: 'o1' })],
      [local({ localId: 7 }), local({ localId: 8 })]
    );
    expect(result).toEqual({
      matches: [],
      ambiguous: [{ externalId: 'o1', matchedBy: 'NAME', candidates: [7, 8] }],
    });
  });

  it('reports provider records that claim the same local record as ambiguous', () => {
    const result = matchUnlinkedRecords(
      [
        subject({ externalId: 'o1', registration: 'ABC1234' }),
        subject({ externalId: 'o2', registration: 'abc1234', scope: '11' }),
      ],
      [local({ localId: 7, registration: 'ABC1234' })]
    );
    expect(result.matches).toEqual([]);
    expect(result.ambiguous.map(item => item.externalId)).toEqual(['o1', 'o2']);
  });

  it('does not reuse a local record a stronger rule already took or found disputed', () => {
    const result = matchUnlinkedRecords(
      [subject({ externalId: 'o1', registration: 'ABC1234' }), subject({ externalId: 'o2' })],
      [local({ localId: 7, registration: 'ABC1234' })]
    );
    expect(result).toEqual({
      matches: [{ externalId: 'o1', localId: 7, matchedBy: 'REGISTRATION' }],
      ambiguous: [],
    });
  });

  it('needs a known class for the name rule', () => {
    const result = matchUnlinkedRecords(
      [subject({ externalId: 'o1', scope: null })],
      [local({ localId: 7 })]
    );
    expect(result).toEqual({ matches: [], ambiguous: [] });
  });
});
