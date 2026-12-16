/**
 * Duplicate readout detection.
 *
 * Re-inserting the same card into the readout station produces an identical
 * memory image. A readout is a duplicate when card number, finish record and
 * punch signature match a readout seen before.
 */
import type { DecodedCard, SiTimeRecord } from './cards.js';

export type DuplicateStatus = 'NEW' | 'DUPLICATE';

export interface DuplicateCheck {
  status: DuplicateStatus;
  /** Stable key: `si:<cardNumber>:<finish>:<punch hash>`. */
  key: string;
}

function recordKey(record: SiTimeRecord | null): string {
  if (record === null) return '-';
  return [
    // A sub-second CN byte is part of the stored record as well.
    record.code ?? record.cnRaw ?? '',
    record.secondsOfHalfDay ?? '',
    record.pm === null ? '' : Number(record.pm),
    record.dayOfWeek ?? '',
    record.weekCounter ?? '',
  ].join('.');
}

/** 32-bit FNV-1a hash of a string's UTF-16 code units, as 8 hex digits. */
export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Stable signature of the punches (codes and raw times, in order). */
export function punchSignature(card: DecodedCard): string {
  return fnv1a32(`${card.punchCount}|${card.punches.map(recordKey).join(',')}`);
}

/** Duplicate key of a decoded readout. */
export function readoutKey(card: DecodedCard): string {
  return `si:${card.cardNumber}:${recordKey(card.finishRaw)}:${punchSignature(card)}`;
}

/**
 * In-memory duplicate detector. Seed it with keys of readouts already stored
 * (e.g. after a restart) to keep detection stable across sessions.
 */
export class DuplicateReadoutDetector {
  private readonly seen: Set<string>;

  constructor(knownKeys: Iterable<string> = []) {
    this.seen = new Set(knownKeys);
  }

  get size(): number {
    return this.seen.size;
  }

  /** Records the readout and reports whether it was already seen. */
  check(card: DecodedCard): DuplicateCheck {
    const key = readoutKey(card);
    if (this.seen.has(key)) {
      return { status: 'DUPLICATE', key };
    }
    this.seen.add(key);
    return { status: 'NEW', key };
  }

  /** Forgets a readout, e.g. when its result was deleted by an operator. */
  forget(key: string): boolean {
    return this.seen.delete(key);
  }
}
