# Readout result and split receipt

- Status: implemented
- Issue: pending
- Owner: pending
- Related ADRs: [0022](../architecture/adr/0022-event-data-source.md),
  [0024](../architecture/adr/0024-voiding-card-readouts.md),
  [0032](../architecture/adr/0032-reader-bt-and-receipt-printers.md),
  [0033](../architecture/adr/0033-network-receipt-printers.md)
- Related specs: [IOF XML 3.0 export](iof-xml-export.md)

## Goal and non-goals

A card readout at the finish must set the competitor's result the same way an
uploaded IOF XML 3 `ResultList` does: status (OK, MissingPunch, DidNotFinish,
DidNotStart, …), start, finish, time and splits. The readout operator must see
at once how the run ended and why it failed, and may print the split receipt
for the competitor.

Non-goals: Bluetooth Low Energy printers (no common protocol), clearing the SI card (never done) and
team/relay evaluation. Radio (SRR) punches only add splits and mark the
finish as awaiting readout; they never set OK or a fault.

## Current behavior and proposed behavior

Before: `timing.readout.record` stored the evidence (`CardReadout`) and matched
the card to a competitor, but never touched status, times or splits. The
competitor stayed `Inactive`, the GraphQL subscription published nothing new
and the readout page only showed "Assigned".

After:

1. An `ASSIGNED` readout (on record or on manual `readout.assign`) is evaluated
   by the event-core timing engine (`evaluateCompetitor`) against the class
   course in the same transaction, using the event ruleset (fallback
   `RECREATIONAL_2026`), timing precision, start mode and the competitor's
   referee decisions. A `result.decision.record` re-evaluates the latest
   readout of the competitor.
   The effective readout of a competitor is the one with the latest `readAt`.
   A readout that arrives later but was read earlier (an offline workstation
   uploading old reads) is stored as evidence and does not replace the newer
   result. Assigning a readout that already belongs to another competitor moves
   it: the former competitor first gets the result without it (previous readout,
   else the snapshot before the first readout), and both competitors are
   published.
2. The competitor gets `status`, `startTime` (card start, else kept),
   `finishTime`, `time` (whole seconds) and its splits replaced by the course
   splits (missing controls with `time = null`). Changes go to the competitor
   protocol (origin `FINISH`).
3. After commit OFeed publishes `competitorUpdated`, `competitorsByClassUpdated`
   for every touched class and the winner notification.
4. The readout page shows a split receipt of the newest readout read on this
   device (else the newest in OFeed) with a coloured status banner, the time,
   the place, localized reasons, the check, start and finish time and the
   split table; any row of either table opens its receipt. The check time is
   shown as read from the card (a dash without one) and never affects the
   result. "Print splits after readout" (stored per browser) prints
   the receipt of each card as soon as OFeed evaluated it; "Print" prints on
   demand.
5. A station is a BSM over USB (Web Serial), SPORTident Reader BT (Web
   Bluetooth) or the simulator
   ([protocol](../architecture/sportident-protocol.md)).

## Acceptance criteria

- All controls punched in order with a finish: `OK` with official time.
- A missing control: `MissingPunch`; reason `MISSING_CONTROL` names the
  control code and course position; the split row says "Missing".
- No finish punch: `DidNotFinish` with reason `MISSING_FINISH`.
- Empty card (no start, finish or punches) and no status decision:
  `DidNotStart` with reason `EMPTY_CARD`.
- Statuses set by the organizer or a referee are never overwritten by a
  readout: `NotCompeting`, `Disqualified`, `SportingWithdrawal`,
  `DidNotEnter`, `Cancelled`, `Moved`, `MovedUp`. Times and splits are still
  taken from the card; the receipt says `STATUS_KEPT` and what the card alone
  would give. A competitor marked `DidNotStart` who has a card with punches is
  evaluated normally.
- `ACCEPT_MISSING_PUNCH` decisions make the missing control "Accepted";
  `SET_STATUS` decisions win over the card.
- Course variants: the variant with the fewest faults is used. Consecutive
  `randomOrder` controls are a free-order group. ScoreO classes and classes
  without a course are not checked against controls: the status comes from
  start and finish (OK when both exist), the splits are the card punches in
  card order and no punch counts as extra (`NO_COURSE` for a missing course).
- A start punch without a start list entry is used silently (no
  `NO_SCHEDULED_START` reason).
- The receipt notes when the stored status differs from what the card gives
  (kept organizer status, or a later manual change).
- Event data source `QUICKEVENT`, `MEOS` or `IOF_XML`: the timing software owns
  results (ADR 0022). The readout page is closed and says why; the server
  refuses `timing.readout.record` and `readout.assign` (`NOT_SUPPORTED`), the
  refused command stays in the journal of the device. Readouts stored before the
  source changed are evaluated for the receipt but write nothing
  (`EXTERNAL_RESULTS`). Removing one still works over the API. Sources `OFEED`, `ORIS` and
  unconfigured events are written.
