/**
 * Individual result evaluation.
 *
 * Evaluation is a pure function of raw evidence (observations, punches) plus referee
 * decisions. Decisions are applied on top of the evidence; the evidence is never modified.
 *
 * Status precedence (computed status):
 * 1. `flags.didNotStart` → DidNotStart (times null).
 * 2. `flags.didNotFinish` → DidNotFinish (times null, splits kept).
 * 3. No evidence at all (no start/finish observation, no punches, no readout, no finish
 *    override) → Inactive.
 * 4. No finish and no readout yet → Active (still running).
 * 5. Missing finish (SI finish not punched, Směrnice A 11), unusable start, finish before
 *    start, or a missing / wrong-order control not covered by an `ACCEPT_MISSING_PUNCH`
 *    decision (CZ 17.4, 17.6; never auto-accepted) → MissingPunch.
 * 6. Official time above `timeLimitMs` → OverTime (CZ 12.13).
 * 7. Otherwise OK.
 * Then `flags.notCompeting` turns OK / MissingPunch / OverTime into NotCompeting (time kept,
 * excluded from ranking), and the latest `SET_STATUS` decision overrides the status; the
 * computed status is always returned as `computedStatus`.
 *
 * Official time = (finish − start) truncated toward zero to `ruleset.timing.officialPrecisionMs`
 * (CZ 21.9: whole seconds). The duration is truncated, not the two instants.
 */

import { resolveTimingPrecision } from '../rules/registry.js';
import type { Ruleset, RuleViolation, TimingPrecision } from '../rules/types.js';
import { evaluateCourse, type CourseDefinition } from './course.js';
import {
  assertNullableSafeInteger,
  assertPositiveInteger,
  assertSafeInteger,
  compareStrings,
} from './internal.js';
import type {
  AcceptMissingPunchDecision,
  PunchEvidence,
  RefereeDecision,
  ResultStatus,
} from './model.js';
import { computeFinishLeg, computeSplits, type SplitTime } from './splits.js';
import { truncateToPrecision } from './time.js';

export type StartModeKind = 'INTERVAL' | 'PUNCHING' | 'FREE' | 'MASS';
export type StartSource = 'SCHEDULED' | 'PUNCH' | 'DECISION';
export type FinishSource = 'PUNCH' | 'DECISION';

/** Start punches within ± this tolerance of the scheduled start raise no anomaly. Organizer default, not a federation rule. */
export const DEFAULT_START_TOLERANCE_MS = 5_000;

export interface CompetitorFlags {
  readonly notCompeting?: boolean;
  readonly didNotStart?: boolean;
  readonly didNotFinish?: boolean;
}

export interface EvaluateCompetitorInput {
  readonly ruleset: Ruleset;
  /** Resolved course of this competitor (variant/fork already applied). */
  readonly course: CourseDefinition;
  readonly startMode: StartModeKind;
  readonly scheduledStartMs: number | null;
  readonly startObservationMs: number | null;
  readonly finishObservationMs: number | null;
  /** Control punches in card order. */
  readonly punches: readonly PunchEvidence[];
  readonly timeLimitMs: number | null;
  readonly flags: CompetitorFlags;
  readonly decisions: readonly RefereeDecision[];
  /**
   * Whether a late start was the competitor's own fault (CZ 19.7, default) or the organizer's
   * (`false`, CZ 19.8: the actual start punch is used).
   */
  readonly lateStartOwnFault?: boolean;
  /**
   * The card has been read out, so the evidence is final. Without a readout a missing finish
   * means the competitor is still running (Active). Defaults to `false`.
   */
  readonly readoutAvailable?: boolean;
  /** Defaults to `DEFAULT_START_TOLERANCE_MS`. */
  readonly startToleranceMs?: number;
  /**
   * Event timing precision (whole seconds, tenths or hundredths). Defaults to the ruleset
   * default; a precision the ruleset does not allow throws `TimingPrecisionNotAllowedError`.
   */
  readonly precision?: TimingPrecision | null;
  /**
   * Coarsest resolution of the start/finish evidence in ms (e.g. 1000 for stations that record
   * whole seconds). When it is coarser than the event precision an anomaly is raised: the time
   * is still computed, but its trailing digits are not measured.
   */
  readonly evidencePrecisionMs?: number;
}

