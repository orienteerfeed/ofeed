import type { EventPermission } from '../permissions/registry.js';

/** Epochs start here; an envelope without an epoch field belongs to this generation. */
export const INITIAL_EPOCH = 1;

/** Current envelope schema. Bump when the envelope shape changes, not the payload. */
export const COMMAND_ENVELOPE_VERSION = 1;

/**
 * A durable, replayable operational command. Created on a workstation,
 * persisted to the local journal before the UI confirms it, delivered at
 * least once and applied exactly once by `commandId`.
 *
 * Payloads must contain only what the operation needs; they are retained for
 * audit, so avoid copying personal data that the server already holds.
 */
export interface CommandEnvelope<TPayload = unknown> {
  envelopeVersion: number;
  /** Client-generated UUID; the idempotency key for the business effect. */
  commandId: string;
  commandType: CommandType;
  /** Payload schema version for `commandType`. */
  schemaVersion: number;
  organizationId: string | null;
  eventId: string;
  actorId: number;
  /** Stable workstation identity (not a user identity). */
  deviceId: string;
  /** Monotonic per device; gaps reveal lost journal entries. */
  deviceSequence: number;
  aggregateType: AggregateType;
  /** Client-generated ids are allowed for new aggregates (late entries). */
  aggregateId: string;
  /** Version the command was based on; null for append-only or create commands. */
  expectedAggregateVersion: number | null;
  /** Workstation clock, ISO-8601. Never trusted for ordering on the server. */
  createdAt: string;
  payload: TPayload;
  /** Offline grant used to authorize the command while disconnected. */
  authorizationGrantId: string | null;
  correlationId: string;
  /** Command ids that must be applied first (e.g. create before update). */
  dependencies: readonly string[];
  /**
   * `Event.authorityEpoch` the device last learned from the server (ownership
   * and offline authority). Server-issued, never a timestamp. Absent means the
   * initial epoch, so clients that predate epochs keep working until the first
   * ownership transfer, after which they are refused and must resync.
   */
  authorityEpoch?: number;
  /**
   * `Event.dataEpoch` of the data the command was captured against; moves when
   * event data is reset or deleted so stale commands never apply to newly
   * imported competitors. Absent means the initial epoch.
   */
  dataEpoch?: number;
}

export type AggregateType =
  | 'competitor'
  | 'cardAssignment'
  | 'timing'
  | 'result'
  | 'payment'
  | 'cashdeskSession'
  | 'startList'
  | 'rentalCard';

/**
 * How concurrent changes are reconciled. There is deliberately no
 * last-write-wins policy for operational data.
 */
export type ConflictPolicy =
  /** Evidence: always preserved, deduplicated by physical identity. */
  | 'APPEND_DEDUPLICATE'
  /** Financial: append-only, idempotent by commandId; corrections are compensating entries. */
  | 'APPEND_IDEMPOTENT'
  /** Field-level merge; incompatible concurrent edits of the same field conflict. */
  | 'MERGE_FIELDS'
  /** A transponder may be held by one competitor at a time; overlaps conflict. */
  | 'EXCLUSIVE_ASSIGNMENT'
  /** Revisioned documents; published or locked revisions reject changes. */
  | 'REVISION'
  /** Requires an authorized resolution before taking effect. */
  | 'AUTHORIZED_RESOLUTION';

export interface CommandDefinition {
  type: CommandType;
  aggregateType: AggregateType;
  policy: ConflictPolicy;
  permission: EventPermission;
  /** Weaker permission that also allows the command, within limits its handler checks. */
  limitedPermission?: EventPermission;
  /** Whether a prepared workstation may record it while disconnected. */
  offlineAllowed: boolean;
  /** Latest payload schema version. */
  schemaVersion: number;
}

export const COMMAND_TYPES = [
  'competitor.create',
  'competitor.update',
  'card.assign',
  'card.release',
  'rental.issue',
  'rental.return',
  'start.record',
  'timing.observation.record',
  'timing.readout.record',
  'readout.assign',
  'readout.void',
  'result.decision.record',
  'payment.record',
  'payment.compensate',
  'cashdesk.session.open',
  'cashdesk.session.close',
  'startList.draft.save',
] as const;

