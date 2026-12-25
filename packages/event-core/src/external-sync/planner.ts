/**
 * External synchronization planner (ORIS, Eventor, …).
 *
 * Pure and provider-independent: the caller passes the records a provider
 * returned, the local records of the same scope (with the external values
 * imported last time, the "baseline") and a mode. The result is a dry-run
 * preview that can be shown to the organizer and later applied in one
 * transaction. Nothing here performs I/O.
 *
 * Identity: records are matched by external id only, never by name. A record
 * that moves to another class keeps its external id, so a category change is
 * a field update, not a duplicate. Records without an identity link yet are
 * paired with local records by the caller first (see matcher.ts).
 */
import {
  threeWayMerge,
  type FieldConflict,
  type FieldRecord,
  type FieldValue,
} from '../sync/merge.js';

export const SYNC_MODES = [
  /** Create missing records; never modify or archive existing ones. */
  'CREATE_ONLY',
  /** Create missing records and update existing ones per field policy. */
  'CREATE_AND_UPDATE',
  /** Create missing records and archive source records that disappeared. */
  'CREATE_AND_ARCHIVE',
  /** Create, update and archive. */
  'FULL',
] as const;
export type SyncMode = (typeof SYNC_MODES)[number];

/**
 * - THREE_WAY: base / local / incoming comparison (default).
 * - FILL_EMPTY: take the incoming value only while the local value is empty;
 *   an assigned local value (start time, card) is never reset.
 */
export type FieldPolicy = 'THREE_WAY' | 'FILL_EMPTY';

export interface IncomingRecord {
  externalId: string;
  fields: FieldRecord;
}

export interface LocalSyncRecord<Id> {
  localId: Id;
  /** Null for records created locally; they are never matched or archived. */
  externalId: string | null;
  fields: FieldRecord;
  /** External values imported last time; null when never synchronized. */
  baseline: FieldRecord | null;
  archived: boolean;
  /**
   * Dependent operational records that forbid archival, e.g. PAYMENTS,
   * PUBLISHED_START_TIME, READOUTS, RESULTS. Empty when none.
   */
  protections: readonly string[];
}

export interface ConflictResolution {
  externalId: string;
  field: string;
  /** LOCAL keeps the local value, INCOMING takes the provider value. */
  choose: 'LOCAL' | 'INCOMING';
}

export interface SyncPlanInput<Id> {
  mode: SyncMode;
  fields: readonly string[];
  policies?: Readonly<Partial<Record<string, FieldPolicy>>>;
  incoming: readonly IncomingRecord[];
  local: readonly LocalSyncRecord<Id>[];
  /**
   * True only when the provider response was complete and valid for the whole
   * scope (no paging cut-off, no partial failure). Archival needs it.
   */
  responseComplete: boolean;
  resolutions?: readonly ConflictResolution[];
}

export interface FieldChange {
  field: string;
  from: FieldValue;
  to: FieldValue;
}

export interface PlannedCreate {
  externalId: string;
  fields: FieldRecord;
  baseline: FieldRecord;
}

export interface PlannedUpdate<Id> {
  localId: Id;
  externalId: string;
  changes: FieldChange[];
  /** Fields kept because only the local side changed them. */
  protectedFields: string[];
  /** Archived locally and present again at the provider. */
  restore: boolean;
  baseline: FieldRecord;
}

export interface PlannedUnchanged<Id> {
  localId: Id;
  externalId: string;
  protectedFields: string[];
  /** The stored baseline differs from the new one and should be refreshed. */
  baselineChanged: boolean;
  baseline: FieldRecord;
}

export interface PlannedConflict<Id> {
  localId: Id;
  externalId: string;
  conflicts: FieldConflict[];
}

export interface PlannedArchive<Id> {
  localId: Id;
  externalId: string;
}

export type ArchiveBlockReason = 'INCOMPLETE_RESPONSE' | 'EMPTY_RESPONSE' | 'PROTECTED';

export interface BlockedArchive<Id> {
  localId: Id;
  externalId: string;
  reason: ArchiveBlockReason;
  protections: readonly string[];
}

export interface SkippedByMode<Id> {
  localId: Id;
  externalId: string;
  /** What the record would get in a mode that allows it. */
  wouldUpdate: boolean;
  wouldArchive: boolean;
  conflictCount: number;
}

