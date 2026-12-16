# 0033: Receipts on network printers with ePOS-Print

- Status: proposed
- Date: 2026-12-16
- Deciders: pending
- Issue / spec: [Readout result and split receipt](../../specs/readout-result.md)

## Context

Organizers want to print split receipts on a printer in the event network. Most
network receipt printers take ESC/POS on TCP port 9100. A web page cannot open a
TCP connection. Epson printers additionally offer ePOS-Print: XML over HTTP,
which a page can call. [0032](0032-reader-bt-and-receipt-printers.md) chose
browser APIs over a local helper application.

## Considered options

1. ePOS-Print from the page: nothing to install, Epson only.
2. A relay on the OFeed server to port 9100: works only for a server in the event
   network, and lets a user make the server connect to any address (SSRF).
3. A local bridge or the `ofeed-desk` application as a light readout client: works
   with port 9100 of any printer, has to be installed. Desk already sends
   ESC/POS to port 9100, but cannot read SPORTident cards yet.
4. Only document that a printer installed in the system works through the browser.

## Decision

- Option 1 as a third output of the readout page, next to option 4 for all other
  network printers. Option 2 is rejected.
- Option 3 is the way for direct printing to port 9100. It belongs to
  `ofeed-desk` and needs the SPORTident protocol there first;
  `packages/event-core` has it without I/O. It is not part of this change.
- The receipt is sent as an `<image>`, so accents do not depend on the printer.
  The text mode is not offered: a network is fast enough for images.
- The request has exactly the headers of the Epson manual, because the printer
  has to allow each of them in the CORS preflight.
- The request is declared as local (`targetAddressSpace`), so a page on HTTPS may
  call a printer on HTTP in Chrome and Edge once the operator allows it.
- The address is stored in the browser with the other printer settings.

## Consequences

- No new dependency and no server change. OFeed learns neither the address nor
  the receipt sent to the printer.
- The printer reports its state, so the page can say that paper ran out.
- Unencrypted HTTP carries the name, club and result within the event network.
- The CORS behavior of real printers is not documented by Epson and not verified
  here; no printer was available.

## References

- [ePOS-Print XML User's Manual, Rev. AJ](https://files.support.epson.com/pdf/pos/bulk/epos-print_xml_um_en_revaj.pdf)
- [TM-T20IV Technical Reference Guide](https://files.support.epson.com/pdf/pos/bulk/tm-t20iv_trg_en_rev_d.pdf)
- [Local Network Access](https://developer.chrome.com/blog/local-network-access)
