/**
 * Trusted reference: a small class evaluated by hand and compared with the engine.
 *
 * Ruleset CZ_OB_2026 (whole seconds, ties share the place, late start from the scheduled
 * start), interval start, course 31-32-33, class zero time T0 = 10:00:00.
 *
 * Hand calculation (official = raw truncated to whole seconds, CZ 21.9):
 *
 * | Competitor | Start used      | Finish            | Raw        | Official | Status       | Place | Behind |
 * | ---------- | --------------- | ----------------- | ---------- | -------- | ------------ | ----- | ------ |
 * | anna       | 10:00:00 (sch.) | 10:25:30.700      | 25:30.700  | 25:30    | OK           | 1     | 0:00   |
 * | bara       | 10:02:00 (sch.) | 10:27:30.200      | 25:30.200  | 25:30    | OK           | 1     | 0:00   |
 * | cyril      | 10:04:00 (sch.) | 10:32:00.999      | 28:00.999  | 28:00    | OK           | 3     | 2:30   |
 * | eva        | 10:08:00 (sch.) | 10:40:00.500      | 32:00.500  | 32:00    | OK           | 4     | 6:30   |
 * | david      | 10:06:00 (sch.) | 10:26:00.000      | 20:00.000  | 20:00    | MissingPunch | –     | –      |
 * | filip      | 10:10:00 (sch.) | –                 | –          | –        | DidNotStart  | –     | –      |
 *
 * - anna and bara differ by 0.5 s raw but both truncate to 25:30 → shared 1st place; the next
 *   place is 3 (CZ 22.2). Display order inside the tie is by competitor id.
 * - eva punched start at 10:10:00, two minutes late through her own fault: time is measured
 *   from the scheduled 10:08:00 (CZ 19.7) → 40:00.5 − 8:00 = 32:00.5.
 * - david skipped control 32 → MissingPunch; his fast time is not ranked (CZ 17.4, 22.5).
 * - Behind: cyril 28:00 − 25:30 = 2:30 = 150 000 ms; eva 32:00 − 25:30 = 6:30 = 390 000 ms.
 */
import { describe, expect, it } from 'vitest';

import { CZ_OB_2026 } from '../rules/registry.js';
import type { PunchEvidence } from './model.js';
import { rankClass } from './ranking.js';
import { evaluateCompetitor } from './result.js';
import { formatDuration } from './time.js';

const T0 = Date.UTC(2026, 4, 16, 8, 0, 0);
const MIN = 60_000;

interface Fixture {
  id: string;
  startOffsetMin: number;
  startPunchMs?: number;
  /** `[controlCode, offset from the scheduled start in ms]`. */
  punches: readonly (readonly [number, number])[];
  finishMs: number | null;
  didNotStart?: boolean;
}

const fullPunches = [
  [31, 310_400],
  [32, 723_000],
  [33, 1_245_900],
] as const;

const fixtures: Fixture[] = [
  { id: 'anna', startOffsetMin: 0, punches: fullPunches, finishMs: 1_530_700 },
  { id: 'bara', startOffsetMin: 2, punches: fullPunches, finishMs: 1_530_200 },
  { id: 'cyril', startOffsetMin: 4, punches: fullPunches, finishMs: 1_680_999 },
  {
    id: 'david',
    startOffsetMin: 6,
    punches: [fullPunches[0], fullPunches[2]],
    finishMs: 1_200_000,
  },
  {
    id: 'eva',
    startOffsetMin: 8,
    startPunchMs: 2 * MIN,
    punches: [
      [31, 2 * MIN + 400_000],
      [32, 2 * MIN + 900_000],
      [33, 2 * MIN + 1_500_000],
    ],
    finishMs: 1_920_500,
  },
  { id: 'filip', startOffsetMin: 10, punches: [], finishMs: null, didNotStart: true },
];

describe('trusted reference results', () => {
  const results = fixtures.map(fixture => {
    const scheduled = T0 + fixture.startOffsetMin * MIN;
    const punches = fixture.punches.map(([controlCode, offset]): PunchEvidence => ({
      controlCode,
      timeMs: scheduled + offset,
    }));
    const result = evaluateCompetitor({
      ruleset: CZ_OB_2026,
      course: { id: 'A', elements: [{ code: 31 }, { code: 32 }, { code: 33 }] },
      startMode: 'INTERVAL',
      scheduledStartMs: scheduled,
      startObservationMs:
        fixture.startPunchMs === undefined ? null : scheduled + fixture.startPunchMs,
      finishObservationMs: fixture.finishMs === null ? null : scheduled + fixture.finishMs,
      punches,
      timeLimitMs: null,
      flags: { didNotStart: fixture.didNotStart ?? false },
      decisions: [],
      readoutAvailable: !fixture.didNotStart,
    });
    return { competitorId: fixture.id, ...result };
  });

  it('matches the hand-computed table', () => {
    const table = rankClass(results, { tiesShareRank: CZ_OB_2026.timing.tiesShareRank }).map(
      entry => [
        entry.result.competitorId,
        entry.result.status,
        entry.result.rawTimeMs,
        entry.result.officialTimeMs === null
          ? null
          : formatDuration(entry.result.officialTimeMs, CZ_OB_2026.timing.officialPrecisionMs),
        entry.position,
        entry.behindMs,
      ]
    );
    expect(table).toEqual([
      ['anna', 'OK', 1_530_700, '25:30', 1, 0],
      ['bara', 'OK', 1_530_200, '25:30', 1, 0],
      ['cyril', 'OK', 1_680_999, '28:00', 3, 150_000],
      ['eva', 'OK', 1_920_500, '32:00', 4, 390_000],
      ['david', 'MissingPunch', 1_200_000, '20:00', null, null],
      ['filip', 'DidNotStart', null, null, null, null],
    ]);
  });

  it('records the late start of eva', () => {
    const eva = results.find(result => result.competitorId === 'eva');
    expect(eva?.startSource).toBe('SCHEDULED');
    expect(eva?.anomalies.map(anomaly => anomaly.code)).toEqual(['LATE_START']);
  });
});
