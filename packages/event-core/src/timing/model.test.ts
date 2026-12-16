import { describe, expect, it } from 'vitest';

import {
  isTransponderId,
  parseTransponder,
  punchesFromReadout,
  siTransponder,
  type CardReadout,
  type TimingObservation,
} from './model.js';

describe('transponder ids', () => {
  it('builds namespaced SPORTident ids', () => {
    expect(siTransponder(8_001_234)).toBe('si:8001234');
    expect(() => siTransponder(0)).toThrow(RangeError);
    expect(() => siTransponder(12.5)).toThrow(RangeError);
  });

  it('parses namespaced ids and rejects bare numbers', () => {
    expect(parseTransponder('si:8001234')).toEqual({
      system: 'si',
      value: '8001234',
      id: 'si:8001234',
    });
    expect(parseTransponder('rfid:epc:E2003412')).toMatchObject({
      system: 'rfid',
      value: 'epc:E2003412',
    });
    expect(parseTransponder('manual:0f8e')).toMatchObject({ system: 'manual' });
    for (const invalid of ['8001234', 'si:', 'si:abc', 'si:0123', 'foo:1', ':1', 'emit: 12']) {
      expect(parseTransponder(invalid)).toBeNull();
      expect(isTransponderId(invalid)).toBe(false);
    }
  });
});

describe('punchesFromReadout', () => {
  const observation = (
    observationId: string,
    controlCode: number | null,
    timeMs: number | null
  ): TimingObservation => ({
    observationId,
    kind: controlCode === null ? 'CHECK' : 'CONTROL_PUNCH',
    transponderId: 'si:8001234',
    controlCode,
    deviceTimeRaw: timeMs === null ? 0xeeee : 36_000,
    timeMs,
    precisionMs: 1000,
    ambiguous: false,
    ambiguityReason: null,
    source: 'READOUT',
    deviceId: 'bsm-1',
    stationSerial: null,
  });

  it('keeps card order and punches without time', () => {
    const readout: CardReadout = {
      readoutId: 'r1',
      transponderId: 'si:8001234',
      readAtMs: 2_000_000,
      start: null,
      finish: null,
      check: null,
      punches: [
        observation('o1', 32, 1000),
        observation('o2', null, 1500),
        observation('o3', 31, null),
      ],
      rawEvidenceRef: 'blob-1',
      source: 'READOUT',
    };
    expect(punchesFromReadout(readout)).toEqual([
      { controlCode: 32, timeMs: 1000, observationId: 'o1' },
      { controlCode: 31, timeMs: null, observationId: 'o3' },
    ]);
  });
});
