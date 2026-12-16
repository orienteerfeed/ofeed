/**
 * Real-hardware fixture frames.
 *
 * Provenance: the two EF (read SI8+ block 0) frames below derive from the hex
 * dump in a source comment of QuickEvent (`libsiut/src/device/sitask.cpp`,
 * comment above `SiTaskReadCard8::onSiMessageReceived`,
 * https://github.com/Quick-Box/quickevent). Only the raw byte values were
 * used as test input; no QuickEvent code was copied. Personal data removed:
 * the card-holder region 0x20..0x7F of block 0 (card number text and club
 * name) was zeroed, and the CRC was recomputed with OFeed's own `siCrc16`.
 * The original frames carried CRCs `5B F8` and `0C B1`, which OFeed's CRC
 * reproduces on the unredacted bytes (verified once during development; the
 * unredacted bytes are intentionally not stored here).
 */
import { describe, expect, it } from 'vitest';
import { decodeModernCard, modernCardTypeFromBlock0 } from './cards.js';
import { siCrc16 } from './crc.js';
import { SiCommand, decodeFrame } from './frame.js';
import { redactCardHolderData } from './redaction.js';
import {
  ALLOWED_OUTBOUND_COMMANDS,
  createReadoutSession,
  onMessage,
  planAfterBlock0,
} from './session.js';
import { SiStreamParser } from './stream-parser.js';

const hex = (text: string): Uint8Array =>
  Uint8Array.from(
    text
      .trim()
      .split(/\s+/)
      .map(part => Number.parseInt(part, 16))
  );

const ZERO_ROWS = '00 '.repeat(16 * 6);

/** Station 1, card 8,076,003, 9 punches. */
export const QE_FRAME_A = hex(`
  02 ef 83 00 01 00
  85 df c1 9b ea ea ea ea 0c 0f 9c d0 ee ee ee ee
  8c a5 a6 3a 08 2c 09 31 0f 7b 3a e3 0b 17 58 66
  ${ZERO_ROWS}
  60 4a 03
`);

/** Station 4, card 8,226,323, 18 punches. */
export const QE_FRAME_B = hex(`
  02 ef 83 00 04 00
  ad 49 13 9e ea ea ea ea 0d 03 55 1b ee ee ee ee
  8d da 6a 58 11 14 12 33 0f 7d 86 13 07 18 3f 78
  ${ZERO_ROWS}
  66 d0 03
`);

function block0Of(frameBytes: Uint8Array): Uint8Array {
  const decoded = decodeFrame(frameBytes);
  if (!decoded.ok) throw new Error(decoded.error.message);
  return decoded.frame.data.slice(3);
}

describe('QuickEvent-derived EF block 0 frames', () => {
  it('are valid frames with recomputed CRC', () => {
    for (const frame of [QE_FRAME_A, QE_FRAME_B]) {
      expect(frame).toHaveLength(137);
      const crc = siCrc16(frame.subarray(1, 134));
      expect([(crc >> 8) & 0xff, crc & 0xff]).toEqual([frame[134], frame[135]]);
      const messages = new SiStreamParser().push(frame);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({ type: 'frame', cmd: SiCommand.READ_SI8 });
    }
  });

  it('decodes frame A: card 8076003, check Saturday AM 11:09:04 code 15, finish 11:49:14', () => {
    const result = decodeModernCard(new Map([[0, block0Of(QE_FRAME_A)]]));
    if (!result.ok) throw new Error(result.message);
    const card = result.card;
    expect(card.cardNumber).toBe(8076003);
    expect(card.cardType).toBe('SIAC');
    expect(card.punchCount).toBe(9);
    expect(card.punches).toEqual([]);
    expect(card.truncated).toBe(true);
    expect(card.startRaw).toBeNull();
    expect(card.checkRaw).toEqual({
      code: 15,
      cnRaw: 15,
      subsecond256: null,
      secondsOfHalfDay: 40144,
      pm: false,
      dayOfWeek: 6,
      weekCounter: 0,
      ptdHighBit: false,
    });
    expect(card.finishRaw).toMatchObject({
      code: null,
      cnRaw: 0xa5,
      subsecond256: 0xa5,
      secondsOfHalfDay: 42554,
      pm: false,
      dayOfWeek: 6,
      ptdHighBit: true,
    });
  });

  it('decodes frame B: card 8226323, check PM 18:03:07 code 3, finish PM 19:33:44', () => {
    const result = decodeModernCard(new Map([[0, block0Of(QE_FRAME_B)]]));
    if (!result.ok) throw new Error(result.message);
    const card = result.card;
    expect(card.cardNumber).toBe(8226323);
    expect(card.punchCount).toBe(18);
    expect(card.checkRaw).toMatchObject({ code: 3, secondsOfHalfDay: 21787, pm: true });
    expect(card.finishRaw).toMatchObject({ secondsOfHalfDay: 27224, pm: true, ptdHighBit: true });
  });

  it('plans punch blocks from block 0 (series 0x0F, not the E8 CN3 byte)', () => {
    expect(modernCardTypeFromBlock0(block0Of(QE_FRAME_A))).toBe('SIAC');
    expect(planAfterBlock0('SI8', block0Of(QE_FRAME_A))).toEqual({
      ok: true,
      cardType: 'SIAC',
      blocks: [4],
    });
    expect(planAfterBlock0('SI8', block0Of(QE_FRAME_B))).toMatchObject({ blocks: [4] });
  });

  it('drives the session to request block 4 after block 0', () => {
    const parser = new SiStreamParser();
    const detection = { type: 'frame' as const, cmd: 0xe8, data: hex('00 01 0f 7b 3a e3') };
    const detected = onMessage(createReadoutSession(), detection);
    const [reply] = parser.push(QE_FRAME_A);
    if (reply === undefined) throw new Error('expected frame');
    const next = onMessage(detected.state, reply);
    const sent = [...detected.commandsToSend, ...next.commandsToSend].map(bytes =>
      decodeFrame(bytes)
    );
    expect(sent.map(r => (r.ok ? [r.frame.cmd, ...r.frame.data] : null))).toEqual([
      [0xef, 0],
      [0xef, 4],
    ]);
    for (const result of sent) {
      expect(result.ok && ALLOWED_OUTBOUND_COMMANDS.has(result.frame.cmd)).toBe(true);
    }
  });

  it('redaction leaves the header of the fixtures untouched', () => {
    const block = block0Of(QE_FRAME_A);
    expect(redactCardHolderData(block, 'SIAC', 0)).toEqual(block);
  });
});
