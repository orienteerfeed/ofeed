import { isBlocking, type RuleViolation } from '../rules/types.js';
import { canonicalJson } from './hash.js';
import type {
  StartAssignment,
  StartCompetitor,
  StartListContext,
  StartListState,
  StartListValidation,
  VacantStartSlot,
} from './types.js';
import { validateStartList } from './validator.js';

/**
 * Late entry insertion without redrawing anybody else.
 *
 * Candidates, in order:
 * 1. the class's vacant slots, earliest first;
 * 2. appended slots after the last start of the class at the class interval
 *    (at most `MAX_APPEND_CANDIDATES`), skipping blocked instants.
 * The first candidate that introduces no new blocking violation and no new
 * corridor overload or shared first control is taken (so a vacancy next to a
 * clubmate is skipped when the profile requires club separation). When every
 * candidate adds such a warning, the first one without a blocking violation is
 * taken. Existing assignments are never moved.
 */

export const MAX_APPEND_CANDIDATES = 64;

export interface LateEntryInput {
  /** Context of the current list; the late competitor may or may not be included yet. */
  context: StartListContext;
  state: StartListState;
  competitor: StartCompetitor;
}

export type LateEntryResult =
  | {
      ok: true;
      assignment: StartAssignment;
      /** The vacancy consumed, or null when the start was appended. */
      usedVacancy: VacantStartSlot | null;
      state: StartListState;
      context: StartListContext;
      validation: StartListValidation;
    }
  | { ok: false; violations: RuleViolation[] };

/** Groups violations by code and subjects other than competitor ids. */
function violationGroupKey(violation: RuleViolation): string {
  const { competitorIds: _ignored, ...rest } = violation.subjects ?? {};
  return canonicalJson([violation.code, rest]);
}

/**
 * Blocking violations not present before. A grouped violation whose competitor
 * list only shrank (e.g. fewer missing start times) is not new.
 */
function introducedViolations(
  baseline: readonly RuleViolation[],
  current: readonly RuleViolation[]
): RuleViolation[] {
  const before = new Map<string, Set<string>>();
  for (const violation of baseline.filter(isBlocking)) {
    const key = violationGroupKey(violation);
    const ids = before.get(key) ?? new Set<string>();
    for (const id of violation.subjects?.competitorIds ?? []) ids.add(id);
    before.set(key, ids);
  }
  return current.filter(violation => {
    if (!isBlocking(violation)) return false;
    const known = before.get(violationGroupKey(violation));
    if (known === undefined) return true;
    return (violation.subjects?.competitorIds ?? []).some(id => !known.has(id));
  });
}

/** Warnings a late entry should not add when another slot avoids them. */
const AVOIDED_WARNINGS: ReadonlySet<string> = new Set([
  'START_CORRIDOR_OVERLOADED',
  'START_SAME_FIRST_CONTROL',
]);

function introducedWarnings(
  baseline: readonly RuleViolation[],
  current: readonly RuleViolation[]
): RuleViolation[] {
  const before = new Map<string, Set<string>>();
  for (const violation of baseline.filter(item => AVOIDED_WARNINGS.has(item.code))) {
    const ids = before.get(violationGroupKey(violation)) ?? new Set<string>();
    for (const id of violation.subjects?.competitorIds ?? []) ids.add(id);
    before.set(violationGroupKey(violation), ids);
  }
  return current.filter(violation => {
    if (!AVOIDED_WARNINGS.has(violation.code)) return false;
    const known = before.get(violationGroupKey(violation));
    if (known === undefined) return true;
    return (violation.subjects?.competitorIds ?? []).some(id => !known.has(id));
  });
}

