import { getCompetitionProfile, validateClassInterval } from '../rules/competitions.js';
import type { CompetitionProfile } from '../rules/competitions.js';
import { isBlocking, type Ruleset, type RuleStrength, type RuleViolation } from '../rules/types.js';
import { compareCodeUnits } from './hash.js';
import {
  classGaps,
  corridorOverloads,
  firstControlClashes,
  sortSlots,
  type GridSlot,
} from './start-grid.js';
import { largestClubSize } from './strategies.js';
import type {
  StartAssignment,
  StartClassConfig,
  StartCompetitor,
  StartListContext,
  StartListState,
  StartListValidation,
  VacantStartSlot,
} from './types.js';

/**
 * Start list validator, independent of how the list was produced (drawn,
 * edited manually, imported or extended by late entries).
 *
 * Strength conventions:
 * - `MANDATORY` with a `ruleKey`: federation rule from the ruleset.
 * - `MANDATORY` without a `ruleKey`: hard data/organizer constraint (missing
 *   or duplicate start, two starts of one class at the same time, window,
 *   blocked slot, fixed start).
 * - `COMPETITION`: competition-level regulation (SŘ profile).
 * - `PREFERENCE`: organizer choice (club separation not required by the
 *   profile, corridor limit exceeded).
 * - `RECOMMENDATION`: good practice that does not block publication: a gap in
 *   the grid of a class, classes starting to one first control at one
 *   instant, and `COMPLIANCE_NOT_CLAIMED` (which also prevents `compliant`).
 */

interface ClassStart {
  time: number;
  competitorId: string | null;
  clubId: string | null;
}

function ruleKeyOf(ruleset: Ruleset, key: string): { ruleKey?: string } {
  return key in ruleset.references ? { ruleKey: key } : {};
}

function formatOffset(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const total = Math.abs(ms);
  const hours = Math.floor(total / 3_600_000);
  const minutes = Math.floor((total % 3_600_000) / 60_000);
  const seconds = Math.floor((total % 60_000) / 1000);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${sign}${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function sortStrings(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareCodeUnits);
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const groupKey = key(item);
    const list = groups.get(groupKey);
    if (list === undefined) {
      groups.set(groupKey, [item]);
    } else {
      list.push(item);
    }
  }
  return groups;
}

