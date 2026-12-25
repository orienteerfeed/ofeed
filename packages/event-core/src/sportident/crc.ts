/**
 * SPORTident extended-protocol CRC-16.
 *
 * Reimplemented from the publicly documented algorithm (see
 * docs/architecture/sportident-protocol.md). Input is `CMD + LEN + DATA`
 * (STX and ETX excluded). Polynomial 0x8005, initial value = the first two
 * input bytes big-endian, then every following 16-bit big-endian word is
 * shifted in MSB-first. An odd trailing byte is padded with 0x00; an
 * even-length input processes one extra 0x0000 word at the end.
 */

const POLYNOMIAL = 0x8005;

/** Computes the SPORTident CRC-16 of `input`. Returns a value in 0..0xFFFF. */
export function siCrc16(input: Uint8Array): number {
  const count = input.length;
  if (count < 2) {
    return 0;
  }
  let crc = ((input[0] ?? 0) << 8) | (input[1] ?? 0);
  if (count === 2) {
    return crc;
  }
  let index = 2;
  for (let remaining = count >> 1; remaining > 0; remaining -= 1) {
    let value: number;
    if (remaining > 1) {
      value = ((input[index] ?? 0) << 8) | (input[index + 1] ?? 0);
      index += 2;
    } else if ((count & 1) === 1) {
      value = (input[index] ?? 0) << 8;
    } else {
      value = 0;
    }
    for (let bit = 0; bit < 16; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = (crc << 1) & 0xffff;
        if ((value & 0x8000) !== 0) {
          crc += 1;
        }
        crc ^= POLYNOMIAL;
      } else {
        crc = (crc << 1) & 0xffff;
        if ((value & 0x8000) !== 0) {
          crc += 1;
        }
      }
      value = (value << 1) & 0xffff;
    }
  }
  return crc & 0xffff;
}

/** CRC as the two bytes sent on the wire (high byte first). */
export function siCrcBytes(input: Uint8Array): Uint8Array {
  const crc = siCrc16(input);
  return Uint8Array.of((crc >> 8) & 0xff, crc & 0xff);
}
