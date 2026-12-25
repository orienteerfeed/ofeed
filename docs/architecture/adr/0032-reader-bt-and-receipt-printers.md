# 0032: Reader BT and direct receipt printing in the browser

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Readout result and split receipt](../../specs/readout-result.md)

## Context

The readout page knows BSM stations over Web Serial only and prints through the
browser. Organizers also use SPORTident Reader BT (Bluetooth Low Energy, its own
message protocol) and receipt printers that should print as soon as a card is
read, without a dialog. A web page cannot address an installed printer, and
code pages for accents differ between printers.

## Considered options

1. A local helper application for devices and printers: works with everything,
   but has to be built, signed, installed and updated on macOS and Windows.
2. Browser APIs: Web Bluetooth for Reader BT, Web Serial for printers with a
   serial port, the browser print for all other printers.

## Decision

- Option 2. `ReaderBtReader` in `packages/event-core` implements the published
  Reader BT protocol without I/O and emits the same events as `SiReader`, so
  everything after the reader is shared. The client has a thin Web Bluetooth
  transport. No dependency is added; the used subset of both browser APIs is
  declared in the client.
- A receipt is laid out once as lines of a fixed character grid (48 columns on
  80 mm, 32 on 58 mm). The browser print and ESC/POS output render the same
  lines.
- ESC/POS output is an image by default, so accents do not depend on the code
  page of the printer. A text mode without accents is the fast alternative for
  slow serial lines.
- Printer settings belong to the browser (`localStorage`), not to the event: the
  printer stands next to the readout device.
- The host only reads from stations and cards. The outbound messages of both
  protocols are allow-listed and audited by tests.

## Consequences

- Reader BT and direct printing need Chrome or Edge; Firefox and Safari keep the
  simulator and the browser print.
- The operator connects the devices after each opening of the page, as the
  browser asks for consent.
- A USB printer installed only as a system printer has no serial port and uses
  the browser print; printing without a dialog needs `--kiosk-printing`.
- Bluetooth Low Energy printers are not supported: they have no common protocol.
- Network printers were added in [0033](0033-network-receipt-printers.md).
