import { describe, expect, it } from 'vitest';

import { CZ_OB_2026, RECREATIONAL_2026 } from '../rules/registry.js';
import type { CourseDefinition } from './course.js';
import type { PunchEvidence, RefereeDecision } from './model.js';
import {
  evaluateCompetitor,
  TimingPrecisionNotAllowedError,
  type EvaluateCompetitorInput,
} from './result.js';
import { formatDuration } from './time.js';

/** Scheduled start 2026-05-16 10:00:00 CEST. */
const T0 = Date.UTC(2026, 4, 16, 8, 0, 0);
const MIN = 60_000;
const SEC = 1_000;

const course: CourseDefinition = {
  id: 'A',
  elements: [{ code: 31 }, { code: 32 }, { code: 33 }],
};

const punch = (controlCode: number, offsetMs: number): PunchEvidence => ({
  controlCode,
  timeMs: T0 + offsetMs,
});

const fullPunches = [punch(31, 5 * MIN), punch(32, 12 * MIN), punch(33, 20 * MIN)];

function input(overrides: Partial<EvaluateCompetitorInput> = {}): EvaluateCompetitorInput {
  return {
    ruleset: CZ_OB_2026,
    course,
    startMode: 'INTERVAL',
    scheduledStartMs: T0,
    startObservationMs: null,
    finishObservationMs: T0 + 30 * MIN,
    punches: fullPunches,
    timeLimitMs: null,
    flags: {},
    decisions: [],
    readoutAvailable: true,
    ...overrides,
  };
}

const base = { actorId: 'referee-1', decidedAtMs: T0 + 60 * MIN, reason: 'test' };
const codes = (result: { anomalies: readonly { code: string }[] }) =>
  result.anomalies.map(anomaly => anomaly.code);