export interface SyncPlan<Id> {
  mode: SyncMode;
  creates: PlannedCreate[];
  updates: PlannedUpdate<Id>[];
  unchanged: PlannedUnchanged<Id>[];
  conflicts: PlannedConflict<Id>[];
  archives: PlannedArchive<Id>[];
  blockedArchives: BlockedArchive<Id>[];
  skipped: SkippedByMode<Id>[];
  summary: {
    create: number;
    update: number;
    unchanged: number;
    conflict: number;
    archive: number;
    blockedArchive: number;
    skipped: number;
  };
}

export type SyncPlanErrorCode =
  'EMPTY_EXTERNAL_ID' | 'DUPLICATE_INCOMING_ID' | 'DUPLICATE_LOCAL_ID' | 'UNKNOWN_RESOLUTION';

/** The whole plan is invalid; nothing may be applied or archived. */
export class SyncPlanError extends Error {
  constructor(
    readonly code: SyncPlanErrorCode,
    readonly externalId: string,
    message: string
  ) {
    super(message);
    this.name = 'SyncPlanError';
  }
}

const allowsUpdate = (mode: SyncMode) => mode === 'CREATE_AND_UPDATE' || mode === 'FULL';
const allowsArchive = (mode: SyncMode) => mode === 'CREATE_AND_ARCHIVE' || mode === 'FULL';

function pick(record: FieldRecord, fields: readonly string[]): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const field of fields) out[field] = record[field] ?? null;
  return out;
}

function sameRecord(a: FieldRecord | null, b: FieldRecord, fields: readonly string[]) {
  if (a === null) return false;
  return fields.every(field => (a[field] ?? null) === (b[field] ?? null));
}

function indexIncoming(incoming: readonly IncomingRecord[]) {
  const byId = new Map<string, IncomingRecord>();
  for (const record of incoming) {
    const id = record.externalId.trim();
    if (id === '') {
      throw new SyncPlanError('EMPTY_EXTERNAL_ID', '', 'A provider record has no external id.');
    }
    if (byId.has(id)) {
      throw new SyncPlanError(
        'DUPLICATE_INCOMING_ID',
        id,
        `The provider returned external id ${id} more than once.`
      );
    }
    byId.set(id, record);
  }
  return byId;
}

interface RecordMerge {
  changes: FieldChange[];
  protectedFields: string[];
  conflicts: FieldConflict[];
  baseline: Record<string, FieldValue>;
}

function mergeRecord<Id>(
  local: LocalSyncRecord<Id>,
  incoming: IncomingRecord,
  input: SyncPlanInput<Id>,
  resolutions: Map<string, ConflictResolution['choose']>,
  usedResolutions: Set<string>
): RecordMerge {
  const policy = (field: string): FieldPolicy => input.policies?.[field] ?? 'THREE_WAY';
  const threeWayFields = input.fields.filter(field => policy(field) === 'THREE_WAY');
  const merge = threeWayMerge(local.baseline, local.fields, incoming.fields, threeWayFields);
  const changes: FieldChange[] = merge.changedFields.map(field => ({
    field,
    from: local.fields[field] ?? null,
    to: incoming.fields[field] ?? null,
  }));
  const baseline = pick(incoming.fields, input.fields);
  const conflicts: FieldConflict[] = [];

  for (const conflict of merge.conflicts) {
    const key = `${incoming.externalId}\u0000${conflict.field}`;
    const choice = resolutions.get(key);
    if (choice === undefined) {
      conflicts.push(conflict);
      // Keep the old baseline so the conflict is raised again next time.
      baseline[conflict.field] = local.baseline?.[conflict.field] ?? null;
      continue;
    }
    usedResolutions.add(key);
    if (choice === 'INCOMING') {
      changes.push({ field: conflict.field, from: conflict.local, to: conflict.incoming });
    }
    // LOCAL: keep the local value; the new baseline records that the
    // incoming value was seen, so it does not conflict again.
  }

  for (const field of input.fields) {
    if (policy(field) !== 'FILL_EMPTY') continue;
    const localValue = local.fields[field] ?? null;
    const incomingValue = incoming.fields[field] ?? null;
    if (localValue === null && incomingValue !== null) {
      changes.push({ field, from: null, to: incomingValue });
    }
  }

  return { changes, protectedFields: merge.protectedFields, conflicts, baseline };
}