export function validateStartList(
  context: StartListContext,
  state: StartListState
): StartListValidation {
  const violations: RuleViolation[] = [];
  const { ruleset, zeroTimeMs } = context;
  const profile: CompetitionProfile | null =
    context.competitionLevel === null ? null : getCompetitionProfile(context.competitionLevel);

  const classes = context.classes
    .slice()
    .sort((left, right) => compareCodeUnits(left.classId, right.classId));
  const corridorIds = new Set(context.corridors.map(corridor => corridor.id));
  const competitors = context.competitors
    .slice()
    .sort((left, right) => compareCodeUnits(left.id, right.id));
  const competitorById = new Map(competitors.map(item => [item.id, item]));
  const assignments = state.assignments
    .slice()
    .sort(
      (left, right) =>
        compareCodeUnits(left.competitorId, right.competitorId) ||
        left.startTimeMs - right.startTimeMs
    );
  const vacancies = state.vacancies.slice();

  validateConfiguration(context, classes, corridorIds, competitors, violations);

  // Integrity of assignments.
  const byCompetitor = groupBy(assignments, item => item.competitorId);
  const duplicates: string[] = [];
  const unknown: string[] = [];
  const mismatched: string[] = [];
  for (const [competitorId, list] of byCompetitor) {
    if (list.length > 1) duplicates.push(competitorId);
    const competitor = competitorById.get(competitorId);
    if (competitor === undefined) {
      unknown.push(competitorId);
    } else if (list.some(item => item.classId !== competitor.classId)) {
      mismatched.push(competitorId);
    }
  }
  if (duplicates.length > 0) {
    violations.push({
      code: 'START_DUPLICATE_ASSIGNMENT',
      strength: 'MANDATORY',
      ...ruleKeyOf(ruleset, 'competitor.singleClass'),
      message: `${duplicates.length} competitor(s) have more than one start time.`,
      subjects: { competitorIds: duplicates },
      suggestion: 'Keep exactly one start time per competitor.',
    });
  }
  if (unknown.length > 0) {
    violations.push({
      code: 'START_UNKNOWN_COMPETITOR',
      strength: 'MANDATORY',
      message: `${unknown.length} start time(s) reference competitors that are not entered.`,
      subjects: { competitorIds: unknown },
      suggestion: 'Remove the start times or restore the entries.',
    });
  }
  if (mismatched.length > 0) {
    violations.push({
      code: 'START_CLASS_MISMATCH',
      strength: 'MANDATORY',
      message: `${mismatched.length} start time(s) are listed under a different class than the entry.`,
      subjects: { competitorIds: mismatched },
      suggestion: 'Regenerate the affected classes or move the start times to the entry class.',
    });
  }

  const missingByClass = groupBy(
    competitors.filter(competitor => !byCompetitor.has(competitor.id)),
    competitor => competitor.classId
  );
  for (const classId of sortStrings(missingByClass.keys())) {
    const missing = missingByClass.get(classId) ?? [];
    violations.push({
      code: 'START_MISSING_START_TIME',
      strength: 'MANDATORY',
      message: `${missing.length} competitor(s) in class ${classId} have no start time.`,
      subjects: { classIds: [classId], competitorIds: missing.map(item => item.id) },
      suggestion: 'Assign a vacant slot (late entry) or regenerate the start list.',
    });
  }

  const beforeZero = assignments.filter(item => item.startTimeMs < zeroTimeMs);
  if (beforeZero.length > 0) {
    violations.push({
      code: 'START_BEFORE_ZERO_TIME',
      strength: 'MANDATORY',
      message: `${beforeZero.length} start time(s) are before the zero time.`,
      subjects: { competitorIds: sortStrings(beforeZero.map(item => item.competitorId)) },
      suggestion: 'Move the starts to or after the zero time, or move the zero time earlier.',
    });
  }

  validateCorridors(
    context,
    assignments,
    vacancies,
    new Map(competitors.map(item => [item.id, item.clubId])),
    violations
  );
  validateFixed(context, byCompetitor, violations);

  const startsByClass = new Map<string, ClassStart[]>();
  for (const assignment of assignments) {
    const list = startsByClass.get(assignment.classId) ?? [];
    list.push({
      time: assignment.startTimeMs,
      competitorId: assignment.competitorId,
      clubId: competitorById.get(assignment.competitorId)?.clubId ?? null,
    });
    startsByClass.set(assignment.classId, list);
  }
  for (const vacancy of vacancies) {
    const list = startsByClass.get(vacancy.classId) ?? [];
    list.push({ time: vacancy.startTimeMs, competitorId: null, clubId: null });
    startsByClass.set(vacancy.classId, list);
  }
  for (const list of startsByClass.values()) {
    list.sort(
      (left, right) =>
        left.time - right.time ||
        compareCodeUnits(left.competitorId ?? '', right.competitorId ?? '')
    );
  }
  const entrantsByClass = groupBy(competitors, competitor => competitor.classId);

  for (const config of classes) {
    const starts = startsByClass.get(config.classId) ?? [];
    const entrants = entrantsByClass.get(config.classId) ?? [];
    validateClass(context, profile, config, starts, entrants, violations);
  }
  validateSharedCourses(context, classes, startsByClass, violations);

  const supportViolations = complianceFindings(context, profile);
  violations.push(...supportViolations);
  const compliant = supportViolations.length === 0 && !violations.some(isBlocking);
  return { violations, compliant };
}

function validateConfiguration(
  context: StartListContext,
  classes: readonly StartClassConfig[],
  corridorIds: ReadonlySet<string>,
  competitors: readonly StartCompetitor[],
  violations: RuleViolation[]
): void {
  const { ruleset } = context;
  for (const config of classes) {
    const problems: string[] = [];
    if (!corridorIds.has(config.corridorId)) {
      problems.push(`unknown corridor ${config.corridorId}`);
    }
    if (!Number.isInteger(config.intervalMs) || config.intervalMs <= 0) {
      problems.push(`interval ${config.intervalMs} ms is not a positive integer`);
    }
    if (problems.length > 0) {
      violations.push({
        code: 'START_INVALID_CONFIG',
        strength: 'MANDATORY',
        message: `Class ${config.classId}: ${problems.join('; ')}.`,
        subjects: { classIds: [config.classId] },
        suggestion: 'Fix the class start configuration before drawing.',
      });
    }
    if (!ruleset.startList.allowedDrawMethods.includes(config.drawMethod)) {
      violations.push({
        code: 'START_DRAW_METHOD_NOT_ALLOWED',
        strength: 'MANDATORY',
        ...ruleKeyOf(ruleset, 'start.drawWithinClass'),
        message: `Class ${config.classId} uses draw method ${config.drawMethod}, which ruleset ${ruleset.id}@${ruleset.version} does not allow.`,
        subjects: { classIds: [config.classId] },
        suggestion: `Use one of: ${ruleset.startList.allowedDrawMethods.join(', ')}.`,
      });
    }
  }
  const known = new Set(classes.map(item => item.classId));
  const orphanClasses = sortStrings(
    competitors.filter(item => !known.has(item.classId)).map(item => item.classId)
  );
  for (const classId of orphanClasses) {
    violations.push({
      code: 'START_INVALID_CONFIG',
      strength: 'MANDATORY',
      message: `Competitors are entered in class ${classId}, which has no start configuration.`,
      subjects: {
        classIds: [classId],
        competitorIds: competitors.filter(item => item.classId === classId).map(item => item.id),
      },
      suggestion: 'Add a start configuration (corridor, interval) for the class.',
    });
  }
}

