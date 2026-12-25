/**
 * Hardware-independent timing domain model.
 *
 * Conventions:
 * - Instants are integer epoch milliseconds (UTC); durations are integer milliseconds.
 * - Raw evidence (observations, readouts) is immutable. Referee decisions are separate
 *   records that evaluation applies on top of the evidence; evidence is never rewritten.
 * - Transponders are identified by a namespaced string, never by a bare number, because
 *   SPORTident, EMIT and RFID number spaces overlap.
 */

// ---------------------------------------------------------------------------
// Transponders
// ---------------------------------------------------------------------------

export type TransponderSystem = 'si' | 'emit' | 'rfid' | 'manual';

/** Namespaced transponder id, e.g. `si:8001234`, `emit:123456`, `rfid:epc:E200...`, `manual:<uuid>`. */
export type TransponderId =
  `si:${string}` | `emit:${string}` | `rfid:${string}` | `manual:${string}`;

export interface ParsedTransponder {
  readonly system: TransponderSystem;
  /** System-specific value after the first `:`; may itself contain `:` (e.g. `epc:...`). */
  readonly value: string;
  readonly id: TransponderId;
}

const DECIMAL_NUMBER = /^[1-9][0-9]*$/;

function isTransponderSystem(value: string): value is TransponderSystem {
  return value === 'si' || value === 'emit' || value === 'rfid' || value === 'manual';
}

/**
 * Builds the id of a SPORTident card. The card number must be a positive safe integer
 * (as printed on the card); the number range per card generation is not validated here.
 */
export function siTransponder(cardNumber: number): TransponderId {
  if (!Number.isSafeInteger(cardNumber) || cardNumber <= 0) {
    throw new RangeError(`SI card number must be a positive integer (got ${String(cardNumber)})`);
  }
  return `si:${cardNumber}`;
}

/**
 * Parses a namespaced transponder id. Returns `null` for unknown systems, empty values or
 * non-numeric `si`/`emit` numbers. Bare numbers (`"8001234"`) are rejected on purpose.
 */
export function parseTransponder(value: string): ParsedTransponder | null {
  const separator = value.indexOf(':');
  if (separator <= 0) return null;
  const system = value.slice(0, separator);
  const rest = value.slice(separator + 1);
  if (!isTransponderSystem(system) || rest.length === 0 || rest.trim() !== rest) return null;
  if ((system === 'si' || system === 'emit') && !DECIMAL_NUMBER.test(rest)) return null;
  const id: TransponderId = `${system}:${rest}`;
  return { system, value: rest, id };
}

export function isTransponderId(value: string): value is TransponderId {
  return parseTransponder(value) !== null;
}

// ---------------------------------------------------------------------------
// Observations and readouts (raw evidence)
// ---------------------------------------------------------------------------

/** Resolution of a device timestamp in milliseconds. */
export type TimestampPrecision = 1 | 10 | 100 | 1000;

export type ObservationKind =
  'START' | 'FINISH' | 'CHECK' | 'CONTROL_PUNCH' | 'RADIO_PUNCH' | 'CLEAR';

export type ObservationSource = 'READOUT' | 'ONLINE' | 'MANUAL' | 'SIMULATION';

export interface TimingObservation {
  readonly observationId: string;
  readonly kind: ObservationKind;
  readonly transponderId: TransponderId;
  /** Control code for punches; `null` for start/finish/check/clear without a code. */
  readonly controlCode: number | null;
  /** Device time exactly as received (opaque), kept for audit and re-normalization. */
  readonly deviceTimeRaw: string | number | null;
  /** Normalized epoch ms; `null` when the device recorded no time (e.g. SI `0xEEEE`). */
  readonly timeMs: number | null;
  readonly precisionMs: TimestampPrecision;
  /** True when normalization had more than one plausible result (see `time.ts`). */
  readonly ambiguous: boolean;
  readonly ambiguityReason: string | null;
  readonly source: ObservationSource;
  readonly deviceId: string | null;
  readonly stationSerial: string | null;
}

export interface CardReadout {
  readonly readoutId: string;
  readonly transponderId: TransponderId;
  readonly readAtMs: number;
  readonly start: TimingObservation | null;
  readonly finish: TimingObservation | null;
  readonly check: TimingObservation | null;
  /** Control punches in the order stored on the card. */
  readonly punches: readonly TimingObservation[];
  /** Reference to the stored raw frames/bytes (e.g. evidence blob id). */
  readonly rawEvidenceRef: string;
  readonly source: ObservationSource;
}

/** Minimal punch shape used by course and result evaluation. */
export interface PunchEvidence {
  readonly controlCode: number;
  /** `null` when the punch has no usable time; it still counts as visited. */
  readonly timeMs: number | null;
  readonly observationId?: string;
}

/** Control punches of a readout in card order; punches without a control code are dropped. */
export function punchesFromReadout(readout: CardReadout): PunchEvidence[] {
  const result: PunchEvidence[] = [];
  for (const observation of readout.punches) {
    if (observation.controlCode === null) continue;
    result.push({
      controlCode: observation.controlCode,
      timeMs: observation.timeMs,
      observationId: observation.observationId,
    });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Results and referee decisions
// ---------------------------------------------------------------------------

/** Subset of the IOF / Prisma `ResultStatus` enum produced by the engine (same spelling). */
export type ResultStatus =
  | 'OK'
  | 'MissingPunch'
  | 'Disqualified'
  | 'DidNotFinish'
  | 'DidNotStart'
  | 'OverTime'
  | 'NotCompeting'
  | 'Active'
  | 'Inactive';

/** Statuses a referee may set explicitly with `SET_STATUS`. */
export type DecidableStatus =
  'Disqualified' | 'DidNotFinish' | 'DidNotStart' | 'OverTime' | 'NotCompeting';

interface DecisionBase {
  readonly decisionId: string;
  readonly actorId: string;
  readonly decidedAtMs: number;
  readonly reason: string;
}

/** The referee accepts that the control at `position` (1-based) with `controlCode` was visited. */
export interface AcceptMissingPunchDecision extends DecisionBase {
  readonly type: 'ACCEPT_MISSING_PUNCH';
  readonly controlCode: number;
  readonly position: number;
}

export interface SetStatusDecision extends DecisionBase {
  readonly type: 'SET_STATUS';
  readonly status: DecidableStatus;
}

export interface OverrideStartDecision extends DecisionBase {
  readonly type: 'OVERRIDE_START';
  readonly timeMs: number;
}

export interface OverrideFinishDecision extends DecisionBase {
  readonly type: 'OVERRIDE_FINISH';
  readonly timeMs: number;
}

export type RefereeDecision =
  AcceptMissingPunchDecision | SetStatusDecision | OverrideStartDecision | OverrideFinishDecision;
