import type { ReadoutReceipt } from './useReadoutReceipt';

/** Invented readout for the test print; it uses every part of the receipt. */
export function sampleReceipt(
  start = Date.UTC(2026, 4, 17, 8, 0, 0)
): ReadoutReceipt {
  const legs = [
    { controlCode: 31, legMs: 185_000, legPlace: 1, legLossMs: 0, place: 1 },
    {
      controlCode: 32,
      legMs: 422_000,
      legPlace: 4,
      legLossMs: 38_000,
      place: 3,
    },
    {
      controlCode: 45,
      legMs: 274_000,
      legPlace: 2,
      legLossMs: 5_000,
      place: 2,
    },
    {
      controlCode: 100,
      legMs: 951_000,
      legPlace: 3,
      legLossMs: 62_000,
      place: 2,
    },
  ];
  let cumulativeMs = 0;
  const splits = legs.map((leg, index) => {
    cumulativeMs += leg.legMs;
    return {
      ...leg,
      position: index + 1,
      cumulativeMs,
      punchTimeMs: start + cumulativeMs,
      state: 'OK' as const,
    };
  });
  const officialTimeMs = cumulativeMs + 48_000;
  return {
    readoutId: 'sample',
    commandId: 'sample',
    transponderId: 'si:8123456',
    readAt: new Date(start + officialTimeMs + 95_000).toISOString(),
    readoutStatus: 'ASSIGNED',
    timeZone: 'UTC',
    rentalCard: true,
    competitor: {
      id: 0,
      firstname: 'Žofie',
      lastname: 'Příkladná',
      registration: 'ABC0001',
      bibNumber: null,
      organisation: 'OK Ukázka',
      className: 'D21',
    },
    result: {
      status: 'OK',
      evaluatedStatus: 'OK',
      statusKept: false,
      resultsWritten: true,
      course: { id: 0, name: 'A', length: 4200, climb: 120 },
      startMs: start,
      finishMs: start + officialTimeMs,
      officialTimeMs,
      position: 2,
      behindMs: 71_000,
      finishedCount: 14,
      splits,
      finishLeg: { legMs: 48_000, legPlace: 1, legLossMs: 0 },
      lossToBestSplitsMs: 105_000,
      paceMsPerKm: Math.round((officialTimeMs * 1000) / 4200),
      extraPunches: [{ controlCode: 99, timeMs: start + 300_000 }],
      reasons: [],
    },
    card: {
      cardType: 'SIAC',
      battery: { voltageMv: 2980, low: false, batteryDate: '2025-02-12' },
      startMs: start,
      finishMs: start + officialTimeMs,
      checkMs: start - 180_000,
      punches: [],
    },
  };
}
