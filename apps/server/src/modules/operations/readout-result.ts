import {
  evaluateCompetitor,
  getRuleset,
  readoutWritesResults,
  RECREATIONAL_2026,
  TimingPrecisionNotAllowedError,
  type AnomalyCode,
  type CompetitorResult,
  type CourseDefinition,
  type CourseElement,
  type EventDataSource,
  type RefereeDecision,
  type Ruleset,
  type StartModeKind,
  type TimingPrecision,
} from '@repo/event-core';
import { readoutEvidenceSchema, resolveEffectiveStartMode } from '@repo/shared';
import { z } from 'zod';
import type { Prisma, ResultStatus } from '../../generated/prisma/client.js';
import { logger } from '../../lib/logging.js';
import { detectCompetitorChanges } from '../competitor/competitor-change.helpers.js';
import { createCompetitorProtocolEntries } from '../competitor/competitor-change.service.js';
import { controlCodeOf, loadControlAliases, type ControlAliases } from '../course/control-codes.js';

/**
 * Card readout → competitor result (docs/specs/readout-result.md).
 *
 * The readout is evaluated against the competitor's course with the event
 * ruleset and the recorded referee decisions, like a result list import sets
 * statuses: OK, MissingPunch (MP), DidNotFinish (no finish punch),
 * DidNotStart (empty card). Organizer statuses are never overwritten.
 */

type Tx = Prisma.TransactionClient;
export type ReadoutEvidence = z.infer<typeof readoutEvidenceSchema>;

/** Statuses set by the organizer or a referee; a readout keeps them and only records times. */
export const READOUT_PROTECTED_STATUSES: ReadonlySet<ResultStatus> = new Set<ResultStatus>([
  'NotCompeting',
  'Disqualified',
  'SportingWithdrawal',
  'DidNotEnter',
  'Cancelled',
  'Moved',
  'MovedUp',
]);

export type ReadoutReasonCode =
  | AnomalyCode
  | 'EMPTY_CARD'
  | 'NO_COURSE'
  | 'COURSE_INVALID'
  | 'STATUS_KEPT'
  | 'EXTERNAL_RESULTS';

export interface ReadoutReason {
  code: ReadoutReasonCode;
  position?: number;
  controlCode?: number;
}

export type ReadoutSplitState = 'OK' | 'MISSING' | 'ACCEPTED' | 'WRONG_ORDER';

export interface ReadoutSplit {
  position: number;
  controlCode: number;
  punchTimeMs: number | null;
  legMs: number | null;
  cumulativeMs: number | null;
  state: ReadoutSplitState;
}

export interface ReadoutCourseRow {
  id: number;
  name: string;
  length: number | null;
  climb: number | null;
  courseControls: Array<{
    controlCode: string;
    sequence: number;
    type: string | null;
    randomOrder: boolean;
  }>;
}

export interface ReadoutEvaluationInput {
  evidence: ReadoutEvidence;
  currentStatus: ResultStatus;
  scheduledStart: Date | null;
  startMode: StartModeKind;
  /** Main course first, then variants; empty when the class has no course. */
  courses: ReadoutCourseRow[];
  scoreFormat: boolean;
  ruleset: Ruleset;
  precision: TimingPrecision | null;
  decisions: RefereeDecision[];
  /** Alternative control codes: punches are evaluated as the control they stand for. */
  aliases?: ControlAliases;
}

export interface ReadoutEvaluation {
  /** Status the readout gives (before keeping an organizer status). */
  evaluatedStatus: ResultStatus;
  /** Status to store: the evaluated one, or the kept organizer status. */
  status: ResultStatus;
  statusKept: boolean;
  course: { id: number; name: string; length: number | null; climb: number | null } | null;
  startMs: number | null;
  finishMs: number | null;
  officialTimeMs: number | null;
  splits: ReadoutSplit[];
  extraPunches: Array<{ controlCode: number; timeMs: number | null }>;
  reasons: ReadoutReason[];
}

