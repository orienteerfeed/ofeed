import { describe, expect, it } from 'vitest';

import { getCompetitionProfile, validateClassInterval } from './competitions.js';

describe('competition profiles (SŘ 2026)', () => {
  it.each([
    [20, 300],
    [25, 300],
    [26, 240],
    [40, 240],
    [55, 180],
    [56, 120],
  ])('ŽB long with %i entrants needs %i s', (entrants, seconds) => {
    expect(getCompetitionProfile('CZ_ZB').minimumIntervalSeconds('LONG', entrants)).toBe(seconds);
  });

  it('requires club separation for ŽA and MČR only', () => {
    expect(getCompetitionProfile('CZ_ZA').clubSeparation).toBe('NO_CONSECUTIVE_SAME_CLUB');
    expect(getCompetitionProfile('CZ_MCR').clubSeparation).toBe('NO_CONSECUTIVE_SAME_CLUB');
    expect(getCompetitionProfile('CZ_ZB').clubSeparation).toBe('NONE');
  });

  it('marks centrally drawn and multi-round competitions as unsupported', () => {
    expect(getCompetitionProfile('CZ_ZA').supported).toBe(false);
    expect(getCompetitionProfile('CZ_MCR').supported).toBe(false);
  });

  it('reports a too-short interval as a competition violation', () => {
    const [violation] = validateClassInterval('CZ_CP', 'LONG', 'H21', 30, 180);
    expect(violation?.code).toBe('START_INTERVAL_TOO_SHORT');
    expect(violation?.strength).toBe('COMPETITION');
    expect(validateClassInterval('CZ_CP', 'LONG', 'H21', 30, 240)).toEqual([]);
    expect(validateClassInterval('CZ_REGIONAL', 'LONG', 'H21', 30, 60)).toEqual([]);
  });
});