/** Thrown when an event requests a timing precision its ruleset does not allow. */
export class TimingPrecisionNotAllowedError extends Error {
  constructor(readonly violation: RuleViolation) {
    super(violation.message);
    this.name = 'TimingPrecisionNotAllowedError';
  }
}

export type AnomalyCode =
  | 'LATE_START'
  | 'EARLY_START'
  | 'MISSING_START'
  | 'NO_SCHEDULED_START'
  | 'MISSING_FINISH'
  | 'FINISH_BEFORE_START'
  | 'MISSING_CONTROL'
  | 'WRONG_ORDER'
  | 'MISSING_PUNCH_ACCEPTED'
  | 'PUNCH_WITHOUT_TIME'
  | 'NON_MONOTONIC_PUNCH_TIME'
  | 'OVER_TIME'
  | 'DECISION_NOT_APPLICABLE'
  | 'DID_NOT_START_WITH_EVIDENCE'
  | 'EVIDENCE_PRECISION_TOO_COARSE';

export interface Anomaly {
  readonly code: AnomalyCode;
  readonly message: string;
  /** Key into `ruleset.references`, when the ruleset documents the rule. */
  readonly ruleKey?: string;
  readonly position?: number;
  readonly decisionId?: string;
}

export interface MissingPosition {
  readonly position: number;
  readonly controlCode: number;
  /** Id of the `ACCEPT_MISSING_PUNCH` decision covering this position, if any. */
  readonly acceptedByDecisionId: string | null;
}

export interface WrongOrderPosition extends MissingPosition {
  readonly punchIndices: readonly number[];
}

export interface ExtraPunch {
  readonly punchIndex: number;
  readonly controlCode: number;
  readonly timeMs: number | null;
}

export interface CompetitorResult {
  readonly status: ResultStatus;
  /** Precision the official time was truncated to; use it for formatting and ranking. */
  readonly precision: TimingPrecision;
  readonly precisionMs: number;
  /** Status computed from evidence before any `SET_STATUS` decision (audit). */
  readonly computedStatus: ResultStatus;
  readonly rawTimeMs: number | null;
  readonly officialTimeMs: number | null;
  readonly startUsedMs: number | null;
  readonly startSource: StartSource | null;
  readonly finishUsedMs: number | null;
  readonly finishSource: FinishSource | null;
  readonly splits: readonly SplitTime[];
  readonly finishLegMs: number | null;
  readonly missing: readonly MissingPosition[];
  readonly wrongOrder: readonly WrongOrderPosition[];
  readonly extraPunches: readonly ExtraPunch[];
  readonly duplicatePunches: readonly ExtraPunch[];
  readonly anomalies: readonly Anomaly[];
  /** Ids of decisions that changed the result, in application order. */
  readonly appliedDecisions: readonly string[];
}

function compareDecisions(a: RefereeDecision, b: RefereeDecision): number {
  return a.decidedAtMs - b.decidedAtMs || compareStrings(a.decisionId, b.decisionId);
}

function validateInput(input: EvaluateCompetitorInput): void {
  assertNullableSafeInteger('scheduledStartMs', input.scheduledStartMs);
  assertNullableSafeInteger('startObservationMs', input.startObservationMs);
  assertNullableSafeInteger('finishObservationMs', input.finishObservationMs);
  if (input.timeLimitMs !== null) assertPositiveInteger('timeLimitMs', input.timeLimitMs);
  if (input.evidencePrecisionMs !== undefined) {
    assertPositiveInteger('evidencePrecisionMs', input.evidencePrecisionMs);
  }
  if (input.startToleranceMs !== undefined) {
    assertSafeInteger('startToleranceMs', input.startToleranceMs);
  }
  input.punches.forEach((punch, index) => {
    assertSafeInteger(`punches[${index}].controlCode`, punch.controlCode);
    assertNullableSafeInteger(`punches[${index}].timeMs`, punch.timeMs);
  });
  for (const decision of input.decisions) {
    assertSafeInteger(`decision ${decision.decisionId} decidedAtMs`, decision.decidedAtMs);
    if (decision.type === 'OVERRIDE_START' || decision.type === 'OVERRIDE_FINISH') {
      assertSafeInteger(`decision ${decision.decisionId} timeMs`, decision.timeMs);
    }
  }
}

interface StartResolution {
  startUsedMs: number | null;
  startSource: StartSource | null;
  anomalies: Anomaly[];
}

