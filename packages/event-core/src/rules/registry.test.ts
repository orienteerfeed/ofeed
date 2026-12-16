import { describe, expect, it } from 'vitest';

import {
  CZ_OB_2026,
  getRuleset,
  isPunchingSystemAllowed,
  isRotationallyAmbiguous,
  latestRuleset,
  listRulesets,
  RECREATIONAL_2026,
  resolveTimingPrecision,
  timingPrecisionFromMs,
  UnknownRulesetError,
  validateControlCode,
} from './registry.js';
import { TIMING_PRECISION_MS, TIMING_PRECISIONS } from './types.js';

describe('ruleset registry', () => {
  it('resolves an exact persisted version and never substitutes another one', () => {
    expect(getRuleset('cz-ob', '2026.1')).toBe(CZ_OB_2026);
    expect(() => getRuleset('cz-ob', '2025.1')).toThrow(UnknownRulesetError);
  });

  it('returns the latest version for new events', () => {
    expect(latestRuleset('cz-ob')?.version).toBe('2026.1');
    expect(latestRuleset('missing')).toBeNull();
  });

  it('references every rule key used by the CZ profile', () => {
    for (const key of [
      'start.sharedCourseGap',
      'timing.wholeSeconds',
      'timing.ties',
      'controls.codeRange',
      'punching.allowedSystems',
    ]) {
      expect(CZ_OB_2026.references[key]?.article).toBeTruthy();
    }
  });
});

describe('control codes (CZ 16.5)', () => {
  it.each([66, 68, 86, 89, 98, 99, 161, 191])('flags the example %i from the rules', code => {
    expect(isRotationallyAmbiguous(code)).toBe(true);
  });

  it.each([31, 69, 88, 96, 101, 100, 160, 45, 599])('accepts %i', code => {
    expect(isRotationallyAmbiguous(code)).toBe(false);
  });

  it('rejects codes outside 31–599', () => {
    expect(validateControlCode(CZ_OB_2026, 30).map(v => v.code)).toEqual(['CONTROL_CODE_RANGE']);
    expect(validateControlCode(CZ_OB_2026, 600).map(v => v.code)).toEqual(['CONTROL_CODE_RANGE']);
    expect(validateControlCode(CZ_OB_2026, 31)).toEqual([]);
  });
});

describe('punching systems (Směrnice A 1)', () => {
  it('allows only approved systems for Czech competitions', () => {
    expect(isPunchingSystemAllowed(CZ_OB_2026, 'SPORTIDENT_AIR')).toBe(true);
    expect(isPunchingSystemAllowed(CZ_OB_2026, 'EMIT')).toBe(false);
    expect(isPunchingSystemAllowed(CZ_OB_2026, 'RFID')).toBe(false);
  });
});

describe('timing precision', () => {
  it('CZ allows whole seconds only and reports other precisions as mandatory violations', () => {
    expect(resolveTimingPrecision(CZ_OB_2026, null)).toMatchObject({
      precision: 'SECONDS',
      precisionMs: 1000,
      violation: null,
    });
    const tenths = resolveTimingPrecision(CZ_OB_2026, 'TENTHS');
    expect(tenths.violation).toMatchObject({
      code: 'TIMING_PRECISION_NOT_ALLOWED',
      strength: 'MANDATORY',
      ruleKey: 'timing.wholeSeconds',
    });
  });

  it('recreational events may use seconds, tenths or hundredths', () => {
    for (const precision of TIMING_PRECISIONS) {
      const resolved = resolveTimingPrecision(RECREATIONAL_2026, precision);
      expect(resolved.violation).toBeNull();
      expect(resolved.precisionMs).toBe(TIMING_PRECISION_MS[precision]);
      expect(timingPrecisionFromMs(resolved.precisionMs)).toBe(precision);
    }
    expect(timingPrecisionFromMs(1)).toBeNull();
  });

  it('every ruleset default is allowed and matches officialPrecisionMs', () => {
    for (const ruleset of listRulesets()) {
      expect(ruleset.timing.allowedPrecisions).toContain(ruleset.timing.defaultPrecision);
      expect(TIMING_PRECISION_MS[ruleset.timing.defaultPrecision]).toBe(
        ruleset.timing.officialPrecisionMs
      );
    }
  });
});
