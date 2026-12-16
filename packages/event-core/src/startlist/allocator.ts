import type { RuleViolation } from '../rules/types.js';
import { compareCodeUnits } from './hash.js';
import { corridorLimit, startKeyOf } from './start-grid.js';
import type {
  BlockedStartSlot,
  FixedStartAssignment,
  StartAssignment,
  StartClassConfig,
  StartCompetitor,
  StartCorridor,
  StartDefinition,
  VacantStartSlot,
} from './types.js';

/**
 * Start slot allocator: turns drawn class orders into start times.
 *
 * Corridor model:
 * - A corridor takes any number of starts in one start interval (one
 *   instant) unless it has `maxPerStart`; classes then start side by side.
 *   Classes on a corridor with a limit interleave or follow each other.
 * - Classes with `firstStartOffsetMs` set are placed exactly there first and
 *   are not moved (conflicts are left to the validator).
 * - Remaining classes are auto-placed one by one in a deterministic order
 *   (`classOrder` first, then longer course, more competitors, classId) at the
 *   earliest instant at or after the zero time, the beginning of their start
 *   and their window that has no conflict. Conflicts are: the corridor limit,
 *   another class starting to the same first control at the same instant and
 *   physical start, blocked slots, and the shared-course gap (CZ 10.2, ruleset
 *   key `start.sharedCourseGap`) against every class with the same course in
 *   any corridor. Reserved vacant slots take part in all of these.
 * - Auto-placed first starts are aligned to `autoPlacementGranularityMs`
 *   (default one minute) relative to zero time, or to the start-interval grid
 *   of the class's own fixed assignments when it has any.
 *
 * Window overflows are not repaired here: the class is placed best effort and
 * the validator reports `START_OUTSIDE_WINDOW` with a suggestion.
 */

export const DEFAULT_AUTO_PLACEMENT_GRANULARITY_MS = 60_000;
/** Hard bound on candidate positions examined per auto-placed class. */
export const MAX_PLACEMENT_ITERATIONS = 10_000;

export interface AllocatorClassInput {
  config: StartClassConfig;
  /** Drawn order. Competitors with a fixed assignment are skipped here. */
  order: readonly StartCompetitor[];
}

export interface AllocatorInput {
  zeroTimeMs: number;
  corridors: readonly StartCorridor[];
  /** Physical starts; a class never starts before the beginning of its start. */
  starts?: readonly StartDefinition[];
  classes: readonly AllocatorClassInput[];
  /** All competitors; used to resolve the class of fixed assignments. */
  competitors: readonly StartCompetitor[];
  fixedAssignments?: readonly FixedStartAssignment[];
  blockedSlots?: readonly BlockedStartSlot[];
  /** Multiple of the longer interval kept free between classes on one course (CZ 10.2). */
  sharedCourseGapIntervalMultiple: number;
  /** Class ids placed first, in this order; others follow the default order. */
  classOrder?: readonly string[];
  autoPlacementGranularityMs?: number;
  /** When set, bib numbers are assigned in start-time order starting here. */
  firstBibNumber?: number | null;
}

export interface AllocationResult {
  assignments: StartAssignment[];
  vacancies: VacantStartSlot[];
  /** Problems only the allocator can see (e.g. placement search exhausted). */
  findings: RuleViolation[];
}

interface PlacedBlock {
  classId: string;
  courseId: string | null;
  corridorId: string;
  intervalMs: number;
  first: number;
  last: number;
}

interface TimeRange {
  from: number;
  to: number;
}

type SlotKind = 'VACANT' | 'COMPETITOR';

