import { describe, expect, it } from 'vitest';
import { RECREATIONAL_2026 } from '../rules/registry.js';
import { punchesFromReadout } from '../timing/model.js';
import { evaluateCompetitor } from '../timing/result.js';
import { decodeCard, familyOfCardType, toTimingReadout } from './cards.js';
import { encodeCardMemory } from './simulator.js';
import { SI_CARD_TIME_PRECISION_MS, siReadoutToCardReadout } from './timing-adapter.js';

const T0 = Date.UTC(2026, 5, 1, 0, 0, 0);

function readout() {
  const memory = encodeCardMemory({
    cardType: 'SI10' as const,
    cardNumber: 7000123,
    start: { code: 1, secondsOfHalfDay: 600, pm: false },
    finish: { code: 2, secondsOfHalfDay: 2400, pm: false },
    punches: [
      { code: 31, secondsOfHalfDay: 1000, pm: false },
      { code: 32, secondsOfHalfDay: 1800, pm: false },
    ],
  });
  const decoded = decodeCard(familyOfCardType('SI10'), memory);
  if (!decoded.ok) throw new Error(decoded.message);
  return toTimingReadout(decoded.card, {
    deviceId: 'bsm-1',
    readAtMs: T0 + 3_000_000,
    resolve: (seconds, pm) => ({
      timeMs: T0 + (seconds + (pm === true ? 43_200 : 0)) * 1000,
      ambiguous: pm === null,
    }),
  });
}

describe('siReadoutToCardReadout', () => {
  it('produces whole-second observations the result engine can evaluate', () => {
    const card = siReadoutToCardReadout(readout(), { readoutId: 'r1', rawEvidenceRef: 'blob-1' });
    expect(card.transponderId).toBe('si:7000123');
    expect(card.finish).toMatchObject({ kind: 'FINISH', timeMs: T0 + 2_400_000 });
    expect(card.punches.map(p => p.precisionMs)).toEqual([
      SI_CARD_TIME_PRECISION_MS,
      SI_CARD_TIME_PRECISION_MS,
    ]);
    expect(card.punches.map(p => p.observationId)).toEqual(['r1:p0', 'r1:p1']);

    const result = evaluateCompetitor({
      ruleset: RECREATIONAL_2026,
      precision: 'TENTHS',
      evidencePrecisionMs: SI_CARD_TIME_PRECISION_MS,
      course: { id: 'c1', elements: [{ code: 31 }, { code: 32 }] },
      startMode: 'PUNCHING',
      scheduledStartMs: null,
      startObservationMs: card.start?.timeMs ?? null,
      finishObservationMs: card.finish?.timeMs ?? null,
      punches: punchesFromReadout(card),
      timeLimitMs: null,
      flags: {},
      decisions: [],
      readoutAvailable: true,
    });
    expect(result.status).toBe('OK');
    expect(result.officialTimeMs).toBe(1_800_000);
    expect(result.anomalies.map(a => a.code)).toContain('EVIDENCE_PRECISION_TOO_COARSE');
  });
});