export function planExternalSync<Id>(input: SyncPlanInput<Id>): SyncPlan<Id> {
  const incomingById = indexIncoming(input.incoming);
  const resolutions = new Map<string, ConflictResolution['choose']>();
  for (const resolution of input.resolutions ?? []) {
    resolutions.set(`${resolution.externalId}\u0000${resolution.field}`, resolution.choose);
  }
  const usedResolutions = new Set<string>();

  const plan: SyncPlan<Id> = {
    mode: input.mode,
    creates: [],
    updates: [],
    unchanged: [],
    conflicts: [],
    archives: [],
    blockedArchives: [],
    skipped: [],
    summary: {
      create: 0,
      update: 0,
      unchanged: 0,
      conflict: 0,
      archive: 0,
      blockedArchive: 0,
      skipped: 0,
    },
  };

  const matched = new Set<string>();
  for (const local of input.local) {
    if (local.externalId === null) continue;
    if (matched.has(local.externalId)) {
      throw new SyncPlanError(
        'DUPLICATE_LOCAL_ID',
        local.externalId,
        `More than one local record is linked to external id ${local.externalId}.`
      );
    }
    matched.add(local.externalId);
    const incoming = incomingById.get(local.externalId);

    if (!incoming) {
      if (local.archived) continue;
      const wouldArchive = true;
      if (!allowsArchive(input.mode)) {
        plan.skipped.push({
          localId: local.localId,
          externalId: local.externalId,
          wouldUpdate: false,
          wouldArchive,
          conflictCount: 0,
        });
        continue;
      }
      const reason: ArchiveBlockReason | null = !input.responseComplete
        ? 'INCOMPLETE_RESPONSE'
        : input.incoming.length === 0
          ? 'EMPTY_RESPONSE'
          : local.protections.length > 0
            ? 'PROTECTED'
            : null;
      if (reason) {
        plan.blockedArchives.push({
          localId: local.localId,
          externalId: local.externalId,
          reason,
          protections: local.protections,
        });
      } else {
        plan.archives.push({ localId: local.localId, externalId: local.externalId });
      }
      continue;
    }

    const merge = mergeRecord(local, incoming, input, resolutions, usedResolutions);
    const restore = local.archived;
    const wouldUpdate = merge.changes.length > 0 || restore;

    if (!allowsUpdate(input.mode)) {
      if (wouldUpdate || merge.conflicts.length > 0) {
        plan.skipped.push({
          localId: local.localId,
          externalId: local.externalId,
          wouldUpdate,
          wouldArchive: false,
          conflictCount: merge.conflicts.length,
        });
      } else {
        plan.unchanged.push({
          localId: local.localId,
          externalId: local.externalId,
          protectedFields: merge.protectedFields,
          baselineChanged: !sameRecord(local.baseline, merge.baseline, input.fields),
          baseline: merge.baseline,
        });
      }
      continue;
    }

    if (merge.conflicts.length > 0) {
      plan.conflicts.push({
        localId: local.localId,
        externalId: local.externalId,
        conflicts: merge.conflicts,
      });
    }
    if (wouldUpdate) {
      plan.updates.push({
        localId: local.localId,
        externalId: local.externalId,
        changes: merge.changes,
        protectedFields: merge.protectedFields,
        restore,
        baseline: merge.baseline,
      });
    } else if (merge.conflicts.length === 0) {
      plan.unchanged.push({
        localId: local.localId,
        externalId: local.externalId,
        protectedFields: merge.protectedFields,
        baselineChanged: !sameRecord(local.baseline, merge.baseline, input.fields),
        baseline: merge.baseline,
      });
    }
  }

  for (const [externalId, incoming] of incomingById) {
    if (matched.has(externalId)) continue;
    const fields = pick(incoming.fields, input.fields);
    plan.creates.push({ externalId, fields, baseline: { ...fields } });
  }

  for (const key of resolutions.keys()) {
    if (!usedResolutions.has(key)) {
      const [externalId = '', field = ''] = key.split('\u0000');
      throw new SyncPlanError(
        'UNKNOWN_RESOLUTION',
        externalId,
        `No open conflict for ${field} of external id ${externalId}.`
      );
    }
  }

  plan.summary = {
    create: plan.creates.length,
    update: plan.updates.length,
    unchanged: plan.unchanged.length,
    conflict: plan.conflicts.length,
    archive: plan.archives.length,
    blockedArchive: plan.blockedArchives.length,
    skipped: plan.skipped.length,
  };
  return plan;
}
