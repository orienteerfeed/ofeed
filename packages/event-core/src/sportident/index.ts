/**
 * SPORTident BSM extended-protocol support: CRC, frames, stream parsing, card
 * memory decoding, readout session, duplicate detection and a simulator, and
 * the Reader BT (Bluetooth Low Energy) message protocol.
 *
 * Runtime-independent: `Uint8Array` only, no Node Buffer, DOM, clocks or
 * randomness. See docs/architecture/sportident-protocol.md.
 */
export * from './crc.js';
export * from './frame.js';
export * from './stream-parser.js';
export * from './cards.js';
export * from './redaction.js';
export * from './session.js';
export * from './duplicates.js';
export * from './simulator.js';
export * from './timing-adapter.js';
export * from './reader.js';
export * from './simulator-link.js';
export * from './reader-bt-messages.js';
export * from './reader-bt.js';