function validateCorridors(
  context: StartListContext,
  assignments: readonly StartAssignment[],
  vacancies: readonly VacantStartSlot[],
  clubOf: ReadonlyMap<string, string | null>,
  violations: RuleViolation[]
): void {
  // Reserved vacant slots count as starts of their class.
  const slots: GridSlot[] = [
    ...assignments.map(assignment => ({
      classId: assignment.classId,
      corridorId: assignment.corridorId,
      startTimeMs: assignment.startTimeMs,
      competitorId: assignment.competitorId,
      clubId: clubOf.get(assignment.competitorId) ?? null,
    })),
    ...vacancies.map(vacancy => ({
      classId: vacancy.classId,
      corridorId: vacancy.corridorId,
      startTimeMs: vacancy.startTimeMs,
      competitorId: null,
      clubId: null,
    })),
  ];
  validateStartGrid(context, slots, violations);

  const blockedHits = new Map<string, string[]>();
  for (const blocked of context.blockedSlots ?? []) {
    for (const assignment of assignments) {
      if (
        assignment.corridorId === blocked.corridorId &&
        assignment.startTimeMs >= blocked.fromMs &&
        assignment.startTimeMs < blocked.toMs
      ) {
        const list = blockedHits.get(blocked.corridorId) ?? [];
        list.push(assignment.competitorId);
        blockedHits.set(blocked.corridorId, list);
      }
    }
  }
  for (const corridorId of sortStrings(blockedHits.keys())) {
    violations.push({
      code: 'START_IN_BLOCKED_SLOT',
      strength: 'MANDATORY',
      message: `Starts fall into a blocked time range of corridor ${corridorId}.`,
      subjects: {
        corridorIds: [corridorId],
        competitorIds: sortStrings(blockedHits.get(corridorId) ?? []),
      },
      suggestion: 'Move the starts out of the blocked range.',
    });
  }
}

function offsetOf(context: StartListContext, timeMs: number): string {
  return formatOffset(timeMs - context.zeroTimeMs);
}