/** Consecutive `randomOrder` controls form one free-order group. */
export function courseDefinition(course: ReadoutCourseRow | null): CourseDefinition {
  const elements: CourseElement[] = [];
  let group: number[] = [];
  const flush = () => {
    if (group.length === 1) elements.push({ code: group[0]! });
    else if (group.length > 1) elements.push({ type: 'FREE_ORDER', codes: group });
    group = [];
  };
  const controls = [...(course?.courseControls ?? [])].sort((a, b) => a.sequence - b.sequence);
  for (const control of controls) {
    if (control.type && control.type !== 'CONTROL') continue;
    const code = Number(control.controlCode);
    if (!Number.isSafeInteger(code) || code <= 0) continue;
    if (control.randomOrder) {
      group.push(code);
      continue;
    }
    flush();
    elements.push({ code });
  }
  flush();
  return { id: course ? String(course.id) : 'none', elements };
}

export function toStartModeKind(startMode: string): StartModeKind {
  switch (startMode) {
    case 'MassStart':
    case 'WaveStart':
    case 'PursuitStart':
      return 'MASS';
    case 'FreeStart':
      return 'FREE';
    default:
      return 'INTERVAL';
  }
}

function faults(result: CompetitorResult): number {
  return (
    result.missing.filter((item) => !item.acceptedByDecisionId).length +
    result.wrongOrder.filter((item) => !item.acceptedByDecisionId).length
  );
}

/**
 * Evaluates one readout. With course variants the competitor is evaluated on
 * each and the variant with the fewest faults is used (the main course wins
 * ties).
 */