export function insertLateEntry(input: LateEntryInput): LateEntryResult {
  const { competitor, state } = input;
  const config = input.context.classes.find(item => item.classId === competitor.classId);
  if (config === undefined || !Number.isInteger(config.intervalMs) || config.intervalMs <= 0) {
    return {
      ok: false,
      violations: [
        {
          code: 'START_INVALID_CONFIG',
          strength: 'MANDATORY',
          message: `Class ${competitor.classId} has no valid start configuration.`,
          subjects: { classIds: [competitor.classId], competitorIds: [competitor.id] },
          suggestion: 'Configure the class corridor and interval first.',
        },
      ],
    };
  }
  if (state.assignments.some(item => item.competitorId === competitor.id)) {
    return {
      ok: false,
      violations: [
        {
          code: 'START_DUPLICATE_ASSIGNMENT',
          strength: 'MANDATORY',
          message: `Competitor ${competitor.id} already has a start time.`,
          subjects: { competitorIds: [competitor.id] },
          suggestion: 'Edit the existing start time instead of adding a late entry.',
        },
      ],
    };
  }

  const context: StartListContext = {
    ...input.context,
    competitors: [
      ...input.context.competitors.filter(item => item.id !== competitor.id),
      competitor,
    ],
  };
  const baseline = validateStartList(context, state).violations;

  const classVacancies = state.vacancies
    .filter(item => item.classId === config.classId)
    .slice()
    .sort((left, right) => left.startTimeMs - right.startTimeMs);
  const blocked = (input.context.blockedSlots ?? []).filter(
    item => item.corridorId === config.corridorId
  );

  const candidates: { time: number; vacancy: VacantStartSlot | null }[] = classVacancies.map(
    vacancy => ({ time: vacancy.startTimeMs, vacancy })
  );
  const classTimes = [
    ...state.assignments.filter(item => item.classId === config.classId),
    ...classVacancies,
  ].map(item => item.startTimeMs);
  const lastClassStart = classTimes.length > 0 ? Math.max(...classTimes) : null;
  let appendTime =
    lastClassStart !== null
      ? lastClassStart + config.intervalMs
      : context.zeroTimeMs + (config.firstStartOffsetMs ?? config.windowFromOffsetMs ?? 0);
  for (let attempt = 0; attempt < MAX_APPEND_CANDIDATES; attempt += 1) {
    const time = appendTime;
    appendTime += config.intervalMs;
    if (blocked.some(range => time >= range.fromMs && time < range.toMs)) {
      continue;
    }
    candidates.push({ time, vacancy: null });
  }

  let firstRejection: RuleViolation[] | null = null;
  let fallback: Extract<LateEntryResult, { ok: true }> | null = null;
  for (const candidate of candidates) {
    const assignment: StartAssignment = {
      competitorId: competitor.id,
      classId: config.classId,
      corridorId: config.corridorId,
      startTimeMs: candidate.time,
    };
    const nextState: StartListState = {
      assignments: [...state.assignments, assignment],
      vacancies:
        candidate.vacancy === null
          ? state.vacancies
          : state.vacancies.filter(item => item !== candidate.vacancy),
    };
    const validation = validateStartList(context, nextState);
    const introduced = introducedViolations(baseline, validation.violations);
    if (introduced.length === 0) {
      const result: Extract<LateEntryResult, { ok: true }> = {
        ok: true,
        assignment,
        usedVacancy: candidate.vacancy,
        state: nextState,
        context,
        validation,
      };
      if (introducedWarnings(baseline, validation.violations).length === 0) return result;
      fallback ??= result;
      continue;
    }
    firstRejection ??= introduced;
  }
  if (fallback !== null) return fallback;

  return {
    ok: false,
    violations: [
      {
        code: 'START_LATE_ENTRY_NO_SLOT',
        strength: 'MANDATORY',
        message: `No vacant or appended slot of class ${config.classId} can take competitor ${competitor.id} without breaking a constraint.`,
        subjects: { classIds: [config.classId], competitorIds: [competitor.id] },
        suggestion:
          'Reserve more vacant slots, widen the class window or assign a start time manually.',
      },
      ...(firstRejection ?? []),
    ],
  };
}
