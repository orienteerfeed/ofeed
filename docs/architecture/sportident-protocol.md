# SPORTident readout protocol

OFeed reads SPORTident (SI) cards through a BSM readout station in the
**extended protocol** (handshake mode, direct/master). The implementation lives
in `packages/event-core/src/sportident/` and is runtime-independent: it uses
`Uint8Array` only, owns no timers or I/O and can run in the browser (Web
Serial), the server or OFeed Edge/Desk.

SPORTident Reader BT has another protocol over Bluetooth Low Energy, described
in [Reader BT](#reader-bt).

> **Verified against recordings, not on own hardware.** Command codes, frame
> layouts and CRC match the SPORTident PC Programmer's Guide and the code of MeOS
> and QuickEvent. Byte recordings of real stations (see
> [Verification](#verification)) decode to the expected times. OFeed itself has
> not yet been connected to a physical station, Reader BT or printer. Treat the
> first session as an acceptance test.

## Modules

| Module             | Responsibility                                                                                          |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| `crc.ts`           | SI CRC-16                                                                                               |
| `frame.ts`         | Frame encode/decode, control bytes, command codes                                                       |
| `stream-parser.ts` | Incremental byte stream to messages; resync; bounded buffer (default 4096 B)                            |
| `cards.ts`         | Card number/type rules, memory decoders, `toTimingReadout` adapter                                      |
| `redaction.ts`     | GDPR redaction of card-holder data in raw blocks                                                        |
| `session.ts`       | Pure readout state machine (`onMessage`, `onTick`) and handshake helpers                                |
| `duplicates.ts`    | Duplicate readout detection (card number + finish + punch hash)                                         |
| `simulator.ts`     | `SimulatedStation` with fault injection and per-family memory encoders (inverse of the decoders)        |
| `reader.ts`        | `SiReader`: station configuration (direct mode, mode/protocol bytes) + session + parser over a byte sink |
| `reader-bt-messages.ts` | Reader BT message codec, segment reassembly, readout decoder |
| `reader-bt.ts`     | `ReaderBtReader`: settings, card state, readout, retry and beep over a message sink |
| `simulator-link.ts`| `SimulatorLink`: asynchronous, non-re-entrant byte link between `SiReader` and `SimulatedStation`        |

The decoders return raw 12-hour times (`secondsOfHalfDay`, `pm`). Conversion to
absolute time (AM/PM disambiguation, day rollover, zero time) belongs to the
timing engine and is injected through `toTimingReadout(decoded, { resolve })`.

## Wire format

| Byte   | Value  | Meaning                               |
| ------ | ------ | ------------------------------------- |
| STX    | `0x02` | Frame start                           |
| ETX    | `0x03` | Frame end                             |
| ACK    | `0x06` | Acknowledge (raw byte outside frames) |
| NAK    | `0x15` | Negative acknowledge                  |
| DLE    | `0x10` | Escape (basic protocol only)          |
| WAKEUP | `0xFF` | Wakeup                                |

Extended frame: `STX | CMD | LEN | DATA[LEN] | CRC_HI | CRC_LO | ETX`, total
`LEN + 6` bytes, no DLE stuffing. Station replies start DATA with the 2-byte
station code (big-endian). The host prefixes the first command with `FF`
(wakeup) and the parser tolerates leading `FF` and repeated `STX`. A lone
ACK/NAK outside a frame is a one-byte message. A frame with `CMD < 0x80`
(basic protocol) yields `UNSUPPORTED_PROTOCOL`: the operator must switch the
station to extended protocol.

**CRC** over `CMD + LEN + DATA`: polynomial `0x8005`, initial value = first two
input bytes big-endian, then each following big-endian 16-bit word shifted in
MSB-first; an odd trailing byte is padded with `0x00`, an even-length input
processes one extra `0x0000` word. Length 2 returns the two bytes, length 0/1
returns 0. Sent high byte first. Test vectors: `12 34 56`→`BABB`,
`12 32 56`→`BAAF`, `12 34 56 78`→`1E83`, `12 32 56 78`→`1EFB`,
`83 02 00 80`→`BF17`, `EA 05 7E 05 05 05 05`→`B231`, `F0 01 4D`→`6D0A`.

## Commands

| Code | Direction | Meaning                                                                                           |
| ---- | --------- | ------------------------------------------------------------------------------------------------- |
| `F0` | host      | Set master/slave; `4D` = direct                                                                   |
| `83` | host      | Get system value `addr, count`; reply `station(2), addr, values`                                  |
| `82` | host      | Set system value. **Never sent by OFeed.**                                                        |
| `F9` | host      | Beep `count`                                                                                      |
| `B1` | host      | Read SI5; reply LEN `0x82` = station(2) + 128 B                                                   |
| `E1` | host      | Read SI6 block `0..7`; reply LEN `0x83` = station(2) + block(1) + 128 B                           |
| `EF` | host      | Read SI8+ block `0..7`; reply LEN `0x83`                                                          |
| `EA` | host      | Measure the SIAC battery; `05 7E 05 05 05 05`, followed by `EF 03`                                  |
| `E5` | station   | SI5 inserted; DATA `SH SL 00 series CN1 CN0`                                                      |
| `E6` | station   | SI6 inserted; DATA `SH SL CN3 CN2 CN1 CN0`                                                        |
| `E8` | station   | SI8/9/10/11/SIAC/pCard inserted (same layout)                                                     |
| `E7` | station   | Card removed (same layout)                                                                        |
| `D3` | station   | Autosend punch, LEN `0x0D`: `CN1 CN0, SI3..SI0, TD, TH TL, TSS, MEM2..0` — **not supported**     |
| `06` | host      | Raw ACK after a successful readout (station beeps)                                                |

System values: `0x71` mode (`0x05` = readout); `0x74` protocol bits: bit0
extended, bit1 autosend, bit2 handshake, bit4 password, bit7 read after punch.
`parseProtocolConfig` / `parseStationMode` turn them into warnings
(`EXTENDED_PROTOCOL_DISABLED`, `AUTOSEND_ENABLED_UNSUPPORTED`,
`HANDSHAKE_DISABLED`, `NOT_READOUT_MODE`). Autosend mode is unsupported and
reported as a configuration warning.

`D3` belongs to online punches, not to card readout. A firmware note of the radio
dongle (SRR, "SISRR1AP") in circulation describes the same 13-byte record with
other fields at the end: CN1 bit 7 = modified record, TD bits 4/5 = card full and
low battery, and MODE, CNTR, CNTT instead of `MEM2..0`. Its base matches the
guide; no public SPORTident document confirms the modified fields. OFeed does
not use it.

Reply lengths are validated before any indexing (`0x06` detection/removal,
`0x82` SI5, `0x83` block, `0x0D` D3).

## Card numbers and types

- SI5: `series * 100000 + (CN1 << 8 | CN0)`, **except series 0 and 1, which are
  not prefixed**. This follows sireader, QuickEvent and MeOS card5 decoding;
  sportident.js and the MeOS D3 path prefix differently.
- SI6 and newer: 24-bit big-endian number.
- Modern cards: series byte `0x18` (low nibble `01` SI9, `02` SI8, `04` pCard,
  `06` tCard, `0E` fCard, `0F` SI10/SI11/SIAC), number at `0x19..0x1B`. The type
  is derived from block 0 and the number range, never from the `E8` CN3 byte.

| Range                                    | Type                           |
| ---------------------------------------- | ------------------------------ |
| < 500000                                 | SI5                            |
| 500000–999999, 2003000–2003999           | SI6                            |
| 16711680–16777215                        | SI6\*                          |
| 1000000–1999999                          | SI9                            |
| 2000000–2999999 (outside the SI6 range)  | SI8                            |
| 4000000–4999999                          | pCard                          |
| 6000000–6999999                          | tCard (`UNSUPPORTED_CARD`)     |
| 7000000–7999999                          | SI10                           |
| 8000000–8999999                          | SIAC                           |
| 9000000–9999999                          | SI11                           |
| 14000000–14999999                        | fCard (`UNSUPPORTED_CARD`)     |

## Memory layouts

Big-endian. Time `0xEEEE` = no time; a 4-byte record `EEEEEEEE` or `00000000`
is empty.

- **SI5** (one 128-byte block): start `0x13`, finish `0x15`, punch count + 1 at
  `0x17`, check `0x19`; series `0x06`, CN1 `0x04`, CN0 `0x05`. Punches 0–29:
  `CN TH TL` at `0x20 + 16*floor(i/5) + 1 + 3*(i%5)`; punches 30–35: code only
  at `0x20 + 16*(i-30)`. No PTD, so AM/PM is unknown (`pm: null`).
- **SI6** (8 blocks): records `PTD CN PTH PTL`: finish `0x14`, start `0x18`,
  check `0x1C`, clear `0x20`; punch count `0x12`; number `0x0B..0x0D`. Punches
  in blocks 6–7 (64); SI6\* continues in blocks 2–5 (192).
- **SI8 family**: check `0x08`, start `0x0C`, finish `0x10`, count `0x16`,
  series `0x18`, number `0x19..0x1B`, card-holder string from `0x20`. Punch
  start (absolute `block*128 + offset`): SI9 `0x38` max 50, SI8 `0x88` max 30,
  pCard `0xB0` max 20, SI10/SI11/SIAC `0x200` max 128.

**PTD**: bit0 PM; bits 3..1 day of week (`000` Sunday … `110` Saturday, `111`
unknown); bits 5..4 week counter; bit6 = control code bit 8 (code =
`CN + 256 * bit6`, up to 511). In start, finish, check and clear records bit 7
means that CN is the sub-second in 1/256 s instead of a code (firmware 5.49 and
newer, SIAC). It is returned as `subsecond256` with `code: null`; results stay in
whole seconds.

**SIAC battery** (block 3): replacement date `0x3C..0x3E`, voltage `0x47`
(1.9 V + n × 0.09 V), low indicator `0x55` (`AA` good, `6C` low). The voltage is
valid only after the station measured it.

## Readout sequence

Detection (`E5`/`E6`/`E8`) → explicit per-block requests → raw ACK `06`.

| Card           | Requests                                                    |
| -------------- | ----------------------------------------------------------- |
| SI5            | `B1`                                                        |
| SI6            | `E1 00`, `E1 06`, `E1 07` if > 32 punches                   |
| SI6\*          | as SI6, then `E1 02..05` until the punch count is covered   |
| SI8, pCard     | `EF 00`, `EF 01`                                            |
| SI9            | `EF 00`, `EF 01` only if > 18 punches                       |
| SI10/SI11/SIAC | `EF 00`, then `EF 04..07`: `ceil(count / 32)` blocks         |
| SIAC battery   | after the punches `EA 05 7E 05 05 05 05`, then `EF 03`       |

The battery is measured once and only after all punches are read. A refusal, a
timeout (1 s), a damaged reply or a removed card ends the readout normally,
without the battery.

Block `0x08` ("read all") is never used. If `E7` arrives mid-readout the
session emits `READOUT_FAILED { code: 'CARD_REMOVED', partialBlocks }` followed
by `CARD_REMOVED`; received blocks are kept as redacted partial evidence.
Timeouts are driven by `onTick(state, nowMs)`; a timed-out, NAKed or corrupted
reply is retried (`maxRetries`, default 2) and the session sets
`flushInput: true` so the transport drops any half-received frame.

**Destructive operations are out of scope.** The session never sends a card
clear/erase command or `82` (set system value) and exposes no API for it. The
allowed outbound commands are `ALLOWED_OUTBOUND_COMMANDS` (`F0`, `83`, `F9`,
`B1`, `E1`, `EF`, `EA`) plus the raw ACK byte; tests audit every produced command.

## Reader and browser transport

`SiReader.start(now)` sends WAKEUP + `F0 4D` (direct mode) and one
`83 71 04` request covering the mode (`0x71`) and protocol (`0x74`) bytes, then
emits `STATION_CONFIGURED` with warnings (basic protocol, autosend, handshake
off, not in readout mode). Without a reply within `configTimeoutMs` (2 s) it
emits `STATION_NOT_RESPONDING` and still accepts card detections. Afterwards
it forwards messages to the readout session, flushes the parser when the
session asks for it, and writes the session's commands (block requests, ACK).
The caller drives timeouts with `tick(now)`.

The web client (`apps/client/src/lib/sportident/`) connects it to Web Serial
(`navigator.serial.requestPort()`, `open({ baudRate })`, 38400 Bd by default,
4800 selectable) or to the simulator. Web Serial exists only in Chromium-based
desktop browsers on secure origins; Windows may need the vendor USB-serial
driver.

## Reader BT

Implemented from the public
[SPORTident specification](https://docs.sportident.com/developers/reader-bt).

- Supported cards: SI-Card8, 9, 10, 11, SIAC, SI-pCard, ComCard Up (read as SI8)
  and ComCard Pro (read as SI10). Reader BT does not read SI-Card5 and SI-Card6.
- GATT: settings service `bd510001` (read settings `bd510002`), card service
  `bd510011` (card state `bd510012`, card data `bd510013`), all with the suffix
  `-6aec-4628-a146-f3e95bc49e62`. Writes are "with response", one at a time.
- Message: `u16 id | u16 length | payload`, little-endian. Longer messages come in
  segments (`0xA101`; readers send the bytes `01 A1`, the example in the
  specification shows `A1 01`, both are accepted) and are joined up to 8 KiB.
- There is **no application CRC**. Bluetooth checks every packet on the link
  layer; OFeed checks lengths, segment order and that the reply names the card.
- Sequence: subscribe → `0x010C` settings → card in (`0x1101`) → `0x1103` for a
  SIAC (only this reply has the battery), `0x1102` otherwise → `0x1110` OK beep.
  A missing reply is requested once more after 3 s, a damaged one at once.
- Times are milliseconds of the week; the fraction becomes `subsecond256`.
- The complete readout also carries the card holder's data. It is skipped and
  never decoded, returned or logged.
- Web Bluetooth: Chrome or Edge, secure origin. The reader advertises for 20 s
  after the Service/OFF card or any card. It must not be paired in the system.

## GDPR

SI6 (block 0 from `0x30`, block 1) and modern cards (block 0 from `0x20` up to
the punch area, SI10/SI11/SIAC blocks 1–3) may hold the card holder's name,
club, e-mail, phone, address and birthday.

- Decoders never read these regions; `DecodedCard` contains only card number,
  type, raw times, punches and counts.
- Raw evidence (`rawBlocks`, `partialBlocks`) is stored as block bytes with
  those regions zeroed by `redactCardHolderData(block, cardType, blockNumber)`
  and flagged `redacted: true`. CRCs are not recomputed; evidence is not a
  replayable frame. Unknown card types are redacted conservatively (everything
  except the block 0 header).
- Card numbers are pseudonymous identifiers linked to entries; retention
  follows [data protection](../security/data-protection.md).

## Verification

`pnpm --filter @repo/event-core test:coverage` enforces at least 90 % of lines
and 80 % of branches for `src/sportident`, and every line of `crc.ts`.

| Evidence                                                                    | What it proves                                                                   |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Recorded SI5, SI9, SI10, SIAC; station model `0x9198`, firmware 6.57        | BSM7-USB/BSM8-USB family: CRC, configuration, block requests, times, sub-seconds |
| Recorded SI6, SI8; station model `0x9197`, firmware 6.56                    | BSM7-RS232: the same for these cards                                             |
| Two frames from a QuickEvent source comment                                 | SIAC layout                                                                      |
| SIAC message values of a Reader BT, firmware 2.2.0                          | Reader BT records, battery, segments                                             |
| Synthetic messages after the specification                                  | All other Reader BT cards                                                        |
| Simulator and round trips                                                   | SI11, pCard, SI6\*, faults, retries, removal, battery sequence of a BSM          |

Every single-bit error in a recorded block reply is refused by the CRC-16.
SPORTident uses CRC-16 only; there is no CRC-32 in the protocol.

## Unverified items

These points are not confirmed by a recording:

- SIAC battery on a BSM station: the request is the one MeOS and QuickEvent send;
  the guide does not describe `EA`.
- SI11 and pCard on a BSM station: same layout rules as the recorded cards, only
  simulated.

- Basic protocol (DLE stuffing) — rejected rather than decoded.
- Block `0x08` semantics — never requested.
- `E8` CN3 byte as a card-type indicator — ignored.
- SI6\* block order `6, 7, 2, 3, 4, 5`.
- QuickEvent labels fixture A "CARD 10", but its number 8,076,003 and series
  `0x0F` classify it as SIAC by number range; SI10/SI11/SIAC share one layout,
  so decoding is unaffected.

## Sources and licenses

OFeed is GPL-3.0. Code was **reimplemented from protocol facts**; no code was
copied from the GPL/AGPL projects below.

| Source                                                    | License        | Use                                                          |
| --------------------------------------------------------- | -------------- | ------------------------------------------------------------ |
| sireader (Python)                                         | GPL-3.0+       | Cross-check of protocol facts only                           |
| QuickEvent `libsiut`                                      | GPL-2.0        | Protocol facts; two frame dumps used as redacted test input |
| MeOS                                                      | AGPL/GPL       | Cross-check of card-number conventions only                  |
| allestuetsmerweh/sportident.js                            | MIT            | Consulted; no data or code copied                            |
| SPORTident PC Programmer's Guide                          | not public     | Checked against a copy; not stored in this repository        |
| SPORTident Reader BT specification                        | public         | Source of the Reader BT implementation                       |
| lool-ing/sportident                                       | MIT            | Station recordings, personal data removed (`bench-fixtures.test.ts`) |
| open-orienteering/oxygen                                  | AGPL-3.0       | Raw byte values of one Reader BT readout as test input; no code |

Fixture provenance is recorded in the header of
`packages/event-core/src/sportident/fixtures.test.ts`: the QuickEvent frames had
their card-holder region `0x20..0x7F` zeroed and their CRC recomputed with
OFeed's `siCrc16` (the original CRCs `5B F8` and `0C B1` were reproduced first).
