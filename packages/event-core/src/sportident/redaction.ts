/**
 * GDPR: removal of card-holder personal data from raw card memory.
 *
 * SI6 and modern cards may store the owner's name, club, e-mail, phone,
 * address and birthday. Raw evidence kept by OFeed is the read block with those
 * regions zeroed. CRCs are not recomputed: redacted bytes are evidence of what
 * timing data was read, not a replayable frame.
 */
import {
  BLOCK_SIZE,
  MODERN_LAYOUTS,
  SIAC_BATTERY_BLOCK,
  SiacBatteryOffsets,
  type SiCardType,
} from './cards.js';

/** Redacted copy of one card memory block. */
export interface RedactedBlock {
  blockNumber: number;
  bytes: Uint8Array;
  redacted: true;
}

/** Half-open byte ranges `[from, to)` within one block. */
type Ranges = ReadonlyArray<readonly [number, number]>;

const WHOLE_BLOCK: Ranges = [[0, BLOCK_SIZE]];
const NOTHING: Ranges = [];
/** Card-holder data of modern cards starts at 0x20 of block 0. */
const MODERN_HOLDER_START = 0x20;
const SI6_HOLDER_START = 0x30;
/** SIAC battery block: only the battery date, voltage and low indicator stay. */
const BATTERY_BLOCK_REDACTED: Ranges = [
  [0, SiacBatteryOffsets.BATTERY_DATE],
  [SiacBatteryOffsets.BATTERY_DATE + 3, SiacBatteryOffsets.VOLTAGE],
  [SiacBatteryOffsets.VOLTAGE + 1, SiacBatteryOffsets.LOW_INDICATOR],
  [SiacBatteryOffsets.LOW_INDICATOR + 1, BLOCK_SIZE],
];

function modernRanges(cardType: SiCardType, blockNumber: number): Ranges {
  if (cardType === 'SIAC' && blockNumber === SIAC_BATTERY_BLOCK) return BATTERY_BLOCK_REDACTED;
  const layout = MODERN_LAYOUTS[cardType];
  if (layout === undefined) {
    // Unsupported or unknown layout: keep only the header of block 0.
    return blockNumber === 0 ? [[MODERN_HOLDER_START, BLOCK_SIZE]] : WHOLE_BLOCK;
  }
  const blockStart = blockNumber * BLOCK_SIZE;
  const from = Math.max(blockStart, blockNumber === 0 ? MODERN_HOLDER_START : blockStart);
  const to = Math.min(blockStart + BLOCK_SIZE, layout.punchStart);
  if (to <= from) return NOTHING;
  return [[from - blockStart, to - blockStart]];
}

function si6Ranges(cardType: SiCardType, blockNumber: number): Ranges {
  if (blockNumber === 0) return [[SI6_HOLDER_START, BLOCK_SIZE]];
  if (blockNumber === 1) return WHOLE_BLOCK;
  if (blockNumber >= 6) return NOTHING;
  // Blocks 2..5 hold punches only on SI6*; on SI6 their content is not used.
  return cardType === 'SI6_STAR' ? NOTHING : WHOLE_BLOCK;
}

/** Byte ranges of `blockNumber` that may contain card-holder data. */
export function cardHolderRanges(cardType: SiCardType | null, blockNumber: number): Ranges {
  if (cardType === 'SI5') return NOTHING;
  if (cardType === 'SI6' || cardType === 'SI6_STAR') return si6Ranges(cardType, blockNumber);
  if (cardType === null) {
    return blockNumber === 0 ? [[MODERN_HOLDER_START, BLOCK_SIZE]] : WHOLE_BLOCK;
  }
  return modernRanges(cardType, blockNumber);
}

/**
 * Returns a copy of `block` with every card-holder region zeroed. An unknown
 * card type (`null`) is redacted conservatively (everything except the
 * block 0 header).
 */
export function redactCardHolderData(
  block: Uint8Array,
  cardType: SiCardType | null,
  blockNumber: number
): Uint8Array {
  const copy = block.slice();
  for (const [from, to] of cardHolderRanges(cardType, blockNumber)) {
    copy.fill(0, Math.min(from, copy.length), Math.min(to, copy.length));
  }
  return copy;
}

/** Redacts all blocks, in ascending block order. */
export function redactBlocks(
  blocks: ReadonlyMap<number, Uint8Array>,
  cardType: SiCardType | null
): RedactedBlock[] {
  return [...blocks.entries()]
    .sort(([a], [b]) => a - b)
    .map(([blockNumber, bytes]) => ({
      blockNumber,
      bytes: redactCardHolderData(bytes, cardType, blockNumber),
      redacted: true as const,
    }));
}