export type CommandType = (typeof COMMAND_TYPES)[number];

const DEFINITIONS: readonly CommandDefinition[] = [
  def('competitor.create', 'competitor', 'MERGE_FIELDS', 'entries.create'),
  def('competitor.update', 'competitor', 'MERGE_FIELDS', 'competitors.update'),
  def('card.assign', 'cardAssignment', 'EXCLUSIVE_ASSIGNMENT', 'competitors.cards.assign'),
  def('card.release', 'cardAssignment', 'EXCLUSIVE_ASSIGNMENT', 'competitors.cards.assign'),
  def('rental.issue', 'rentalCard', 'EXCLUSIVE_ASSIGNMENT', 'competitors.cards.assign'),
  def('rental.return', 'rentalCard', 'EXCLUSIVE_ASSIGNMENT', 'competitors.cards.assign'),
  def('start.record', 'timing', 'APPEND_DEDUPLICATE', 'start.record'),
  def('timing.observation.record', 'timing', 'APPEND_DEDUPLICATE', 'timing.punch.ingest'),
  def('timing.readout.record', 'timing', 'APPEND_DEDUPLICATE', 'timing.readout'),
  def('readout.assign', 'timing', 'AUTHORIZED_RESOLUTION', 'timing.readout'),
  def('readout.void', 'timing', 'AUTHORIZED_RESOLUTION', 'timing.readout'),
  def('result.decision.record', 'result', 'AUTHORIZED_RESOLUTION', 'results.correct'),
  def('payment.record', 'payment', 'APPEND_IDEMPOTENT', 'payments.collect'),
  {
    ...def('payment.compensate', 'payment', 'APPEND_IDEMPOTENT', 'payments.refund'),
    limitedPermission: 'payments.refund.limited',
  },
  def('cashdesk.session.open', 'cashdeskSession', 'APPEND_IDEMPOTENT', 'payments.collect'),
  def('cashdesk.session.close', 'cashdeskSession', 'APPEND_IDEMPOTENT', 'cashdesk.close'),
  def('startList.draft.save', 'startList', 'REVISION', 'startlist.generate'),
];

function def(
  type: CommandType,
  aggregateType: AggregateType,
  policy: ConflictPolicy,
  permission: EventPermission
): CommandDefinition {
  return { type, aggregateType, policy, permission, offlineAllowed: true, schemaVersion: 1 };
}

export function getCommandDefinition(type: string): CommandDefinition | null {
  return DEFINITIONS.find(definition => definition.type === type) ?? null;
}

export function listCommandDefinitions(): readonly CommandDefinition[] {
  return DEFINITIONS;
}

export interface EnvelopeProblem {
  field: string;
  message: string;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Structural validation shared by the client (before journaling) and the server (on ingest). */
export function validateEnvelope(value: unknown): EnvelopeProblem[] {
  const problems: EnvelopeProblem[] = [];
  if (typeof value !== 'object' || value === null) {
    return [{ field: '$', message: 'Envelope must be an object.' }];
  }
  const envelope = value as Record<string, unknown>;
  const requireString = (field: string, maxLength = 191): void => {
    const candidate = envelope[field];
    if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > maxLength) {
      problems.push({ field, message: `${field} must be a non-empty string (≤ ${maxLength}).` });
    }
  };
  const requireInt = (field: string, min: number): void => {
    const candidate = envelope[field];
    if (typeof candidate !== 'number' || !Number.isSafeInteger(candidate) || candidate < min) {
      problems.push({ field, message: `${field} must be an integer ≥ ${min}.` });
    }
  };