- Duplicate readouts (same content) and unknown or ambiguous cards change no
  result.
- `GET …/readouts` items carry the competitor's current `status` and `time`.

## Split receipt

The content follows the receipts of QuickEvent and MeOS: event; name and
registration; class, course length and climb; club; card, check time, "rental
card"; start and finish; one row per control with the split, its place, the leg,
its place and the loss; the finish leg; status and time; reasons of a fault;
for an OK result the current place of the finished, time behind the leader, loss
to the best splits and pace; extra punches; SIAC battery; time of the readout.

- Places and losses compare with the OK results of the class stored at that
  moment, in whole seconds. Equal times share a place. The loss is the difference
  to the best leg. Best legs and best split places are bold.
- Runs on another course variant count only on the same legs; a place by the
  split time needs the same controls from the start.
- A missing control has no place, nor has the leg after it. Without all legs there
  is no loss to the best splits.
- "Of N": competitors of the class with a finish time.
- Battery: voltage and verdict for a SIAC whose reader reported it. The verdict is
  the low indicator of the card, else below 2.445 V (the limit of MeOS).
- QuickEvent's "bad check" needs a limit OFeed does not have; only the check time is
  printed.
- A card without a competitor prints its punches.

## Automatic printing

- Every card read on the device while the option is on is printed once, in the
  order of reading, also when several cards are read before the first result.
- A readout saved during a running synchronization is sent right after it, not at
  the next interval.
- A card not evaluated within 2 minutes, or a failed print, is named on the page
  and can be printed by hand.
- Cards read while the option was off and removed readouts are not printed.

## Removing a readout

- Every readout row (this device and OFeed) and the receipt have "Remove"
  for users with `timing.readout`. A confirmation dialog names the card and
  competitor, says that status, start, finish, time and splits return to the
  state before the readout, that organizer statuses stay, and takes an
  optional reason.
- The command `readout.void` goes through the offline journal. The readout
  disappears from the page at once and from OFeed's list after the sync.
- When the removed readout set the result, the previous readout of the
  competitor sets it again; without one, the result stored before the first
  readout returns (ADR 0024). Removing an older readout, a duplicate or an
  unknown card changes no result.
- The same card can be read again after removal.
- "Delete all event data" deletes the readouts, punches and referee decisions
  for good. The command log keeps the processed commands, so a repeated upload
  does not bring a readout back. Readouts stored in the browser of the readout
  device stay there; one not yet uploaded appears in OFeed after its sync.

## Edge cases

- A punch of a replacement unit is evaluated as the control it stands for; the
  stored evidence keeps the punched code. A change of courses or codes
  re-evaluates stored readouts ([courses and controls](course-management.md)).
- Unreadable stored evidence: nothing is written, the receipt has no result.
- Ruleset not allowing the evidence precision: evaluated without the
  precision check.