/** Findings that compare starts with each other: load, first control, gaps. */
function validateStartGrid(
  context: StartListContext,
  slots: readonly GridSlot[],
  violations: RuleViolation[]
): void {
  const ordered = sortSlots(slots);

  // One class never starts two competitors (or a competitor and a reserved
  // slot) at the same instant; several classes may share one.
  const sameTime = new Map<string, GridSlot[]>();
  for (const slot of ordered) {
    const key = `${slot.classId}\u0000${slot.startTimeMs}`;
    sameTime.set(key, [...(sameTime.get(key) ?? []), slot]);
  }
  const doubled = [...sameTime.values()].filter(list => list.length > 1);
  for (const classId of sortStrings(doubled.map(list => list[0]?.classId ?? ''))) {
    const lists = doubled.filter(list => list[0]?.classId === classId);
    const first = lists[0]?.[0];
    violations.push({
      code: 'START_SAME_TIME_IN_CLASS',
      strength: 'MANDATORY',
      message: `Class ${classId}: ${lists.length} start time(s) are used more than once, the first at ${first === undefined ? '' : offsetOf(context, first.startTimeMs)}.`,
      subjects: {
        classIds: [classId],
        corridorIds: sortStrings(lists.flatMap(list => list.map(slot => slot.corridorId))),
        competitorIds: sortStrings(
          lists.flatMap(list =>
            list.flatMap(slot => (slot.competitorId === null ? [] : [slot.competitorId]))
          )
        ),
      },
      suggestion: 'Move one of the starts to a free slot of the class.',
    });
  }

  // Corridor limit chosen by the organizer.
  const overloads = corridorOverloads(ordered, context.corridors);
  for (const corridorId of sortStrings(overloads.map(item => item.corridorId))) {
    const own = overloads.filter(item => item.corridorId === corridorId);
    const worst = own.reduce((max, item) => (item.slots.length > max.slots.length ? item : max));
    violations.push({
      code: 'START_CORRIDOR_OVERLOADED',
      strength: 'PREFERENCE',
      message: `Corridor ${corridorId}: ${own.length} start interval(s) exceed the limit of ${worst.limit}; the most is ${worst.slots.length} at ${offsetOf(context, worst.startTimeMs)}.`,
      subjects: {
        corridorIds: [corridorId],
        classIds: sortStrings(own.flatMap(item => item.slots.map(slot => slot.classId))),
        competitorIds: sortStrings(
          own.flatMap(item =>
            item.slots.flatMap(slot => (slot.competitorId === null ? [] : [slot.competitorId]))
          )
        ),
      },
      suggestion:
        'Raise the corridor limit, move a class to another corridor or start it at another time.',
    });
  }

  // Classes starting to one first control at one instant of one physical start.
  const clashes = firstControlClashes(ordered, context.corridors, context.classes);
  const clashGroups = new Map<string, typeof clashes>();
  for (const clash of clashes) {
    const key = clash.classIds.join('\u0000');
    clashGroups.set(key, [...(clashGroups.get(key) ?? []), clash]);
  }
  for (const group of clashGroups.values()) {
    const first = group[0];
    if (first === undefined) continue;
    violations.push({
      code: 'START_SAME_FIRST_CONTROL',
      strength: 'RECOMMENDATION',
      message: `Classes ${first.classIds.join(', ')} start to the same first control in ${group.length} start interval(s), the first at ${offsetOf(context, first.startTimeMs)}.`,
      subjects: {
        classIds: first.classIds,
        corridorIds: sortStrings(group.flatMap(item => item.slots.map(slot => slot.corridorId))),
        competitorIds: sortStrings(
          group.flatMap(item =>
            item.slots.flatMap(slot => (slot.competitorId === null ? [] : [slot.competitorId]))
          )
        ),
      },
      suggestion:
        'Start the classes at different times so they do not follow each other to one control.',
    });
  }

  // Missing intervals inside the start grid of a class.
  const gaps = classGaps(ordered, context.classes);
  for (const classId of sortStrings(gaps.map(item => item.classId))) {
    const own = gaps.filter(item => item.classId === classId);
    const first = own[0];
    if (first === undefined) continue;
    violations.push({
      code: 'START_CLASS_GAP',
      strength: 'RECOMMENDATION',
      message: `Class ${classId}: ${own.reduce((sum, item) => sum + item.missing, 0)} start interval(s) are missing in ${own.length} gap(s), the first after ${offsetOf(context, first.fromMs)}.`,
      subjects: { classIds: [classId] },
      suggestion: 'Close the gap by moving the following starts or reserve the slots as vacant.',
    });
  }
}

function validateFixed(
  context: StartListContext,
  byCompetitor: ReadonlyMap<string, StartAssignment[]>,
  violations: RuleViolation[]
): void {
  const changed: string[] = [];
  for (const fixed of context.fixedAssignments ?? []) {
    const list = byCompetitor.get(fixed.competitorId) ?? [];
    if (list.length === 0 || list.some(item => item.startTimeMs !== fixed.startTimeMs)) {
      changed.push(fixed.competitorId);
    }
  }
  if (changed.length > 0) {
    violations.push({
      code: 'START_FIXED_CHANGED',
      strength: 'MANDATORY',
      message: `${changed.length} fixed start time(s) were changed or removed.`,
      subjects: { competitorIds: sortStrings(changed) },
      suggestion: 'Restore the fixed start times or release them explicitly.',
    });
  }
}

