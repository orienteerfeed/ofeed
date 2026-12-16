import type { CompetitionLevel, Discipline } from '../rules/competitions.js';
import type { Ruleset, RuleViolation, StartDrawMethod } from '../rules/types.js';

/**
 * Time conventions used throughout the start list engine:
 *
 * - Fields ending in `TimeMs` / `fromMs` / `toMs` are absolute instants in
 *   epoch milliseconds (UTC), e.g. `zeroTimeMs`, `startTimeMs`.
 * - Fields ending in `OffsetMs` are relative to the event zero time.
 * - Durations (`intervalMs`, `autoPlacementGranularityMs`) are milliseconds.
 *
 * All values must be integers. The engine never reads the clock: the current
 * time, the seed and the author are explicit inputs.
 */

export interface StartCorridor {
  id: string;
  name: string;
  /**
   * Physical start; several corridors can share one. Corridors without one
   * belong to the same, only start of the event.
   */
  startLocationId?: string | null;
  /**
   * Most competitors who may start in this corridor in one start interval
   * (one instant). `null` or absent: unlimited.
   */
  maxPerStart?: number | null;
}

/** A physical start of the event, e.g. "Start A" and "Start B". */
export interface StartDefinition {
  id: string;
  name: string;
  /** Earliest start of the whole start, relative to zero time; `null` = zero time. */
  firstStartOffsetMs: number | null;
}

export interface StartCompetitor {
  id: string;
  classId: string;
  /** `null` means no club; such competitors are never treated as clubmates. */
  clubId: string | null;
}

export interface StartClassConfig {
  classId: string;
  /** Classes with the same non-null course are subject to the shared-course gap (CZ 10.2). */
  courseId: string | null;
  corridorId: string;
  /**
   * Identifies the first control of the course (control code, or the course
   * when its controls are unknown). `null`/absent: unknown, never compared.
   */
  firstControl?: string | null;
  /** Start interval in milliseconds (positive integer). */
  intervalMs: number;
  /** First start relative to zero time; `null` lets the allocator place the class. */
  firstStartOffsetMs: number | null;
  /** Earliest allowed start, relative to zero time (inclusive). */
  windowFromOffsetMs?: number | null;
  /** Latest allowed start, relative to zero time (inclusive). */
  windowToOffsetMs?: number | null;
  /** Empty slots reserved before the first drawn competitor (late entries). */
  vacantSlotsBefore?: number;
  /** Empty slots reserved after the last drawn competitor (late entries). */
  vacantSlotsAfter?: number;
  drawMethod: StartDrawMethod;
  /** Optional course length used by the default auto-placement order (longer first). */
  courseLengthM?: number | null;
}

/** A start time the organizer pinned; generation and late entries must keep it. */
export interface FixedStartAssignment {
  competitorId: string;
  startTimeMs: number;
}

/** A corridor time range in which nobody may start: half-open `[fromMs, toMs)`. */
export interface BlockedStartSlot {
  corridorId: string;
  fromMs: number;
  toMs: number;
  reason?: string;
}

export interface StartAssignment {
  competitorId: string;
  classId: string;
  corridorId: string;
  startTimeMs: number;
  bibNumber?: number;
}

/** A reserved empty start slot of a class, filled later by late entries. */
export interface VacantStartSlot {
  classId: string;
  corridorId: string;
  startTimeMs: number;
}

/** Everything the validator needs besides the assignments themselves. */
export interface StartListContext {
  ruleset: Ruleset;
  /** `null` = no competition-level profile (training, recreational). */
  competitionLevel: CompetitionLevel | null;
  discipline: Discipline;
  zeroTimeMs: number;
  corridors: readonly StartCorridor[];
  /** Physical starts the corridors refer to; empty or absent: one start. */
  starts?: readonly StartDefinition[];
  classes: readonly StartClassConfig[];
  competitors: readonly StartCompetitor[];
  fixedAssignments?: readonly FixedStartAssignment[];
  blockedSlots?: readonly BlockedStartSlot[];
}

export interface StartListState {
  assignments: readonly StartAssignment[];
  vacancies: readonly VacantStartSlot[];
}

export interface StartListValidation {
  violations: RuleViolation[];
  /**
   * True only when no violation is blocking AND the ruleset and competition
   * profile are fully supported by OFeed.
   */
  compliant: boolean;
}