/**
 * Evaluates one competitor. Pure and deterministic: the same input always yields the same
 * output, and no input object is modified.
 */
export function evaluateCompetitor(input: EvaluateCompetitorInput): CompetitorResult {
  validateInput(input);
  const { ruleset, flags } = input;
  const resolvedPrecision = resolveTimingPrecision(ruleset, input.precision ?? null);
  if (resolvedPrecision.violation) {
    throw new TimingPrecisionNotAllowedError(resolvedPrecision.violation);
  }
  const { precision, precisionMs } = resolvedPrecision;
  const readoutAvailable = input.readoutAvailable ?? false;
  const toleranceMs = input.startToleranceMs ?? DEFAULT_START_TOLERANCE_MS;

  const ruleKey = (key: string): { ruleKey?: string } =>
    key in ruleset.references ? { ruleKey: key } : {};

  const decisions = [...input.decisions].sort(compareDecisions);
  const latestOf = <T extends RefereeDecision['type']>(
    type: T
  ): Extract<RefereeDecision, { type: T }> | null => {
    let found: Extract<RefereeDecision, { type: T }> | null = null;
    for (const decision of decisions) {
      if (isDecisionOfType(decision, type)) found = decision;
    }
    return found;
  };
  const overrideStart = latestOf('OVERRIDE_START');
  const overrideFinish = latestOf('OVERRIDE_FINISH');
  const setStatus = latestOf('SET_STATUS');
  const acceptDecisions = decisions.filter(
    (decision): decision is AcceptMissingPunchDecision => decision.type === 'ACCEPT_MISSING_PUNCH'
  );
  const applied = new Set<string>();

  // --- start -------------------------------------------------------------------------------
  const start = resolveStart(input, toleranceMs, ruleKey);
  if (overrideStart) {
    start.startUsedMs = overrideStart.timeMs;
    start.startSource = 'DECISION';
    start.anomalies = start.anomalies.filter(anomaly => anomaly.code !== 'MISSING_START');
    applied.add(overrideStart.decisionId);
  }

  // --- finish ------------------------------------------------------------------------------
  let finishUsedMs = input.finishObservationMs;
  let finishSource: FinishSource | null = finishUsedMs === null ? null : 'PUNCH';
  if (overrideFinish) {
    finishUsedMs = overrideFinish.timeMs;
    finishSource = 'DECISION';
    applied.add(overrideFinish.decisionId);
  }

  // --- course ------------------------------------------------------------------------------
  const course = evaluateCourse(input.course, input.punches);
  const findAccept = (position: number, controlCode: number): AcceptMissingPunchDecision | null => {
    let found: AcceptMissingPunchDecision | null = null;
    for (const decision of acceptDecisions) {
      if (decision.position === position && decision.controlCode === controlCode) found = decision;
    }
    return found;
  };

  const hasEvidence =
    input.startObservationMs !== null ||
    input.finishObservationMs !== null ||
    input.punches.length > 0 ||
    readoutAvailable ||
    overrideFinish !== null;
  const isFinal = finishUsedMs !== null || readoutAvailable;

  const anomalies: Anomaly[] = [];
  const missing: MissingPosition[] = [];
  const wrongOrder: WrongOrderPosition[] = [];
  let computedStatus: ResultStatus;
  let timesValid = true;

  if (flags.didNotStart) {
    computedStatus = 'DidNotStart';
    timesValid = false;
    if (hasEvidence) {
      anomalies.push({
        code: 'DID_NOT_START_WITH_EVIDENCE',
        message: 'Competitor is marked as not started but timing evidence exists.',
      });
    }
  } else if (flags.didNotFinish) {
    computedStatus = 'DidNotFinish';
    timesValid = false;
  } else if (!hasEvidence) {
    computedStatus = 'Inactive';
  } else if (!isFinal) {
    computedStatus = 'Active';
    anomalies.push(...start.anomalies.filter(anomaly => anomaly.code !== 'MISSING_START'));
  } else {
    let disqualifying = false;
    anomalies.push(...start.anomalies);
    if (start.startUsedMs === null) disqualifying = true;
    if (finishUsedMs === null) {
      disqualifying = true;
      anomalies.push({
        code: 'MISSING_FINISH',
        message: 'Finish was not punched; a referee may set the finish with OVERRIDE_FINISH.',
        ...ruleKey('timing.finishPunch'),
      });
    }
    if (start.startUsedMs !== null && finishUsedMs !== null && finishUsedMs < start.startUsedMs) {
      disqualifying = true;
      anomalies.push({
        code: 'FINISH_BEFORE_START',
        message: 'Finish time is earlier than the start time used; check clocks and start data.',
      });
    }

    const usedAccepts = new Set<string>();
    for (const position of course.positions) {
      if (position.state === 'MATCHED') {
        if (position.timeMs === null) {
          anomalies.push({
            code: 'PUNCH_WITHOUT_TIME',
            message: `Punch at control ${position.controlCode} has no time.`,
            position: position.position,
          });
        }
        continue;
      }
      const accept = findAccept(position.position, position.controlCode);
      const acceptedByDecisionId = accept?.decisionId ?? null;
      if (accept) {
        usedAccepts.add(accept.decisionId);
        applied.add(accept.decisionId);
        anomalies.push({
          code: 'MISSING_PUNCH_ACCEPTED',
          message: `Missing punch at control ${position.controlCode} accepted by referee decision.`,
          position: position.position,
          decisionId: accept.decisionId,
          ...ruleKey('timing.backupEvidence'),
        });
      } else {
        disqualifying = true;
      }
      if (position.state === 'WRONG_ORDER') {
        const detail = course.wrongOrder.find(item => item.position === position.position);
        wrongOrder.push({
          position: position.position,
          controlCode: position.controlCode,
          acceptedByDecisionId,
          punchIndices: detail ? [...detail.punchIndices] : [],
        });
        if (!accept) {
          anomalies.push({
            code: 'WRONG_ORDER',
            message: `Control ${position.controlCode} was punched only out of sequence.`,
            position: position.position,
            ...ruleKey('timing.wrongOrder'),
          });
        }
      } else {
        missing.push({
          position: position.position,
          controlCode: position.controlCode,
          acceptedByDecisionId,
        });
        if (!accept) {
          anomalies.push({
            code: 'MISSING_CONTROL',
            message: `Control ${position.controlCode} was not punched; a referee decision is required.`,
            position: position.position,
            ...ruleKey('timing.missingPunch'),
          });
        }
      }
    }
    for (const decision of acceptDecisions) {
      if (usedAccepts.has(decision.decisionId)) continue;
      anomalies.push({
        code: 'DECISION_NOT_APPLICABLE',
        message: `Decision accepts control ${decision.controlCode} at position ${decision.position}, which is not missing.`,
        decisionId: decision.decisionId,
      });
    }

    let previousTime: number | null = null;
    for (const position of course.positions) {
      if (position.timeMs === null) continue;
      if (previousTime !== null && position.timeMs < previousTime) {
        anomalies.push({
          code: 'NON_MONOTONIC_PUNCH_TIME',
          message: `Punch time at position ${position.position} is earlier than the previous punch.`,
          position: position.position,
        });
      }
      previousTime = position.timeMs;
    }

    computedStatus = disqualifying ? 'MissingPunch' : 'OK';
  }

  // --- times -------------------------------------------------------------------------------
  const rawTimeMs =
    timesValid && start.startUsedMs !== null && finishUsedMs !== null
      ? finishUsedMs - start.startUsedMs
      : null;
  const officialTimeMs =
    rawTimeMs !== null && rawTimeMs >= 0 ? truncateToPrecision(rawTimeMs, precisionMs) : null;
  if (
    officialTimeMs !== null &&
    input.evidencePrecisionMs !== undefined &&
    input.evidencePrecisionMs > precisionMs
  ) {
    anomalies.push({
      code: 'EVIDENCE_PRECISION_TOO_COARSE',
      message: `Start or finish evidence has ${input.evidencePrecisionMs} ms resolution, coarser than the ${precisionMs} ms event precision.`,
    });
  }

  if (
    (computedStatus === 'OK' || computedStatus === 'MissingPunch') &&
    officialTimeMs !== null &&
    input.timeLimitMs !== null &&
    officialTimeMs > input.timeLimitMs
  ) {
    anomalies.push({
      code: 'OVER_TIME',
      message: 'Official time exceeds the time limit.',
      ...ruleKey('timing.timeLimit'),
    });
    if (computedStatus === 'OK') computedStatus = 'OverTime';
  }

  if (
    flags.notCompeting &&
    (computedStatus === 'OK' || computedStatus === 'MissingPunch' || computedStatus === 'OverTime')
  ) {
    computedStatus = 'NotCompeting';
  }

  let status: ResultStatus = computedStatus;
  if (setStatus) {
    status = setStatus.status;
    applied.add(setStatus.decisionId);
  }

  const splits = computeSplits(start.startUsedMs, course.positions);
  const toExtra = (punch: {
    punchIndex: number;
    controlCode: number;
    timeMs: number | null;
  }): ExtraPunch => ({
    punchIndex: punch.punchIndex,
    controlCode: punch.controlCode,
    timeMs: punch.timeMs,
  });

  return {
    status,
    precision,
    precisionMs,
    computedStatus,
    rawTimeMs,
    officialTimeMs,
    startUsedMs: start.startUsedMs,
    startSource: start.startSource,
    finishUsedMs,
    finishSource,
    splits,
    finishLegMs: computeFinishLeg(start.startUsedMs, splits, finishUsedMs),
    missing,
    wrongOrder,
    extraPunches: course.extraPunches.map(toExtra),
    duplicatePunches: course.duplicatePunches.map(toExtra),
    anomalies,
    appliedDecisions: decisions
      .filter(decision => applied.has(decision.decisionId))
      .map(decision => decision.decisionId),
  };
}