  if (envelope.envelopeVersion !== COMMAND_ENVELOPE_VERSION) {
    problems.push({ field: 'envelopeVersion', message: 'Unsupported envelope version.' });
  }
  if (typeof envelope.commandId !== 'string' || !UUID_PATTERN.test(envelope.commandId)) {
    problems.push({ field: 'commandId', message: 'commandId must be a UUID.' });
  }
  if (typeof envelope.correlationId !== 'string' || !UUID_PATTERN.test(envelope.correlationId)) {
    problems.push({ field: 'correlationId', message: 'correlationId must be a UUID.' });
  }
  const definition =
    typeof envelope.commandType === 'string' ? getCommandDefinition(envelope.commandType) : null;
  if (!definition) {
    problems.push({ field: 'commandType', message: 'Unknown command type.' });
  } else if (envelope.aggregateType !== definition.aggregateType) {
    problems.push({ field: 'aggregateType', message: 'Aggregate type does not match command.' });
  }
  requireInt('schemaVersion', 1);
  if (
    definition &&
    typeof envelope.schemaVersion === 'number' &&
    envelope.schemaVersion > definition.schemaVersion
  ) {
    problems.push({ field: 'schemaVersion', message: 'Payload schema is newer than supported.' });
  }
  requireString('eventId', 64);
  requireString('deviceId', 128);
  requireString('aggregateId', 128);
  requireInt('actorId', 1);
  requireInt('deviceSequence', 1);
  if (
    envelope.expectedAggregateVersion !== null &&
    (typeof envelope.expectedAggregateVersion !== 'number' ||
      !Number.isSafeInteger(envelope.expectedAggregateVersion) ||
      envelope.expectedAggregateVersion < 0)
  ) {
    problems.push({
      field: 'expectedAggregateVersion',
      message: 'Must be null or an integer ≥ 0.',
    });
  }
  if (typeof envelope.createdAt !== 'string' || Number.isNaN(Date.parse(envelope.createdAt))) {
    problems.push({ field: 'createdAt', message: 'createdAt must be an ISO-8601 timestamp.' });
  }
  if (envelope.organizationId !== null && typeof envelope.organizationId !== 'string') {
    problems.push({ field: 'organizationId', message: 'Must be null or a string.' });
  }
  if (envelope.authorizationGrantId !== null && typeof envelope.authorizationGrantId !== 'string') {
    problems.push({ field: 'authorizationGrantId', message: 'Must be null or a string.' });
  }
  if (
    !Array.isArray(envelope.dependencies) ||
    envelope.dependencies.length > 32 ||
    !envelope.dependencies.every(item => typeof item === 'string' && UUID_PATTERN.test(item))
  ) {
    problems.push({ field: 'dependencies', message: 'dependencies must be ≤ 32 command UUIDs.' });
  }
  for (const field of ['authorityEpoch', 'dataEpoch'] as const) {
    const candidate = envelope[field];
    if (
      candidate !== undefined &&
      (typeof candidate !== 'number' || !Number.isSafeInteger(candidate) || candidate < 1)
    ) {
      problems.push({ field, message: `${field} must be an integer ≥ 1 when present.` });
    }
  }
  if (!('payload' in envelope)) {
    problems.push({ field: 'payload', message: 'payload is required.' });
  }
  return problems;
}

/** Outcome the server records durably for each command and returns on every retry. */
export type CommandOutcome =
  | { status: 'APPLIED'; commandId: string; aggregateVersion: number; serverSequence: number }
  | { status: 'CONFLICT'; commandId: string; reason: string; currentVersion: number | null }
  | {
      status: 'REJECTED';
      commandId: string;
      code: RejectionCode;
      reason: string;
    };

export type RejectionCode =
  | 'INVALID_ENVELOPE'
  | 'INVALID_PAYLOAD'
  | 'UNKNOWN_COMMAND'
  | 'FORBIDDEN'
  | 'GRANT_EXPIRED'
  | 'GRANT_REVOKED'
  | 'EVENT_MISMATCH'
  | 'DEPENDENCY_REJECTED'
  /** Ownership/authority changed since the command was captured; resync and recreate it. */
  | 'AUTHORITY_EPOCH_STALE'
  /** The event data was reset since the command was captured; it is kept for audit, never applied. */
  | 'DATA_EPOCH_STALE'
  /** A dependency has not reached the server yet; retry after it. */
  | 'DEPENDENCY_MISSING'
  /** The commandId was already used for a different envelope. */
  | 'DUPLICATE_COMMAND_ID'
  /** The device sequence number was already used by another command. */
  | 'DEVICE_SEQUENCE_REUSED'
  /** A referenced competitor, readout or session does not exist in the event. */
  | 'NOT_FOUND'
  | 'NOT_SUPPORTED';
