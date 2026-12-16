/**
 * Internal helpers shared by the timing modules. Not part of the public API.
 */

export function assertSafeInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer (got ${String(value)})`);
  }
}

export function assertNullableSafeInteger(name: string, value: number | null): void {
  if (value !== null) assertSafeInteger(name, value);
}

export function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer (got ${String(value)})`);
  }
}

/** Indexed read that fails loudly instead of returning `undefined`. */
export function itemAt<T>(items: ArrayLike<T>, index: number): T {
  const value = items[index];
  if (value === undefined) {
    throw new RangeError(`Index ${index} out of bounds (length ${items.length})`);
  }
  return value;
}

/** Locale-independent, deterministic string ordering (UTF-16 code units). */
export function compareStrings(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