function validateClass(
  context: StartListContext,
  profile: CompetitionProfile | null,
  config: StartClassConfig,
  starts: readonly ClassStart[],
  entrants: readonly StartCompetitor[],
  violations: RuleViolation[]
): void {
  const { ruleset, zeroTimeMs } = context;
  const classSubject = { classIds: [config.classId] };
  const validInterval = Number.isInteger(config.intervalMs) && config.intervalMs > 0;
  const first = starts[0];

  // CZ 10.1 (`start.equalInterval`): one interval per class; vacant gaps are whole multiples.
  if (ruleset.startList.equalIntervalWithinClass && validInterval && first !== undefined) {
    const offGrid = starts.filter(start => (start.time - first.time) % config.intervalMs !== 0);
    if (offGrid.length > 0) {
      violations.push({
        code: 'START_UNEQUAL_INTERVAL',
        strength: 'MANDATORY',
        ...ruleKeyOf(ruleset, 'start.equalInterval'),
        message: `Class ${config.classId}: ${offGrid.length} start(s) are not on the ${config.intervalMs / 1000} s interval grid.`,
        subjects: {
          ...classSubject,
          competitorIds: sortStrings(
            offGrid.flatMap(start => (start.competitorId === null ? [] : [start.competitorId]))
          ),
        },
        suggestion: 'Align the starts to the class interval or regenerate the class.',
      });
    }
  }

  // SŘ minimum interval for the competition level.
  if (context.competitionLevel !== null && validInterval && entrants.length > 0) {
    violations.push(
      ...validateClassInterval(
        context.competitionLevel,
        context.discipline,
        config.classId,
        entrants.length,
        config.intervalMs / 1000
      )
    );
  }

  // Organizer window.
  const windowFrom =
    config.windowFromOffsetMs === undefined || config.windowFromOffsetMs === null
      ? null
      : zeroTimeMs + config.windowFromOffsetMs;
  const windowTo =
    config.windowToOffsetMs === undefined || config.windowToOffsetMs === null
      ? null
      : zeroTimeMs + config.windowToOffsetMs;
  const outside = starts.filter(
    start =>
      (windowFrom !== null && start.time < windowFrom) ||
      (windowTo !== null && start.time > windowTo)
  );
  if (outside.length > 0) {
    let capacityNote = '';
    if (windowFrom !== null && windowTo !== null && validInterval) {
      const capacity =
        windowTo >= windowFrom ? Math.floor((windowTo - windowFrom) / config.intervalMs) + 1 : 0;
      const neededMs = (starts.length - 1) * config.intervalMs;
      capacityNote = ` The window fits ${capacity} start(s) at ${config.intervalMs / 1000} s but ${starts.length} are needed (span ${formatOffset(neededMs)}).`;
    }
    violations.push({
      code: 'START_OUTSIDE_WINDOW',
      strength: 'MANDATORY',
      message: `Class ${config.classId}: ${outside.length} start(s) are outside the allowed window.${capacityNote}`,
      subjects: {
        ...classSubject,
        competitorIds: sortStrings(
          outside.flatMap(start => (start.competitorId === null ? [] : [start.competitorId]))
        ),
      },
      suggestion:
        'Widen the start window, shorten the interval (if the competition allows), reduce vacant slots or move the class to another corridor.',
    });
  }

  // SŘ II.1.5 / IV.2.4 club separation: consecutive competitors in the class
  // order (vacant slots ignored) must come from different clubs.
  const requirement = profile?.clubSeparation ?? 'NONE';
  const strength: RuleStrength | null =
    requirement === 'NO_CONSECUTIVE_SAME_CLUB'
      ? 'COMPETITION'
      : config.drawMethod === 'RANDOM'
        ? null
        : 'PREFERENCE';
  if (strength !== null) {
    const ordered = starts.filter(start => start.competitorId !== null);
    const involved = new Set<string>();
    const clubs = new Set<string>();
    let pairs = 0;
    for (let index = 0; index + 1 < ordered.length; index += 1) {
      const left = ordered[index];
      const right = ordered[index + 1];
      if (
        left?.clubId !== null &&
        left?.clubId !== undefined &&
        left.clubId === right?.clubId &&
        left.competitorId !== null &&
        right.competitorId !== null
      ) {
        pairs += 1;
        involved.add(left.competitorId);
        involved.add(right.competitorId);
        clubs.add(left.clubId);
      }
    }
    if (pairs > 0) {
      const classMembers = entrants.length > 0 ? entrants : [];
      const largest = largestClubSize(classMembers);
      const limit = Math.ceil(classMembers.length / 2);
      const reference =
        requirement === 'NO_CONSECUTIVE_SAME_CLUB' && profile?.clubSeparationReference
          ? ` (${profile.clubSeparationReference.document} ${profile.clubSeparationReference.article})`
          : '';
      violations.push({
        code: 'START_CLUB_ADJACENT',
        strength,
        message: `Class ${config.classId}: ${pairs} pair(s) of clubmates start consecutively${reference}.`,
        subjects: {
          ...classSubject,
          clubIds: sortStrings(clubs),
          competitorIds: sortStrings(involved),
        },
        suggestion:
          largest > limit
            ? `One club has ${largest} of ${classMembers.length} competitors; at most ${limit} can be fully separated. Split the class or accept the remaining pairs.`
            : 'Redraw with RANDOM_CLUB_SEPARATION or swap the competitor drawn after the pair between them.',
      });
    }
  }
}

