/**
 * Canonical JSON and a stable, non-cryptographic hash used to detect whether
 * the input dataset of a start list generation changed.
 *
 * The hash is for change detection and reproducibility records only. It is
 * NOT collision resistant against an adversary and must never be used for
 * integrity protection, signatures or secrets.
 */

export const INPUT_HASH_ALGORITHM = 'cyrb64x2';

const MAX_DEPTH = 64;

/**
 * Serializes a JSON-like value with object keys sorted by UTF-16 code units,
 * so two objects that differ only in key order produce the same string.
 *
 * - `undefined` object properties are omitted, `undefined` array items become `null`.
 * - Non-finite numbers become `null` (as in `JSON.stringify`); `-0` becomes `0`.
 * - Functions, symbols, bigints, cyclic or deeper than 64 levels structures
 *   are programming errors and throw a `TypeError`.
 */
export function canonicalJson(value: unknown): string {
  return serialize(value, 0);
}

function serialize(value: unknown, depth: number): string {
  if (depth > MAX_DEPTH) {
    throw new TypeError('canonicalJson: structure is too deep or cyclic');
  }
  if (value === null) {
    return 'null';
  }
  switch (typeof value) {
    case 'string':
      return JSON.stringify(value);
    case 'number':
      return Number.isFinite(value) ? JSON.stringify(value) : 'null';
    case 'boolean':
      return value ? 'true' : 'false';
    case 'object':
      break;
    default:
      throw new TypeError(`canonicalJson: unsupported value of type ${typeof value}`);
  }
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    return `[${items.map(item => (item === undefined ? 'null' : serialize(item, depth + 1))).join(',')}]`;
  }
  const entries: [string, unknown][] = Object.entries(value);
  const parts = entries
    .filter(([, item]) => item !== undefined)
    .sort(([left], [right]) => compareCodeUnits(left, right))
    .map(([key, item]) => `${JSON.stringify(key)}:${serialize(item, depth + 1)}`);
  return `{${parts.join(',')}}`;
}

/** Locale-independent string ordering (UTF-16 code units). */
export function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

/** cyrb53 core (public domain, bryc) returning both 32-bit halves. */
function cyrb64(input: string, seed: number): [number, number] {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let index = 0; index < input.length; index += 1) {
    const ch = input.charCodeAt(index);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return [h2 >>> 0, h1 >>> 0];
}

function hex32(value: number): string {
  return value.toString(16).padStart(8, '0');
}

/** 128-bit (two seeded 64-bit cyrb runs) hex digest of a string. */
export function hashString(input: string): string {
  const [a, b] = cyrb64(input, 0);
  const [c, d] = cyrb64(input, 0x9e3779b9);
  return `${hex32(a)}${hex32(b)}${hex32(c)}${hex32(d)}`;
}

/** Stable hash of a JSON-like value, insensitive to object key order. */
export function stableHash(value: unknown): string {
  return hashString(canonicalJson(value));
}
