import { compareCodeUnits } from './hash.js';
import type { StartClassConfig, StartCorridor } from './types.js';

/**
 * Pure helpers over a drawn start list, shared by the validator and the
 * organizer overview so both show the same findings:
 *
 * - how many starts share a corridor in one start interval (an instant),
 * - which classes start to the same first control at the same instant,
 * - gaps in the start grid of a class,
 * - clubmates starting in directly consecutive intervals.
 *
 * "Interval" always means a concrete start instant. A reserved vacant slot is
 * a slot of its class and counts like a start for every helper, except that
 * it has no competitor and no club.
 */

export interface GridSlot {
  classId: string;
  corridorId: string;
  startTimeMs: number;
  /** `null` for a reserved vacant slot. */
  competitorId: string | null;
  clubId: string | null;
}

export type GridClass = Pick<StartClassConfig, 'classId' | 'intervalMs'> &
  Partial<Pick<StartClassConfig, 'firstControl'>>;

/** Key of the physical start a corridor belongs to; corridors without one share a start. */
export function startKeyOf(corridor: Pick<StartCorridor, 'startLocationId'> | undefined): string {
  return corridor?.startLocationId ?? '';
}

export function sortSlots(slots: readonly GridSlot[]): GridSlot[] {
  return slots
    .slice()
    .sort(
      (a, b) =>
        a.startTimeMs - b.startTimeMs ||
        compareCodeUnits(a.corridorId, b.corridorId) ||
        compareCodeUnits(a.classId, b.classId) ||
        compareCodeUnits(a.competitorId ?? '', b.competitorId ?? '')
    );
}

function groupSlots(
  slots: readonly GridSlot[],
  key: (slot: GridSlot) => string
): Map<string, GridSlot[]> {
  const groups = new Map<string, GridSlot[]>();
  for (const slot of sortSlots(slots)) {
    const id = key(slot);
    const list = groups.get(id);
    if (list === undefined) groups.set(id, [slot]);
    else list.push(slot);
  }
  return groups;
}

// ─── Corridor load ──────────────────────────────────────────────────────────

export interface CorridorLoad {
  corridorId: string;
  startTimeMs: number;
  slots: GridSlot[];
}

/** Starts per corridor and instant, in time order. */
export function corridorLoads(slots: readonly GridSlot[]): CorridorLoad[] {
  return [...groupSlots(slots, slot => `${slot.corridorId}\u0000${slot.startTimeMs}`).values()]
    .map(list => ({
      corridorId: list[0]?.corridorId ?? '',
      startTimeMs: list[0]?.startTimeMs ?? 0,
      slots: list,
    }))
    .sort((a, b) => a.startTimeMs - b.startTimeMs || compareCodeUnits(a.corridorId, b.corridorId));
}

/** A limit counts only when it is a positive integer; anything else is unlimited. */
export function corridorLimit(
  corridor: Pick<StartCorridor, 'maxPerStart'> | undefined
): number | null {
  const limit = corridor?.maxPerStart;
  return limit !== undefined && limit !== null && Number.isInteger(limit) && limit > 0
    ? limit
    : null;
}

export interface CorridorOverload extends CorridorLoad {
  limit: number;
}

/** Instants in which more starts share a corridor than its limit allows. */
export function corridorOverloads(
  slots: readonly GridSlot[],
  corridors: readonly StartCorridor[]
): CorridorOverload[] {
  const byId = new Map(corridors.map(corridor => [corridor.id, corridor]));
  return corridorLoads(slots).flatMap(load => {
    const limit = corridorLimit(byId.get(load.corridorId));
    return limit !== null && load.slots.length > limit ? [{ ...load, limit }] : [];
  });
}

// ─── Same first control ─────────────────────────────────────────────────────

export interface FirstControlClash {
  startKey: string;
  startTimeMs: number;
  firstControl: string;
  classIds: string[];
  slots: GridSlot[];
}

/**
 * Starts of different classes at the same instant and the same physical start
 * that run to the same first control. Classes without a known first control
 * are not compared. Vacant slots count: a late entry would take the place.
 */