- Unknown ruleset id: `RECREATIONAL_2026` with a warning log.
- Readout still in the local journal: the receipt panel waits ("Waiting for
  OFeed…") and polls every second until OFeed knows the command id.
- Storage blocked: printing stays manual.

## API and data changes

- Migration `20261215100000_card_readout_void`: `CardReadout.resultBefore`,
  `voidedAt`, `voidedById`, `voidReason`, status `VOIDED` (ADR 0024).
- Command `readout.void` (`readoutCommandId`, `reason`); `GET …/readouts`
  hides voided readouts unless `status=VOIDED`.
- `GET /rest/v1/operations/events/{eventId}/readouts/{readoutId}/receipt`
  (`results.read`; `readoutId` is the readout id or its `commandId`): card
  content, competitor (name, class, club, bib, registration), and for an
  assigned readout `result` (stored and evaluated status, `statusKept`,
  `resultsWritten`, course, start/finish/official time in ms, place and time
  behind among OK results of the class, splits with state, extra punches,
  reason codes). `404` for readouts of another event. Also `rentalCard`,
  `card.cardType`, `card.battery`, and in `result` `finishedCount`, `finishLeg`,
  `lossToBestSplitsMs`, `paceMsPerKm` and per split `place`, `legPlace`,
  `legLossMs`.
- `timing.readout.record`: optional `evidence.battery` (`voltageMv`, `low`,
  `batteryDate`), stored in the existing JSON column; no migration.
- `GET …/readouts`: `competitor.status`, `competitor.time`.
- OpenAPI and the Postman folder "11c - Offline operations" are updated.

## Privacy

The receipt shows the competitor's name, club and registration number to
event staff with `results.read`, as the result list does. The receipt printed for
the competitor has the registration number, as in QuickEvent and MeOS. Receipts
sent to a network printer travel unencrypted within the event network; use a network
of the organizers, not a public one. They do not pass through the OFeed server.
Receipts left at the finish should be disposed of as other paper with personal data. The
battery state is data of the card, not of a person. Card evidence stays as before (no holder
data, ADR on evidence retention unchanged).

## Printing

Settings are kept per browser (`ofeed.readout.printer`); "Test print" prints an
invented receipt. Paper: 80 mm (72 mm printed, 576 dots, 48 columns) or 58 mm
(48 mm, 384 dots, 32 columns).

| Connection of the printer                                      | Print method           | Dialog                               |
| -------------------------------------------------------------- | ---------------------- | ------------------------------------ |
| Installed in the system (USB, network, driver)                 | Through the browser    | yes; no with `--kiosk-printing`      |
| RS-232, USB with a virtual COM port                            | Directly (ESC/POS)     | no                                   |
| Bluetooth (classic, SPP), paired in the system; Chrome 117+    | Directly (ESC/POS)     | no                                   |
| Network, Epson with ePOS-Print                                 | To a network printer   | no                                   |
| Network, only TCP port 9100                                    | Through the browser, installed in the system | as above       |

- Unattended browser print: make the receipt printer the default and start Chrome
  or Edge with `--kiosk-printing` (macOS, zsh:
  `open -a "Google Chrome" --args --kiosk-printing`; Windows, PowerShell:
  `& "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing`).
  All windows of the browser have to be closed first.
- The page has the exact height of the receipt; CSS has no automatic height
  (`80mm auto` is not valid). A4 printers print a narrow column.
- Port names: `/dev/cu.*` on macOS, `COMn` on Windows; the browser lists both.
- ESC/POS commands: `ESC @`, `ESC E`, `GS !`, `GS v 0`, `ESC d`, `GS V 66`. The
  width fits the Epson TM-T20 family. PRP-085III is not verified: no command
  reference was found. No printer was available for a physical test.
- Network printer (ePOS-Print XML over HTTP, device ID `local_printer`):
  - Supported by Epson among others: TM-T20III and TM-T20IV (Ethernet models),
    TM-T20II with a network interface board (UB-E04, UB-R04 or UB-R05, see the
    manual of the board), TM-m30, TM-T88VI and
    newer. TM-T20II with USB or RS-232 only is not.
  - Set-up: open `http://<printer address>/`, enable ePOS-Print (off by default on
    most models), restart the printer, give it a fixed address, enter the address
    on the readout page and make a test print. Chrome and Edge ask for access to
    the local network; without the consent the printer is "not responding".
  - The address is an IP address or a host name, with an optional port and
    `http://` (default) or `https://`.
  - TM-T20IV has "https redirect" on by default; whether it applies to ePOS-Print
    is not documented. If the printer does not respond, turn it off in the web
    settings, or enter `https://<address>` and make the browser trust the
    certificate of the printer first.
  - The page has to be on HTTPS (or localhost). Safari and Firefox block a printer
    on HTTP from a page on HTTPS.
  - The printer confirms each receipt. Paper out, an open cover, no answer and an
    unconfirmed print are named; other failures show the code of the printer. An
    unconfirmed print is not repeated, because the receipt may be printed.
  - No physical network printer was tested, including its CORS answer.
- At 9600 Bd a graphic receipt takes about a minute. Set a higher speed in the
  printer or use the text mode.

## Test plan

- event-core: `readoutWritesResults` per data source; the readout protocols
  ([verification](../architecture/sportident-protocol.md#verification)).
- server: `readout-result.test.ts` (OK, MissingPunch with reason, DNF, DNS on
  empty card, DNS replaced by evidence, kept NC/DSQ/withdrawal, decisions,
  variants, free order, no course, written fields and splits, external source,
  unreadable evidence, re-evaluation), handler wiring in
  `operations.service.test.ts`, receipt service and route tests, class
  publication helper, `split-standings.test.ts`.
- client: `ReadoutReceiptCard.test.tsx` (banner tones, reasons, kept status,
  unassigned card, escaped print HTML, frame printing, stored option) and
  `ReadoutPage.test.tsx` (result column, receipt selection, automatic print);
  `receipt-layout.test.ts` (content, widths in all languages),
  `receipt-print-queue.test.ts`, `escpos.test.ts`, `epos-printer.test.ts`, `station-controller.test.ts`
  (serial, Bluetooth).
- browser: `e2e/event-readout.spec.ts` reads two cards over a fake Reader BT and
  checks the image sent to a fake printer; a fake ePOS-Print printer on its own
  origin checks the preflight, the error "out of paper" and the image.
- Manual: simulator readout on a local event; a real station and receipt
  printer are not verified.

## Rollout and open questions

- Readouts delivered as punches (`POST …/punches`, `source: READOUT`) take
  the status from the same evaluation when a new finish punch arrives
  (`evaluateCardPunches`); their splits are still projected per punch, so a
  missing control has no split row (the web readout writes it with an empty
  time), and a later change of the same card does not re-evaluate the status.
- Over-time (`timeLimitMs`) is not evaluated: OFeed has no class time limit
  yet.