function validateSharedCourses(
  context: StartListContext,
  classes: readonly StartClassConfig[],
  startsByClass: ReadonlyMap<string, readonly ClassStart[]>,
  violations: RuleViolation[]
): void {
  const multiple = context.ruleset.startList.sharedCourseGapIntervalMultiple;
  if (multiple <= 0) {
    return;
  }
  // CZ 10.2 (`start.sharedCourseGap`). Interpretation: for two classes on the
  // same course the gap between the last start of the earlier class and the
  // first start of the later class must be ≥ multiple × max(intervals). The
  // rule refers to the course, so it applies regardless of corridor; ranges
  // include vacant slots. Overlapping ranges always violate.
  const ranges = classes
    .filter(config => config.courseId !== null)
    .flatMap(config => {
      const starts = startsByClass.get(config.classId) ?? [];
      const first = starts[0];
      const last = starts[starts.length - 1];
      return first === undefined || last === undefined
        ? []
        : [{ config, first: first.time, last: last.time }];
    });
  for (let leftIndex = 0; leftIndex < ranges.length; leftIndex += 1) {
    for (let rightIndex = leftIndex + 1; rightIndex < ranges.length; rightIndex += 1) {
      const a = ranges[leftIndex];
      const b = ranges[rightIndex];
      if (a === undefined || b === undefined || a.config.courseId !== b.config.courseId) {
        continue;
      }
      const [earlier, later] = a.first <= b.first ? [a, b] : [b, a];
      const required = multiple * Math.max(a.config.intervalMs, b.config.intervalMs);
      const gap = later.first - earlier.last;
      if (gap < required) {
        violations.push({
          code: 'START_SHARED_COURSE_GAP',
          strength: 'MANDATORY',
          ...ruleKeyOf(context.ruleset, 'start.sharedCourseGap'),
          message: `Classes ${earlier.config.classId} and ${later.config.classId} share course ${a.config.courseId ?? ''}; the gap is ${gap / 1000} s but at least ${required / 1000} s is required.`,
          subjects: {
            classIds: [earlier.config.classId, later.config.classId],
            courseIds: [a.config.courseId ?? ''],
          },
          suggestion: `Start ${later.config.classId} at least ${formatOffset(earlier.last + required - context.zeroTimeMs)} after zero time, or move it before ${earlier.config.classId}.`,
        });
      }
    }
  }
}

function complianceFindings(
  context: StartListContext,
  profile: CompetitionProfile | null
): RuleViolation[] {
  const findings: RuleViolation[] = [];
  const { ruleset } = context;
  if (ruleset.support !== 'SUPPORTED') {
    findings.push({
      code: 'COMPLIANCE_NOT_CLAIMED',
      strength: 'RECOMMENDATION',
      message:
        `Ruleset ${ruleset.id}@${ruleset.version} is ${ruleset.support === 'PARTIAL' ? 'only partially' : 'not'} supported; OFeed does not claim compliance. ${ruleset.limitations.join(' ')}`.trim(),
      subjects: { rulesetIds: [`${ruleset.id}@${ruleset.version}`] },
      suggestion: 'Have the start list checked by the referee against the full rules.',
    });
  }
  if (profile !== null && !profile.supported) {
    findings.push({
      code: 'COMPLIANCE_NOT_CLAIMED',
      strength: 'RECOMMENDATION',
      message:
        `Competition level ${profile.level} is not supported by the drawing engine. ${profile.notes.join(' ')}`.trim(),
      subjects: { competitionLevels: [profile.level] },
      suggestion: 'Import the official start list or have it verified by the referee.',
    });
  }
  return findings;
}