export function firstControlClashes(
  slots: readonly GridSlot[],
  corridors: readonly StartCorridor[],
  classes: readonly GridClass[]
): FirstControlClash[] {
  const controlOf = new Map(classes.map(item => [item.classId, item.firstControl ?? null]));
  const startOf = new Map(corridors.map(corridor => [corridor.id, startKeyOf(corridor)]));
  const known = slots.filter(slot => controlOf.get(slot.classId) != null);
  const groups = groupSlots(known, slot => {
    const control = controlOf.get(slot.classId) ?? '';
    return `${startOf.get(slot.corridorId) ?? ''}\u0000${slot.startTimeMs}\u0000${control}`;
  });
  const clashes: FirstControlClash[] = [];
  for (const list of groups.values()) {
    const classIds = [...new Set(list.map(slot => slot.classId))].sort(compareCodeUnits);
    const first = list[0];
    if (classIds.length < 2 || first === undefined) continue;
    clashes.push({
      startKey: startOf.get(first.corridorId) ?? '',
      startTimeMs: first.startTimeMs,
      firstControl: controlOf.get(first.classId) ?? '',
      classIds,
      slots: list,
    });
  }
  return clashes.sort(
    (a, b) =>
      a.startTimeMs - b.startTimeMs ||
      compareCodeUnits(a.startKey, b.startKey) ||
      compareCodeUnits(a.firstControl, b.firstControl)
  );
}

// ─── Gaps in the class grid ─────────────────────────────────────────────────

export interface ClassGap {
  classId: string;
  /** Last start before the gap. */
  fromMs: number;
  /** First start after the gap. */
  toMs: number;
  /** Whole intervals without a start or reserved slot. */
  missing: number;
}

/**
 * Whole intervals missing between consecutive starts (and vacant slots) of a
 * class. Starts that are not a multiple of the interval apart are a different
 * finding (`START_UNEQUAL_INTERVAL`) and are not reported here.
 */
export function classGaps(slots: readonly GridSlot[], classes: readonly GridClass[]): ClassGap[] {
  const gaps: ClassGap[] = [];
  const byClass = groupSlots(slots, slot => slot.classId);
  for (const config of classes.slice().sort((a, b) => compareCodeUnits(a.classId, b.classId))) {
    const interval = config.intervalMs;
    if (!Number.isInteger(interval) || interval <= 0) continue;
    const times = [...new Set((byClass.get(config.classId) ?? []).map(slot => slot.startTimeMs))];
    times.sort((a, b) => a - b);
    for (let index = 1; index < times.length; index += 1) {
      const from = times[index - 1] ?? 0;
      const to = times[index] ?? 0;
      const distance = to - from;
      if (distance > interval && distance % interval === 0) {
        gaps.push({
          classId: config.classId,
          fromMs: from,
          toMs: to,
          missing: distance / interval - 1,
        });
      }
    }
  }
  return gaps;
}

// ─── Clubmates in consecutive intervals ─────────────────────────────────────

export interface ClubNeighbours {
  clubId: string;
  classId: string;
  first: GridSlot;
  second: GridSlot;
}

/**
 * Two competitors of one club who start in directly consecutive intervals of
 * their class: exactly one class interval apart, with no gap or vacant slot
 * in between. Independent of the draw method.
 */
export function clubNeighbours(
  slots: readonly GridSlot[],
  classes: readonly GridClass[]
): ClubNeighbours[] {
  const intervalOf = new Map(classes.map(item => [item.classId, item.intervalMs]));
  const pairs: ClubNeighbours[] = [];
  for (const [classId, list] of groupSlots(slots, slot => slot.classId)) {
    const interval = intervalOf.get(classId);
    if (interval === undefined || !Number.isInteger(interval) || interval <= 0) continue;
    for (let index = 1; index < list.length; index += 1) {
      const first = list[index - 1];
      const second = list[index];
      if (
        first !== undefined &&
        second !== undefined &&
        first.clubId !== null &&
        first.clubId === second.clubId &&
        first.competitorId !== null &&
        second.competitorId !== null &&
        second.startTimeMs - first.startTimeMs === interval
      ) {
        pairs.push({ clubId: first.clubId, classId, first, second });
      }
    }
  }
  return pairs.sort((a, b) => a.first.startTimeMs - b.first.startTimeMs);
}
