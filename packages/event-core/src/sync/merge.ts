/**
 * Three-way field merge.
 *
 * - `base`: the value both sides last agreed on (last imported external value,
 *   or the aggregate version a command was based on).
 * - `local`: the current local value.
 * - `incoming`: the new external value or the value a command wants to set.
 *
 * Rules per field:
 * - incoming == base  → keep local (only the local side changed, or nothing did).
 * - local == base     → take incoming (only the incoming side changed).
 * - local == incoming → keep (both sides made the same change).
 * - otherwise         → conflict; local value is kept until resolved.
 */
export type FieldValue = string | number | boolean | null;

export type FieldRecord = Readonly<Record<string, FieldValue>>;

export interface FieldConflict {
  field: string;
  base: FieldValue;
  local: FieldValue;
  incoming: FieldValue;
}

export interface MergeResult {
  merged: Record<string, FieldValue>;
  /** Fields whose value changes compared with `local`. */
  changedFields: string[];
  /** Fields kept because only the local side modified them. */
  protectedFields: string[];
  conflicts: FieldConflict[];
}

function same(a: FieldValue | undefined, b: FieldValue | undefined): boolean {
  return (a ?? null) === (b ?? null);
}

export function threeWayMerge(
  base: FieldRecord | null,
  local: FieldRecord,
  incoming: FieldRecord,
  fields: readonly string[]
): MergeResult {
  const merged: Record<string, FieldValue> = { ...local };
  const changedFields: string[] = [];
  const protectedFields: string[] = [];
  const conflicts: FieldConflict[] = [];

  for (const field of fields) {
    const baseValue = base ? (base[field] ?? null) : null;
    const localValue = local[field] ?? null;
    const incomingValue = incoming[field] ?? null;

    if (same(localValue, incomingValue)) continue;
    if (base === null) {
      // No common ancestor: never overwrite silently.
      conflicts.push({ field, base: null, local: localValue, incoming: incomingValue });
      continue;
    }
    if (same(incomingValue, baseValue)) {
      protectedFields.push(field);
      continue;
    }
    if (same(localValue, baseValue)) {
      merged[field] = incomingValue;
      changedFields.push(field);
      continue;
    }
    conflicts.push({ field, base: baseValue, local: localValue, incoming: incomingValue });
  }
  return { merged, changedFields, protectedFields, conflicts };
}