describe('evaluateCompetitor', () => {
  it('evaluates a valid ordered course as OK', () => {
    const result = evaluateCompetitor(input());
    expect(result.status).toBe('OK');
    expect(result.officialTimeMs).toBe(30 * MIN);
    expect(result.startSource).toBe('SCHEDULED');
    expect(result.finishSource).toBe('PUNCH');
    expect(result.splits.map(split => split.legMs)).toEqual([5 * MIN, 7 * MIN, 8 * MIN]);
    expect(result.finishLegMs).toBe(10 * MIN);
    expect(result.anomalies).toEqual([]);
  });

  it('marks a missing control as MissingPunch with a traceable rule', () => {
    const result = evaluateCompetitor(
      input({ punches: [punch(31, 5 * MIN), punch(33, 20 * MIN)] })
    );
    expect(result.status).toBe('MissingPunch');
    expect(result.missing).toEqual([{ position: 2, controlCode: 32, acceptedByDecisionId: null }]);
    expect(result.anomalies).toContainEqual(
      expect.objectContaining({
        code: 'MISSING_CONTROL',
        position: 2,
        ruleKey: 'timing.missingPunch',
      })
    );
    // Both legs adjacent to the missing punch are null; cumulative times continue.
    expect(result.splits.map(split => [split.legMs, split.cumulativeMs])).toEqual([
      [5 * MIN, 5 * MIN],
      [null, null],
      [null, 20 * MIN],
    ]);
  });

  it('marks an incorrect order as MissingPunch with WRONG_ORDER', () => {
    const result = evaluateCompetitor(
      input({ punches: [punch(32, 5 * MIN), punch(31, 12 * MIN), punch(33, 20 * MIN)] })
    );
    expect(result.status).toBe('MissingPunch');
    expect(result.wrongOrder).toEqual([
      { position: 2, controlCode: 32, acceptedByDecisionId: null, punchIndices: [0] },
    ]);
    expect(codes(result)).toContain('WRONG_ORDER');
  });

  it('reports extra and duplicate punches without changing an OK status', () => {
    const result = evaluateCompetitor(
      input({
        punches: [
          punch(31, 5 * MIN),
          punch(31, 5 * MIN + 2 * SEC),
          punch(99, 9 * MIN),
          ...fullPunches.slice(1),
        ],
      })
    );
    expect(result.status).toBe('OK');
    expect(result.duplicatePunches.map(p => p.punchIndex)).toEqual([1]);
    expect(result.extraPunches.map(p => p.controlCode)).toEqual([99]);
  });

  describe('punching start', () => {
    it('requires a start punch', () => {
      const result = evaluateCompetitor(input({ startMode: 'PUNCHING', scheduledStartMs: null }));
      expect(result.status).toBe('MissingPunch');
      expect(result.startUsedMs).toBeNull();
      expect(result.officialTimeMs).toBeNull();
      expect(codes(result)).toContain('MISSING_START');
    });

    it('uses the start punch when present', () => {
      const result = evaluateCompetitor(
        input({ startMode: 'FREE', scheduledStartMs: null, startObservationMs: T0 + 2 * SEC })
      );
      expect(result.status).toBe('OK');
      expect(result.startSource).toBe('PUNCH');
      expect(result.officialTimeMs).toBe(30 * MIN - 2 * SEC);
    });

    it('accepts a referee OVERRIDE_START', () => {
      const decision: RefereeDecision = {
        ...base,
        decisionId: 'd-start',
        type: 'OVERRIDE_START',
        timeMs: T0,
      };
      const result = evaluateCompetitor(
        input({ startMode: 'PUNCHING', scheduledStartMs: null, decisions: [decision] })
      );
      expect(result.status).toBe('OK');
      expect(result.startSource).toBe('DECISION');
      expect(result.appliedDecisions).toEqual(['d-start']);
      expect(codes(result)).not.toContain('MISSING_START');
    });
  });

  describe('interval start', () => {
    it('times a late starter from the scheduled start (CZ 19.7)', () => {
      const result = evaluateCompetitor(input({ startObservationMs: T0 + 2 * MIN }));
      expect(result.status).toBe('OK');
      expect(result.startUsedMs).toBe(T0);
      expect(result.startSource).toBe('SCHEDULED');
      expect(result.officialTimeMs).toBe(30 * MIN);
      expect(result.anomalies).toContainEqual(
        expect.objectContaining({ code: 'LATE_START', ruleKey: 'start.lateOwnFault' })
      );
    });

    it('uses the actual start when the organizer caused the delay (CZ 19.8)', () => {
      const result = evaluateCompetitor(
        input({ startObservationMs: T0 + 2 * MIN, lateStartOwnFault: false })
      );
      expect(result.startSource).toBe('PUNCH');
      expect(result.officialTimeMs).toBe(28 * MIN);
      expect(result.anomalies).toContainEqual(
        expect.objectContaining({ code: 'LATE_START', ruleKey: 'start.lateOrganizerFault' })
      );
    });

    it('records an early start as an anomaly only (referee decides, CZ 19.3)', () => {
      const result = evaluateCompetitor(input({ startObservationMs: T0 - 30 * SEC }));
      expect(result.status).toBe('OK');
      expect(result.startUsedMs).toBe(T0);
      expect(codes(result)).toEqual(['EARLY_START']);
    });

    it('ignores start punches within the tolerance', () => {
      expect(evaluateCompetitor(input({ startObservationMs: T0 + 3 * SEC })).anomalies).toEqual([]);
    });
  });

  it('uses the scheduled start for a mass start', () => {
    const result = evaluateCompetitor(
      input({ startMode: 'MASS', startObservationMs: T0 + 10 * SEC })
    );
    expect(result.startUsedMs).toBe(T0);
    expect(result.anomalies).toEqual([]);
  });

  describe('finish', () => {
    it('disqualifies a missing finish punch after readout (Směrnice A 11)', () => {
      const result = evaluateCompetitor(input({ finishObservationMs: null }));
      expect(result.status).toBe('MissingPunch');
      expect(result.officialTimeMs).toBeNull();
      expect(result.anomalies).toContainEqual(
        expect.objectContaining({ code: 'MISSING_FINISH', ruleKey: 'timing.finishPunch' })
      );
    });

    it('keeps a competitor without finish and without readout Active', () => {
      const result = evaluateCompetitor(
        input({ finishObservationMs: null, readoutAvailable: false })
      );
      expect(result.status).toBe('Active');
      expect(result.anomalies).toEqual([]);
    });

    it('accepts a referee OVERRIDE_FINISH', () => {
      const decision: RefereeDecision = {
        ...base,
        decisionId: 'd-fin',
        type: 'OVERRIDE_FINISH',
        timeMs: T0 + 31 * MIN,
      };
      const result = evaluateCompetitor(
        input({ finishObservationMs: null, decisions: [decision] })
      );
      expect(result.status).toBe('OK');
      expect(result.finishSource).toBe('DECISION');
      expect(result.officialTimeMs).toBe(31 * MIN);
      expect(result.appliedDecisions).toEqual(['d-fin']);
    });
  });

  it('marks a time above the limit as OverTime (CZ 12.13)', () => {
    const result = evaluateCompetitor(input({ timeLimitMs: 25 * MIN }));
    expect(result.status).toBe('OverTime');
    expect(result.officialTimeMs).toBe(30 * MIN);
    expect(result.anomalies).toContainEqual(
      expect.objectContaining({ code: 'OVER_TIME', ruleKey: 'timing.timeLimit' })
    );
    expect(evaluateCompetitor(input({ timeLimitMs: 30 * MIN })).status).toBe('OK');
  });

  describe('referee decisions', () => {
    const missingInput = input({ punches: [punch(31, 5 * MIN), punch(33, 20 * MIN)] });

    it('restores OK with ACCEPT_MISSING_PUNCH and never mutates raw evidence', () => {
      const decision: RefereeDecision = {
        ...base,
        decisionId: 'd-accept',
        type: 'ACCEPT_MISSING_PUNCH',
        controlCode: 32,
        position: 2,
        reason: 'Station 32 memory shows the punch',
      };
      const evidence = { ...missingInput, decisions: [decision] };
      const before: unknown = JSON.parse(JSON.stringify(evidence));

      const result = evaluateCompetitor(evidence);

      expect(result.status).toBe('OK');
      expect(result.computedStatus).toBe('OK');
      expect(result.appliedDecisions).toEqual(['d-accept']);
      expect(result.missing).toEqual([
        { position: 2, controlCode: 32, acceptedByDecisionId: 'd-accept' },
      ]);
      expect(codes(result)).toEqual(['MISSING_PUNCH_ACCEPTED']);
      expect(JSON.parse(JSON.stringify(evidence))).toEqual(before);
      expect(evidence.punches).toHaveLength(2);
    });

    it('never auto-accepts and ignores decisions for another position', () => {
      const decision: RefereeDecision = {
        ...base,
        decisionId: 'd-wrong',
        type: 'ACCEPT_MISSING_PUNCH',
        controlCode: 33,
        position: 3,
      };
      const result = evaluateCompetitor({ ...missingInput, decisions: [decision] });
      expect(result.status).toBe('MissingPunch');
      expect(result.appliedDecisions).toEqual([]);
      expect(codes(result)).toContain('DECISION_NOT_APPLICABLE');
    });

    it('applies SET_STATUS over the computed status (latest decision wins)', () => {
      const first: RefereeDecision = {
        ...base,
        decisionId: 'd-1',
        type: 'SET_STATUS',
        status: 'NotCompeting',
      };
      const second: RefereeDecision = {
        ...base,
        decisionId: 'd-2',
        decidedAtMs: base.decidedAtMs + 1,
        type: 'SET_STATUS',
        status: 'Disqualified',
      };
      const result = evaluateCompetitor(input({ decisions: [second, first] }));
      expect(result.status).toBe('Disqualified');
      expect(result.computedStatus).toBe('OK');
      expect(result.officialTimeMs).toBe(30 * MIN);
      expect(result.appliedDecisions).toEqual(['d-2']);
    });
  });

  describe('flags and missing data', () => {
    it('keeps the time of a not-competing runner', () => {
      const result = evaluateCompetitor(input({ flags: { notCompeting: true } }));
      expect(result.status).toBe('NotCompeting');
      expect(result.officialTimeMs).toBe(30 * MIN);
    });

    it('handles DNS, DNF, Inactive and Active', () => {
      expect(evaluateCompetitor(input({ flags: { didNotStart: true } }))).toMatchObject({
        status: 'DidNotStart',
        officialTimeMs: null,
      });
      expect(evaluateCompetitor(input({ flags: { didNotFinish: true } }))).toMatchObject({
        status: 'DidNotFinish',
        officialTimeMs: null,
      });
      const empty = input({
        punches: [],
        finishObservationMs: null,
        readoutAvailable: false,
      });
      expect(evaluateCompetitor(empty).status).toBe('Inactive');
      expect(evaluateCompetitor({ ...empty, punches: fullPunches.slice(0, 1) }).status).toBe(
        'Active'
      );
    });
  });

  describe('official precision', () => {
    const finish = T0 + 30 * MIN + 12_987;

    it('truncates to whole seconds in CZ (21.9) and keeps the raw duration', () => {
      const result = evaluateCompetitor(input({ finishObservationMs: finish }));
      expect(result.precision).toBe('SECONDS');
      expect(result.rawTimeMs).toBe(1_812_987);
      expect(result.officialTimeMs).toBe(1_812_000);
      expect(formatDuration(result.officialTimeMs ?? 0, result.precisionMs)).toBe('30:12');
    });

    it.each([
      ['SECONDS', 1_812_000, '30:12'],
      ['TENTHS', 1_812_900, '30:12.9'],
      ['HUNDREDTHS', 1_812_980, '30:12.98'],
    ] as const)('computes %s when the ruleset allows it', (precision, expected, formatted) => {
      const result = evaluateCompetitor(
        input({ ruleset: RECREATIONAL_2026, precision, finishObservationMs: finish })
      );
      expect(result.precision).toBe(precision);
      expect(result.rawTimeMs).toBe(1_812_987);
      expect(result.officialTimeMs).toBe(expected);
      expect(formatDuration(result.officialTimeMs ?? 0, result.precisionMs)).toBe(formatted);
    });

    it('truncates the duration, not the start and finish instants', () => {
      // 0.95 s start offset: truncating instants first would give 30:13 instead of 30:12.
      const result = evaluateCompetitor(
        input({
          ruleset: RECREATIONAL_2026,
          precision: 'TENTHS',
          startMode: 'PUNCHING',
          startObservationMs: T0 + 950,
          finishObservationMs: T0 + 950 + 30 * MIN + 12_349,
        })
      );
      expect(result.officialTimeMs).toBe(1_812_300);
    });

    it('rejects a precision the ruleset does not allow instead of falling back', () => {
      expect(() =>
        evaluateCompetitor(input({ precision: 'HUNDREDTHS', finishObservationMs: finish }))
      ).toThrow(TimingPrecisionNotAllowedError);
    });

    it('flags evidence that is coarser than the event precision', () => {
      const result = evaluateCompetitor(
        input({
          ruleset: RECREATIONAL_2026,
          precision: 'HUNDREDTHS',
          evidencePrecisionMs: 1000,
          finishObservationMs: T0 + 30 * MIN,
        })
      );
      expect(codes(result)).toContain('EVIDENCE_PRECISION_TOO_COARSE');
      const fine = evaluateCompetitor(
        input({
          ruleset: RECREATIONAL_2026,
          precision: 'HUNDREDTHS',
          evidencePrecisionMs: 10,
          finishObservationMs: T0 + 30 * MIN,
        })
      );
      expect(codes(fine)).not.toContain('EVIDENCE_PRECISION_TOO_COARSE');
    });
  });

  it('flags a finish before the start', () => {
    const result = evaluateCompetitor(input({ finishObservationMs: T0 - SEC, punches: [] }));
    expect(result.status).toBe('MissingPunch');
    expect(result.officialTimeMs).toBeNull();
    expect(codes(result)).toContain('FINISH_BEFORE_START');
  });

  it('rejects non-integer times', () => {
    expect(() => evaluateCompetitor(input({ finishObservationMs: T0 + 0.5 }))).toThrow(RangeError);
  });
});