export function evaluateReadout(input: ReadoutEvaluationInput): ReadoutEvaluation {
  const { evidence } = input;
  const punches = evidence.punches.map((punch) => ({
    controlCode: controlCodeOf(input.aliases, punch.controlCode),
    timeMs: punch.timeMs,
  }));
  const reasons: ReadoutReason[] = [];
  const candidates: Array<ReadoutCourseRow | null> =
    input.scoreFormat || input.courses.length === 0 ? [null] : input.courses;
  if (!input.scoreFormat && input.courses.length === 0) reasons.push({ code: 'NO_COURSE' });

  const run = (course: ReadoutCourseRow | null, precision: TimingPrecision | null) =>
    evaluateCompetitor({
      ruleset: input.ruleset,
      course: courseDefinition(course),
      startMode: input.startMode,
      scheduledStartMs: input.scheduledStart?.getTime() ?? null,
      startObservationMs: evidence.start?.timeMs ?? null,
      finishObservationMs: evidence.finish?.timeMs ?? null,
      punches,
      timeLimitMs: null,
      flags: { notCompeting: input.currentStatus === 'NotCompeting' },
      decisions: input.decisions,
      readoutAvailable: true,
      precision,
      evidencePrecisionMs: evidence.precisionMs,
    });
  const evaluate = (course: ReadoutCourseRow | null): CompetitorResult | null => {
    try {
      try {
        return run(course, input.precision);
      } catch (cause) {
        // The ruleset does not allow the event precision: use its default.
        if (cause instanceof TimingPrecisionNotAllowedError) return run(course, null);
        throw cause;
      }
    } catch (cause) {
      logger.warn('Readout course could not be evaluated', {
        courseId: course?.id ?? null,
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return null;
    }
  };

  let best: { course: ReadoutCourseRow | null; result: CompetitorResult } | null = null;
  for (const course of candidates) {
    const result = evaluate(course);
    if (result && (!best || faults(result) < faults(best.result))) best = { course, result };
  }
  if (!best) {
    // Every course definition was rejected: evaluate start and finish only.
    reasons.push({ code: 'COURSE_INVALID' });
    const result = evaluate(null);
    if (!result) throw new Error('Readout evaluation failed without a course');
    best = { course: null, result };
  }
  const { result, course } = best;

  let evaluatedStatus = result.status as ResultStatus;
  const statusDecided = result.status !== result.computedStatus;
  const emptyCard =
    evidence.start?.timeMs == null && evidence.finish?.timeMs == null && punches.length === 0;
  if (emptyCard && !statusDecided) {
    evaluatedStatus = 'DidNotStart';
    reasons.push({ code: 'EMPTY_CARD' });
  } else if (evaluatedStatus === 'MissingPunch' && result.finishUsedMs === null) {
    // No finish punch: the competitor did not finish (as in MeOS and QuickEvent).
    evaluatedStatus = 'DidNotFinish';
  }

  const missing = new Map(result.missing.map((item) => [item.position, item]));
  const wrongOrder = new Map(result.wrongOrder.map((item) => [item.position, item]));
  const courseSplits: ReadoutSplit[] = result.splits.map((split) => {
    const gap = missing.get(split.position) ?? wrongOrder.get(split.position);
    const state: ReadoutSplitState = !gap
      ? 'OK'
      : gap.acceptedByDecisionId
      ? 'ACCEPTED'
      : wrongOrder.has(split.position)
      ? 'WRONG_ORDER'
      : 'MISSING';
    return {
      position: split.position,
      controlCode: split.controlCode,
      punchTimeMs: split.punchTimeMs,
      legMs: split.legMs,
      cumulativeMs: split.cumulativeMs,
      state,
    };
  });

  // Without a course the card order is the run: every punch is a split.
  const splits = course === null ? cardSplits(punches, result.startUsedMs) : courseSplits;

  if (!emptyCard) {
    for (const anomaly of result.anomalies) {
      // A start punch without a start list entry is normal (punching start).
      if (anomaly.code === 'NO_SCHEDULED_START' && result.startUsedMs !== null) continue;
      const gap =
        anomaly.position === undefined
          ? undefined
          : missing.get(anomaly.position) ?? wrongOrder.get(anomaly.position);
      reasons.push({
        code: anomaly.code,
        ...(anomaly.position !== undefined ? { position: anomaly.position } : {}),
        ...(gap ? { controlCode: gap.controlCode } : {}),
      });
    }
  }
  const statusKept = READOUT_PROTECTED_STATUSES.has(input.currentStatus);
  if (statusKept) reasons.push({ code: 'STATUS_KEPT' });

  return {
    evaluatedStatus,
    status: statusKept ? input.currentStatus : evaluatedStatus,
    statusKept,
    course: course
      ? { id: course.id, name: course.name, length: course.length, climb: course.climb }
      : null,
    startMs: result.startUsedMs,
    finishMs: result.finishUsedMs,
    officialTimeMs: result.officialTimeMs,
    splits,
    extraPunches: (course === null ? [] : result.extraPunches).map((punch) => ({
      controlCode: punch.controlCode,
      timeMs: punch.timeMs,
    })),
    reasons,
  };
}

/** Splits in card order, for classes without a course (and ScoreO). */
function cardSplits(
  punches: ReadonlyArray<{ controlCode: number; timeMs: number | null }>,
  startMs: number | null,
): ReadoutSplit[] {
  let previous: number | null = 0;
  return punches.map((punch, index) => {
    const cumulativeMs =
      startMs === null || punch.timeMs === null || punch.timeMs < startMs
        ? null
        : punch.timeMs - startMs;
    const legMs =
      cumulativeMs === null || previous === null || cumulativeMs < previous
        ? null
        : cumulativeMs - previous;
    previous = cumulativeMs;
    return {
      position: index + 1,
      controlCode: punch.controlCode,
      punchTimeMs: punch.timeMs,
      legMs,
      cumulativeMs,
      state: 'OK',
    };
  });
}

// ─── Loading ────────────────────────────────────────────────────────────────

const courseSelect = {
  id: true,
  name: true,
  length: true,
  climb: true,
  courseControls: {
    select: { controlCode: true, sequence: true, type: true, randomOrder: true },
    orderBy: { sequence: 'asc' },
  },
} as const;

function eventRuleset(event: { rulesetId: string | null; rulesetVersion: string | null }): Ruleset {
  if (!event.rulesetId || !event.rulesetVersion) return RECREATIONAL_2026;
  try {
    return getRuleset(event.rulesetId, event.rulesetVersion);
  } catch (cause) {
    logger.warn('Unknown event ruleset; evaluating the readout without federation rules', {
      rulesetId: event.rulesetId,
      rulesetVersion: event.rulesetVersion,
      error: cause instanceof Error ? cause.message : String(cause),
    });
    return RECREATIONAL_2026;
  }
}

function toDecision(row: {
  id: string;
  kind: string;
  payload: Prisma.JsonValue;
  reason: string;
  decidedById: number;
  decidedAt: Date;
}): RefereeDecision | null {
  const payload =
    row.payload && typeof row.payload === 'object' && !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {};
  const base = {
    decisionId: row.id,
    actorId: String(row.decidedById),
    decidedAtMs: row.decidedAt.getTime(),
    reason: row.reason,
  };
  const int = (value: unknown) => (Number.isSafeInteger(value) ? (value as number) : null);
  switch (row.kind) {
    case 'ACCEPT_MISSING_PUNCH': {
      const position = int(payload.position);
      const controlCode = int(payload.controlCode);
      return position === null || controlCode === null
        ? null
        : { ...base, type: 'ACCEPT_MISSING_PUNCH', position, controlCode };
    }
    case 'SET_STATUS':
      return typeof payload.status === 'string'
        ? ({ ...base, type: 'SET_STATUS', status: payload.status } as RefereeDecision)
        : null;
    case 'OVERRIDE_START':
    case 'OVERRIDE_FINISH': {
      const timeMs = int(payload.timeMs);
      return timeMs === null ? null : { ...base, type: row.kind, timeMs };
    }
    default:
      return null;
  }
}

export interface ReadoutContext {
  competitor: {
    id: number;
    classId: number;
    bibNumber: number | null;
    status: ResultStatus;
    startTime: Date | null;
    finishTime: Date | null;
    time: number | null;
  };
  dataSource: EventDataSource | null;
  input: Omit<ReadoutEvaluationInput, 'evidence'>;
}

const CONTEXT_CHUNK = 500;

function chunks<T>(items: readonly T[]): T[][] {
  const result: T[][] = [];
  for (let offset = 0; offset < items.length; offset += CONTEXT_CHUNK) {
    result.push(items.slice(offset, offset + CONTEXT_CHUNK));
  }
  return result;
}

/** Everything needed to evaluate readouts of the given competitors of one event. */
export async function loadReadoutContexts(
  tx: Tx,
  eventId: string,
  competitorIds: readonly number[],
): Promise<Map<number, ReadoutContext>> {
  const contexts = new Map<number, ReadoutContext>();
  const competitors = [];
  for (const ids of chunks(competitorIds)) {
    competitors.push(
      ...(await tx.competitor.findMany({
        where: { id: { in: ids }, class: { eventId } },
        select: {
          id: true,
          classId: true,
          bibNumber: true,
          status: true,
          startTime: true,
          finishTime: true,
          time: true,
        },
      })),
    );
  }
  if (competitors.length === 0) return contexts;

  const event = await tx.event.findUniqueOrThrow({
    where: { id: eventId },
    select: {
      defaultStartMode: true,
      eventFormat: true,
      rulesetId: true,
      rulesetVersion: true,
      timingPrecision: true,
      dataSource: true,
    },
  });
  const aliases = await loadControlAliases(tx, eventId);
  const classes = new Map(
    (
      await tx.class.findMany({
        where: { id: { in: [...new Set(competitors.map((row) => row.classId))] } },
        select: {
          id: true,
          startMode: true,
          course: { select: courseSelect },
          courseVariants: { select: { course: { select: courseSelect } } },
        },
      })
    ).map((row) => [row.id, row]),
  );
  const decisionsOf = new Map<number, RefereeDecision[]>();
  for (const ids of chunks(competitors.map((row) => row.id))) {
    const rows = await tx.resultDecision.findMany({
      where: { eventId, competitorId: { in: ids } },
      orderBy: { decidedAt: 'asc' },
      select: {
        id: true,
        competitorId: true,
        kind: true,
        payload: true,
        reason: true,
        decidedById: true,
        decidedAt: true,
      },
    });
    for (const row of rows) {
      const decision = toDecision(row);
      if (!decision) continue;
      decisionsOf.set(row.competitorId, [...(decisionsOf.get(row.competitorId) ?? []), decision]);
    }
  }

  const ruleset = eventRuleset(event);
  for (const competitor of competitors) {
    const competitorClass = classes.get(competitor.classId);
    if (!competitorClass) continue;
    const { course } = competitorClass;
    contexts.set(competitor.id, {
      competitor,
      dataSource: (event.dataSource ?? null) as EventDataSource | null,
      input: {
        currentStatus: competitor.status,
        scheduledStart: competitor.startTime,
        startMode: toStartModeKind(
          resolveEffectiveStartMode(competitorClass.startMode, event.defaultStartMode),
        ),
        courses: [
          ...(course ? [course] : []),
          ...competitorClass.courseVariants
            .map((variant) => variant.course)
            .filter((variant) => variant.id !== course?.id),
        ],
        scoreFormat: event.eventFormat === 'ScoreO',
        ruleset,
        precision: event.timingPrecision as TimingPrecision,
        decisions: decisionsOf.get(competitor.id) ?? [],
        aliases,
      },
    });
  }
  return contexts;
}

export async function loadReadoutContext(
  tx: Tx,
  eventId: string,
  competitorId: number,
): Promise<ReadoutContext | null> {
  return (await loadReadoutContexts(tx, eventId, [competitorId])).get(competitorId) ?? null;
}

export function parseReadoutEvidence(evidence: Prisma.JsonValue): ReadoutEvidence | null {
  const parsed = readoutEvidenceSchema.safeParse(evidence);
  return parsed.success ? parsed.data : null;
}

// ─── Projection ─────────────────────────────────────────────────────────────

export interface ReadoutProjection {
  evaluation: ReadoutEvaluation;
  /** False when the event's results come from external timing software. */
  written: boolean;
  /** Competitor result before this projection; set when it was written. */
  before: ResultSnapshot | null;
}

/** Competitor result fields a readout writes, stored to undo the readout. */
const resultSnapshotSchema = z.object({
  status: z.string(),
  startTime: z.string().nullable(),
  finishTime: z.string().nullable(),
  time: z.number().int().nullable(),
  splits: z.array(z.object({ controlCode: z.number().int(), time: z.number().int().nullable() })),
});
export type ResultSnapshot = z.infer<typeof resultSnapshotSchema>;

export function parseResultSnapshot(value: Prisma.JsonValue | null): ResultSnapshot | null {
  if (value === null) return null;
  const parsed = resultSnapshotSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

async function takeResultSnapshot(
  tx: Tx,
  competitor: ReadoutContext['competitor'],
): Promise<ResultSnapshot> {
  const splits = await tx.split.findMany({
    where: { competitorId: competitor.id },
    orderBy: { id: 'asc' },
    select: { controlCode: true, time: true },
  });
  return {
    status: competitor.status,
    startTime: competitor.startTime?.toISOString() ?? null,
    finishTime: competitor.finishTime?.toISOString() ?? null,
    time: competitor.time,
    splits,
  };
}

/**
 * Writes the readout result to the competitor: status (unless kept), start,
 * finish, official time (whole seconds) and splits, with protocol entries.
 * Runs inside the command transaction; returns null when the readout cannot
 * be evaluated (no competitor, unreadable evidence).
 */
export async function projectReadoutResult(
  tx: Tx,
  options: { eventId: string; competitorId: number; evidence: Prisma.JsonValue; actorId: number },
): Promise<ReadoutProjection | null> {
  const evidence = parseReadoutEvidence(options.evidence);
  if (!evidence) {
    logger.warn('Readout evidence is not readable; the result was not evaluated', {
      eventId: options.eventId,
      competitorId: options.competitorId,
    });
    return null;
  }
  const context = await loadReadoutContext(tx, options.eventId, options.competitorId);
  if (!context) return null;
  const evaluation = evaluateReadout({ ...context.input, evidence });
  if (!readoutWritesResults(context.dataSource)) {
    evaluation.reasons.push({ code: 'EXTERNAL_RESULTS' });
    return { evaluation, written: false, before: null };
  }

  const { competitor } = context;
  const before = await takeResultSnapshot(tx, competitor);
  const data = {
    startTime: evaluation.startMs === null ? competitor.startTime : new Date(evaluation.startMs),
    finishTime: evaluation.finishMs === null ? null : new Date(evaluation.finishMs),
    time: evaluation.officialTimeMs === null ? null : Math.floor(evaluation.officialTimeMs / 1000),
    status: evaluation.status,
  };
  const changes = detectCompetitorChanges(competitor, data);
  await tx.competitor.update({
    where: { id: competitor.id },
    data: { ...data, updatedAt: new Date() },
  });
  // The readout is the complete record of the run: it replaces earlier splits.
  // Radio punches stay in the punch ledger (their split link is cleared).
  await tx.split.deleteMany({ where: { competitorId: competitor.id } });
  const rows = evaluation.splits.map((split) => ({
    competitorId: competitor.id,
    controlCode: split.controlCode,
    // Missing, wrong-order and accepted positions have no punch time.
    time: split.cumulativeMs === null ? null : Math.floor(split.cumulativeMs / 1000),
  }));
  if (rows.length > 0) await tx.split.createMany({ data: rows });
  if (changes.length > 0) {
    await createCompetitorProtocolEntries(tx, {
      eventId: options.eventId,
      competitorId: competitor.id,
      authorId: options.actorId,
      origin: 'FINISH',
      changes,
    });
  }
  return { evaluation, written: true, before };
}

/** Finest time resolution (ms) that every given time is consistent with. */
function evidencePrecision(times: ReadonlyArray<number | null>): 1 | 10 | 100 | 1000 {
  for (const precision of [1000, 100, 10] as const) {
    if (times.every((time) => time === null || time % precision === 0)) return precision;
  }
  return 1;
}

/**
 * Status a card readout delivered as punches (`source: READOUT` of the punch
 * API) gives the competitor: the same evaluation as a web readout (course,
 * ruleset, decisions), keeping organizer statuses. Null when the competitor
 * cannot be evaluated; the caller then leaves the status alone.
 */
export async function evaluateCardPunches(
  tx: Tx,
  { eventId, competitorId, ...card }: { eventId: string; competitorId: number } & CardPunches,
): Promise<ReadoutEvaluation | null> {
  const context = await loadReadoutContext(tx, eventId, competitorId);
  return context && evaluatePunchesIn(context, eventId, card);
}

export interface CardPunches {
  start: Date | null;
  finish: Date | null;
  punches: ReadonlyArray<{ controlCode: number; punchTime: Date }>;
}

/** `evaluateCardPunches` with a context loaded beforehand. */
export function evaluatePunchesIn(
  context: ReadoutContext,
  eventId: string,
  card: CardPunches,
): ReadoutEvaluation | null {
  const startMs = card.start?.getTime() ?? null;
  const finishMs = card.finish?.getTime() ?? null;
  const controls = card.punches
    .filter((punch) => punch.controlCode > 0)
    .map((punch) => ({ controlCode: punch.controlCode, timeMs: punch.punchTime.getTime() }))
    .sort((a, b) => a.timeMs - b.timeMs);
  const evidence: ReadoutEvidence = {
    start: startMs === null ? null : { timeMs: startMs, ambiguous: false },
    finish: finishMs === null ? null : { timeMs: finishMs, ambiguous: false },
    check: null,
    punches: controls.map((punch) => ({ ...punch, ambiguous: false })),
    truncated: false,
    precisionMs: evidencePrecision([startMs, finishMs, ...controls.map((punch) => punch.timeMs)]),
    rawEvidenceRef: null,
  };
  try {
    return evaluateReadout({ ...context.input, evidence });
  } catch (cause) {
    logger.warn('Card punches could not be evaluated; the status was left unchanged', {
      eventId,
      competitorId: context.competitor.id,
      error: cause instanceof Error ? cause.message : String(cause),
    });
    return null;
  }
}

export const EFFECTIVE_READOUT_STATUSES = ['ASSIGNED', 'DUPLICATE'] as const;

/** The readout that sets the competitor's result now: the latest one not voided. */
export async function findEffectiveReadout(
  tx: Tx,
  eventId: string,
  competitorId: number,
  excludeReadoutId?: string,
): Promise<{ id: string; evidence: Prisma.JsonValue } | null> {
  return tx.cardReadout.findFirst({
    where: {
      eventId,
      competitorId,
      status: { in: [...EFFECTIVE_READOUT_STATUSES] },
      ...(excludeReadoutId === undefined ? {} : { id: { not: excludeReadoutId } }),
    },
    orderBy: [{ readAt: 'desc' }, { createdAt: 'desc' }],
    select: { id: true, evidence: true },
  });
}

/**
 * True when the competitor already has an effective readout that was read
 * after `readAt`. Such a readout owns the result: a readout that arrives late
 * (an offline workstation uploading older reads) is kept as evidence but must
 * not be projected over it, in line with `findEffectiveReadout`.
 */
export async function hasNewerEffectiveReadout(
  tx: Tx,
  eventId: string,
  competitorId: number,
  readAt: Date,
  excludeReadoutId?: string,
): Promise<boolean> {
  const newer = await tx.cardReadout.findFirst({
    where: {
      eventId,
      competitorId,
      status: { in: [...EFFECTIVE_READOUT_STATUSES] },
      readAt: { gt: readAt },
      ...(excludeReadoutId === undefined ? {} : { id: { not: excludeReadoutId } }),
    },
    select: { id: true },
  });
  return newer !== null;
}

/**
 * After the competitor's effective readout was voided: the previous readout
 * sets the result again; without one, the result before the first readout
 * returns. Organizer statuses (NotCompeting, Disqualified, ...) are kept.
 */
export async function restoreAfterVoid(
  tx: Tx,
  options: {
    eventId: string;
    competitorId: number;
    actorId: number;
    /** A readout that is moving away from the competitor and no longer counts. */
    excludeReadoutId?: string;
  },
): Promise<'REPROJECTED' | 'RESTORED' | 'UNCHANGED'> {
  const { eventId, competitorId, actorId, excludeReadoutId } = options;
  const previous = await findEffectiveReadout(tx, eventId, competitorId, excludeReadoutId);
  if (previous) {
    const projection = await projectReadoutResult(tx, {
      eventId,
      competitorId,
      actorId,
      evidence: previous.evidence,
    });
    return projection?.written ? 'REPROJECTED' : 'UNCHANGED';
  }
  const readouts = await tx.cardReadout.findMany({
    where: { eventId, competitorId },
    orderBy: [{ readAt: 'asc' }, { createdAt: 'asc' }],
    select: { resultBefore: true },
  });
  const snapshot =
    readouts.map((row) => parseResultSnapshot(row.resultBefore)).find((value) => value !== null) ??
    null;
  if (!snapshot) return 'UNCHANGED';
  const competitor = await tx.competitor.findFirst({
    where: { id: competitorId, class: { eventId } },
    select: { id: true, status: true, startTime: true, finishTime: true, time: true },
  });
  if (!competitor) return 'UNCHANGED';
  const data = {
    status: READOUT_PROTECTED_STATUSES.has(competitor.status)
      ? competitor.status
      : (snapshot.status as ResultStatus),
    startTime: snapshot.startTime === null ? null : new Date(snapshot.startTime),
    finishTime: snapshot.finishTime === null ? null : new Date(snapshot.finishTime),
    time: snapshot.time,
  };
  const changes = detectCompetitorChanges(competitor, data);
  await tx.competitor.update({
    where: { id: competitorId },
    data: { ...data, updatedAt: new Date() },
  });
  await tx.split.deleteMany({ where: { competitorId } });
  if (snapshot.splits.length > 0) {
    await tx.split.createMany({
      data: snapshot.splits.map((split) => ({ competitorId, ...split })),
    });
  }
  if (changes.length > 0) {
    await createCompetitorProtocolEntries(tx, {
      eventId,
      competitorId,
      authorId: actorId,
      origin: 'FINISH',
      changes,
    });
  }
  return 'RESTORED';
}

/** Re-evaluates the competitor's latest readout, e.g. after a referee decision. */
export async function reprojectLatestReadout(
  tx: Tx,
  options: { eventId: string; competitorId: number; actorId: number },
): Promise<ReadoutProjection | null> {
  const readout = await findEffectiveReadout(tx, options.eventId, options.competitorId);
  if (!readout) return null;
  return projectReadoutResult(tx, { ...options, evidence: readout.evidence });
}

/**
 * Runs a change of courses or control codes and re-evaluates the readouts it
 * concerns. Only competitors whose evaluation differs are written, so a status
 * corrected by hand stays when the change does not affect that run.
 * Returns the written competitors with their class.
 */
export async function reevaluateReadoutsAfter(
  tx: Tx,
  options: { eventId: string; actorId: number },
  change: () => Promise<void>,
): Promise<Map<number, number>> {
  const { eventId } = options;
  const rows = await tx.cardReadout.findMany({
    where: {
      eventId,
      competitorId: { not: null },
      status: { in: [...EFFECTIVE_READOUT_STATUSES] },
    },
    orderBy: [{ readAt: 'desc' }, { createdAt: 'desc' }],
    select: { competitorId: true, evidence: true },
  });
  const readouts = new Map<number, Prisma.JsonValue>();
  for (const row of rows) {
    if (row.competitorId !== null && !readouts.has(row.competitorId)) {
      readouts.set(row.competitorId, row.evidence);
    }
  }
  const outcomes = async () => {
    const contexts = await loadReadoutContexts(tx, eventId, [...readouts.keys()]);
    return new Map(
      [...contexts].flatMap(([id, context]) => {
        const evidence = parseReadoutEvidence(readouts.get(id) ?? null);
        if (!evidence) return [];
        const { evaluatedStatus, startMs, officialTimeMs, splits } = evaluateReadout({
          ...context.input,
          evidence,
        });
        const outcome = JSON.stringify([
          evaluatedStatus,
          startMs,
          officialTimeMs,
          splits.map((split) => [split.controlCode, split.cumulativeMs, split.state]),
        ]);
        return [[id, { outcome, classId: context.competitor.classId }] as const];
      }),
    );
  };

  const before = await outcomes();
  await change();
  const after = await outcomes();
  const written = new Map<number, number>();
  for (const [competitorId, { outcome, classId }] of after) {
    if (before.get(competitorId)?.outcome === outcome) continue;
    const projection = await projectReadoutResult(tx, {
      ...options,
      competitorId,
      evidence: readouts.get(competitorId) ?? null,
    });
    if (projection?.written) written.set(competitorId, classId);
  }
  return written;
}