interface Slot {
  time: number;
  kind: SlotKind;
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

function nonNegativeCount(value: number | undefined): number {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : 0;
}

/**
 * Lays out the slot sequence of a class starting at `first`: vacancies
 * before, drawn competitors, vacancies after. Instants already taken by the
 * class's own fixed assignments are skipped (they are part of the grid).
 */
function layoutSlots(
  first: number,
  intervalMs: number,
  before: number,
  competitorCount: number,
  after: number,
  ownFixedTimes: ReadonlySet<number>
): Slot[] {
  const total = before + competitorCount + after;
  const slots: Slot[] = [];
  const bound = total + ownFixedTimes.size + 1;
  for (let index = 0; index < bound && slots.length < total; index += 1) {
    const time = first + index * intervalMs;
    if (ownFixedTimes.has(time)) {
      continue;
    }
    const position = slots.length;
    const kind: SlotKind =
      position < before || position >= before + competitorCount ? 'VACANT' : 'COMPETITOR';
    slots.push({ time, kind });
  }
  return slots;
}

function compareClassesForAutoPlacement(
  left: AllocatorClassInput,
  right: AllocatorClassInput,
  orderIndex: ReadonlyMap<string, number>
): number {
  const leftIndex = orderIndex.get(left.config.classId) ?? Number.MAX_SAFE_INTEGER;
  const rightIndex = orderIndex.get(right.config.classId) ?? Number.MAX_SAFE_INTEGER;
  if (leftIndex !== rightIndex) {
    return leftIndex - rightIndex;
  }
  const leftLength = left.config.courseLengthM ?? -1;
  const rightLength = right.config.courseLengthM ?? -1;
  if (leftLength !== rightLength) {
    return rightLength - leftLength;
  }
  if (left.order.length !== right.order.length) {
    return right.order.length - left.order.length;
  }
  return compareCodeUnits(left.config.classId, right.config.classId);
}

export function allocateStartSlots(input: AllocatorInput): AllocationResult {
  const findings: RuleViolation[] = [];
  const assignments: StartAssignment[] = [];
  const vacancies: VacantStartSlot[] = [];
  const placed: PlacedBlock[] = [];
  const granularity = isPositiveInteger(input.autoPlacementGranularityMs ?? 0)
    ? (input.autoPlacementGranularityMs ?? DEFAULT_AUTO_PLACEMENT_GRANULARITY_MS)
    : DEFAULT_AUTO_PLACEMENT_GRANULARITY_MS;
  const gapMultiple = Math.max(0, input.sharedCourseGapIntervalMultiple);

  const classes = input.classes
    .slice()
    .sort((left, right) => compareCodeUnits(left.config.classId, right.config.classId));
  const configByClass = new Map(classes.map(item => [item.config.classId, item.config]));
  const competitorById = new Map(input.competitors.map(item => [item.id, item]));

  // Fixed assignments are kept verbatim (first entry per competitor wins).
  const fixedByClass = new Map<string, { competitor: StartCompetitor; time: number }[]>();
  const fixedCompetitorIds = new Set<string>();
  const sortedFixed = (input.fixedAssignments ?? [])
    .slice()
    .sort(
      (left, right) =>
        compareCodeUnits(left.competitorId, right.competitorId) ||
        left.startTimeMs - right.startTimeMs
    );
  for (const fixed of sortedFixed) {
    if (fixedCompetitorIds.has(fixed.competitorId)) {
      continue;
    }
    const competitor = competitorById.get(fixed.competitorId);
    if (competitor === undefined) {
      findings.push({
        code: 'START_FIXED_UNKNOWN_COMPETITOR',
        strength: 'MANDATORY',
        message: `Fixed start time references unknown competitor ${fixed.competitorId}.`,
        subjects: { competitorIds: [fixed.competitorId] },
        suggestion: 'Remove the fixed assignment or add the competitor.',
      });
      continue;
    }
    const config = configByClass.get(competitor.classId);
    if (config === undefined) {
      continue;
    }
    fixedCompetitorIds.add(competitor.id);
    const list = fixedByClass.get(config.classId) ?? [];
    list.push({ competitor, time: fixed.startTimeMs });
    fixedByClass.set(config.classId, list);
    assignments.push({
      competitorId: competitor.id,
      classId: config.classId,
      corridorId: config.corridorId,
      startTimeMs: fixed.startTimeMs,
    });
  }

  const blockedByCorridor = new Map<string, TimeRange[]>();
  for (const blocked of input.blockedSlots ?? []) {
    if (blocked.toMs <= blocked.fromMs) {
      continue;
    }
    const list = blockedByCorridor.get(blocked.corridorId) ?? [];
    list.push({ from: blocked.fromMs, to: blocked.toMs });
    blockedByCorridor.set(blocked.corridorId, list);
  }
  // What is already placed, by instant: the corridor load (limit) and the
  // classes heading to one first control at one physical start.
  const corridorById = new Map(input.corridors.map(corridor => [corridor.id, corridor]));
  const startById = new Map((input.starts ?? []).map(start => [start.id, start]));
  const load = new Map<string, number>();
  const controlClasses = new Map<string, Set<string>>();
  const loadKey = (corridorId: string, time: number): string => `${corridorId}\u0000${time}`;
  const controlKey = (config: StartClassConfig, time: number): string | null => {
    if (config.firstControl === undefined || config.firstControl === null) return null;
    const start = startKeyOf(corridorById.get(config.corridorId));
    return `${start}\u0000${time}\u0000${config.firstControl}`;
  };
  const register = (config: StartClassConfig, time: number): void => {
    const key = loadKey(config.corridorId, time);
    load.set(key, (load.get(key) ?? 0) + 1);
    const control = controlKey(config, time);
    if (control !== null) {
      const classIds = controlClasses.get(control) ?? new Set<string>();
      classIds.add(config.classId);
      controlClasses.set(control, classIds);
    }
  };
  for (const [classId, list] of fixedByClass) {
    const config = configByClass.get(classId);
    if (config === undefined) continue;
    for (const item of list) register(config, item.time);
  }

  const place = (item: AllocatorClassInput, first: number): void => {
    const { config } = item;
    const ownFixed = fixedByClass.get(config.classId) ?? [];
    const ownFixedTimes = new Set(ownFixed.map(entry => entry.time));
    const drawn = item.order.filter(competitor => !fixedCompetitorIds.has(competitor.id));
    const slots = layoutSlots(
      first,
      config.intervalMs,
      nonNegativeCount(config.vacantSlotsBefore),
      drawn.length,
      nonNegativeCount(config.vacantSlotsAfter),
      ownFixedTimes
    );
    let next = 0;
    for (const slot of slots) {
      register(config, slot.time);
      if (slot.kind === 'VACANT') {
        vacancies.push({
          classId: config.classId,
          corridorId: config.corridorId,
          startTimeMs: slot.time,
        });
        continue;
      }
      const competitor = drawn[next];
      next += 1;
      if (competitor !== undefined) {
        assignments.push({
          competitorId: competitor.id,
          classId: config.classId,
          corridorId: config.corridorId,
          startTimeMs: slot.time,
        });
      }
    }
    const times = [...slots.map(slot => slot.time), ...ownFixedTimes];
    if (times.length > 0) {
      placed.push({
        classId: config.classId,
        courseId: config.courseId,
        corridorId: config.corridorId,
        intervalMs: config.intervalMs,
        first: Math.min(...times),
        last: Math.max(...times),
      });
    }
  };

  const valid = classes.filter(item => isPositiveInteger(item.config.intervalMs));
  const manual = valid.filter(item => item.config.firstStartOffsetMs !== null);
  for (const item of manual) {
    place(item, input.zeroTimeMs + (item.config.firstStartOffsetMs ?? 0));
  }

  const orderIndex = new Map((input.classOrder ?? []).map((classId, index) => [classId, index]));
  const automatic = valid
    .filter(item => item.config.firstStartOffsetMs === null)
    .sort((left, right) => compareClassesForAutoPlacement(left, right, orderIndex));

  for (const item of automatic) {
    const { config } = item;
    const ownFixed = fixedByClass.get(config.classId) ?? [];
    const ownFixedTimes = new Set(ownFixed.map(entry => entry.time));
    const anchor = ownFixed.length > 0 ? Math.min(...ownFixed.map(entry => entry.time)) : null;
    const align = (time: number): number => {
      if (anchor !== null) {
        return anchor + Math.ceil((time - anchor) / config.intervalMs) * config.intervalMs;
      }
      return input.zeroTimeMs + Math.ceil((time - input.zeroTimeMs) / granularity) * granularity;
    };
    const drawnCount = item.order.filter(
      competitor => !fixedCompetitorIds.has(competitor.id)
    ).length;
    const before = nonNegativeCount(config.vacantSlotsBefore);
    const after = nonNegativeCount(config.vacantSlotsAfter);
    const blocked = blockedByCorridor.get(config.corridorId) ?? [];
    const limit = corridorLimit(corridorById.get(config.corridorId));
    const startOffset = startById.get(
      corridorById.get(config.corridorId)?.startLocationId ?? ''
    )?.firstStartOffsetMs;

    /** Returns the earliest later candidate when `first` conflicts, else null. */
    const nextCandidate = (first: number): number | null => {
      const slots = layoutSlots(first, config.intervalMs, before, drawnCount, after, ownFixedTimes);
      const firstSlot = slots[0];
      const lastSlot = slots[slots.length - 1];
      if (firstSlot === undefined || lastSlot === undefined) {
        return null;
      }
      const start = firstSlot.time;
      const end = lastSlot.time;
      for (const block of placed) {
        if (gapMultiple > 0 && config.courseId !== null && block.courseId === config.courseId) {
          const gap = gapMultiple * Math.max(block.intervalMs, config.intervalMs);
          if (!(start >= block.last + gap || end + gap <= block.first)) {
            return first + (block.last + gap - start);
          }
        }
      }
      for (const slot of slots) {
        for (const range of blocked) {
          if (slot.time >= range.from && slot.time < range.to) {
            return first + (range.to - slot.time);
          }
        }
        if (limit !== null && (load.get(loadKey(config.corridorId, slot.time)) ?? 0) >= limit) {
          return first + 1;
        }
        const control = controlKey(config, slot.time);
        if (control !== null) {
          const others = controlClasses.get(control);
          if (others !== undefined && [...others].some(id => id !== config.classId)) {
            return first + 1;
          }
        }
      }
      return null;
    };

    const windowFrom = config.windowFromOffsetMs ?? null;
    const initial = align(input.zeroTimeMs + Math.max(0, windowFrom ?? 0, startOffset ?? 0));
    let candidate = initial;
    let found = false;
    for (let iteration = 0; iteration < MAX_PLACEMENT_ITERATIONS; iteration += 1) {
      const next = nextCandidate(candidate);
      if (next === null) {
        found = true;
        break;
      }
      candidate = align(Math.max(next, candidate + 1));
    }
    if (!found) {
      findings.push({
        code: 'START_PLACEMENT_FAILED',
        strength: 'MANDATORY',
        message: `No conflict-free start block was found for class ${config.classId} within ${MAX_PLACEMENT_ITERATIONS} candidate positions.`,
        subjects: { classIds: [config.classId] },
        suggestion:
          'Set the first start manually, move the class to another corridor or remove blocked slots.',
      });
      candidate = initial;
    }
    place(item, candidate);
  }

  assignments.sort(compareByTime);
  vacancies.sort(compareByTime);
  const firstBib = input.firstBibNumber;
  if (firstBib !== undefined && firstBib !== null && Number.isInteger(firstBib)) {
    assignments.forEach((assignment, index) => {
      assignment.bibNumber = firstBib + index;
    });
  }
  return { assignments, vacancies, findings };
}

function compareByTime(
  left: { startTimeMs: number; corridorId: string; classId: string; competitorId?: string },
  right: { startTimeMs: number; corridorId: string; classId: string; competitorId?: string }
): number {
  return (
    left.startTimeMs - right.startTimeMs ||
    compareCodeUnits(left.corridorId, right.corridorId) ||
    compareCodeUnits(left.classId, right.classId) ||
    compareCodeUnits(left.competitorId ?? '', right.competitorId ?? '')
  );
}