function isDecisionOfType<T extends RefereeDecision['type']>(
  decision: RefereeDecision,
  type: T
): decision is Extract<RefereeDecision, { type: T }> {
  return decision.type === type;
}

function resolveStart(
  input: EvaluateCompetitorInput,
  toleranceMs: number,
  ruleKey: (key: string) => { ruleKey?: string }
): StartResolution {
  const { scheduledStartMs, startObservationMs, startMode } = input;
  const policy = input.ruleset.timing.lateStartPolicy;
  const anomalies: Anomaly[] = [];

  if (startMode === 'PUNCHING' || startMode === 'FREE') {
    if (startObservationMs !== null) {
      return { startUsedMs: startObservationMs, startSource: 'PUNCH', anomalies };
    }
    anomalies.push({
      code: 'MISSING_START',
      message: 'Start punch is required for a punching start; a referee may set OVERRIDE_START.',
    });
    return { startUsedMs: null, startSource: null, anomalies };
  }

  if (scheduledStartMs === null) {
    if (startObservationMs !== null) {
      anomalies.push({
        code: 'NO_SCHEDULED_START',
        message: 'No scheduled start time; the start punch was used.',
      });
      return { startUsedMs: startObservationMs, startSource: 'PUNCH', anomalies };
    }
    anomalies.push({
      code: 'MISSING_START',
      message: 'Neither a scheduled start nor a start punch is available.',
    });
    return { startUsedMs: null, startSource: null, anomalies };
  }

  if (startMode === 'MASS' || startObservationMs === null) {
    return { startUsedMs: scheduledStartMs, startSource: 'SCHEDULED', anomalies };
  }

  // INTERVAL with a start punch.
  const deltaMs = startObservationMs - scheduledStartMs;
  if (deltaMs > toleranceMs) {
    const organizerFault = input.lateStartOwnFault === false;
    const useActual = organizerFault || policy === 'ACTUAL_START';
    anomalies.push({
      code: 'LATE_START',
      message: useActual
        ? `Start punch ${deltaMs} ms after the scheduled start; the actual start is used.`
        : `Start punch ${deltaMs} ms after the scheduled start; the scheduled start is used.`,
      ...ruleKey(organizerFault ? 'start.lateOrganizerFault' : 'start.lateOwnFault'),
    });
    return useActual
      ? { startUsedMs: startObservationMs, startSource: 'PUNCH', anomalies }
      : { startUsedMs: scheduledStartMs, startSource: 'SCHEDULED', anomalies };
  }
  if (deltaMs < -toleranceMs) {
    anomalies.push({
      code: 'EARLY_START',
      message: `Start punch ${-deltaMs} ms before the scheduled start; the competitor may be disqualified by the referee.`,
    });
    return { startUsedMs: scheduledStartMs, startSource: 'SCHEDULED', anomalies };
  }
  return policy === 'ACTUAL_START'
    ? { startUsedMs: startObservationMs, startSource: 'PUNCH', anomalies }
    : { startUsedMs: scheduledStartMs, startSource: 'SCHEDULED', anomalies };
}
