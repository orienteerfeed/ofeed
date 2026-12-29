# Radio punch field-test fixes

- Status: implemented, not yet verified against a real MeOS
- Issue: none (requested without issues)
- Owner: pending
- Related: [punch ingestion](punch-ingestion.md), [live device status](live-device-status.md)

## Goal and non-goals

Fix four findings from a field test with a YAROC radio station and MeOS.

Non-goals: forwarding unmatched cards, changing how a MOP upload overwrites results, a push
subscription for punches, and a retention policy for the punch ledger.

## Behavior before the change

1. A YAROC punch never reached MeOS. `GET /mip` dropped `origin=IT` rows and `punch_store`, and
   rendered no `<p>` for radio punches. MOP is MeOS to OFeed only.
2. No screen or API listed received punches.
3. The MeOS device showed offline: only `POST /mop` refreshed it, MIP polls did not.
4. The changes report showed the `punch_store` JSON as stored.

## Acceptance criteria

- [x] AC-01: a matched SRR punch is returned by MIP once per `lastid` cursor as
      `<p code card time [type]>`. `time` is tenths of a second since midnight in the event time
      zone; `type` is `start`, `finish` or `check` for codes 0, -1 and -2.
- [x] AC-12: a matched SRR punch is returned also when the competitor's result is
      already closed. The result itself is not changed.
- [x] AC-02: a punch row does not emit a competitor `<entry>`; MOP-origin changes stay suppressed.
- [x] AC-07: changes logged with origin `IT` (MeOS and file uploads) are never returned by MIP,
      except radio punches.
- [x] AC-08: a competitor MeOS already knows (numeric MeOS ID) gets name, class and only the fields
      changed in OFeed; others get a full entry. Start time and note changes are forwarded.
- [x] AC-09: status uses MeOS codes (`NS`, `MP`, `DQ`, `NF`, `MX`, `NC`, `CC`, `OK`, `UN`). A
      check-in (`Active`) is sent as a `type="check"` punch and clears an earlier DNS.
- [x] AC-10: a MOP upload with unknown status does not undo `Active` in OFeed.
- [x] AC-11 ([#723](https://github.com/orienteerfeed/ofeed/issues/723)): a DNS changed at the start
      to OK, late start or back to unchecked is cleared in MeOS (`<status>UN</status>`).
- [x] AC-03: a punch superseded before the next poll is still forwarded.
- [x] AC-04: a successful authenticated MIP poll refreshes the MeOS device without changing upload
      metrics. Telemetry failure never changes the XML response.
- [x] AC-05: the event owner or admin sees radio punches, including unmatched cards, newest first,
      filtered by control, card, device or unmatched, refreshed every 5 s.
- [x] AC-06: the changes report, its competitor dialog, filters, sorting and exports show a
      localized punch label. An unreadable value is shown unchanged.

## Edge cases

- Unmatched cards and late radio punches ignored on a closed result have no changelog row, so they
  are not forwarded. A card assigned later creates the row and the punch is forwarded then.
- READOUT punches are not forwarded.
- A YAROC code is a finish, start or check only when it equals the code in the event reception
  settings (defaults: check 3, start 1, finish 2). Otherwise it is an ordinary control.
- A MOP upload can still overwrite status and splits, and supersedes ledger punches, if MeOS sends
  a competitor before it has polled the punch.
- MeOS accepts a changed name only if at least two name parts still match. Otherwise it creates a
  second competitor when "Allow entry" is on, or rejects the entry when it is off. Keep it off.
- A numeric competitor `externalId` is taken to be the MeOS ID, which holds when a MeOS event is
  loaded only through MOP (the supported setup). With an ID from another source (IOF XML upload,
  API client), later changes omit club and card, so MeOS may fail to match the competitor.
- MeOS adds a new competitor only with "Allow entry" enabled for the category and a card number. A
  rejected entry is not requested again, and OFeed is not told.
- A removed SI card, bib, club or start time cannot be expressed and stays in MeOS.
- A reset from `Active` to unknown in MeOS does not reach OFeed.
- If the start corrects a DNS before MeOS has uploaded that DNS back over MOP (a few seconds),
  the upload restores DNS in OFeed. Set the status again.
- A changelog row committed after a poll has already passed its ID is never delivered.
- With `lastid=0` MeOS receives every stored radio punch of the event, including test punches that
  matched a competitor.

## API and data changes

- GraphQL query `eventRadioPunches` (user JWT, owner or admin), page size up to 200, `beforeId`
  cursor over receipts.
- `GET /rest/v1/meos/mip` adds `<p>` elements. No database migration.
- `@repo/shared` adds `punchStorePayloadSchema`.
- Personal data: card number, punch time, competitor and category, possibly of minors. The list is
  owner/admin only. The punch ledger has no retention period; rows are removed with the event, and
  assigned punches with their category. Decide a retention period before adding an export.

## Test plan

- `mip.handlers.test.ts`: AC-01, AC-02, AC-04.
- `live-status.meos.test.ts`: AC-04.
- `punch-read.service.test.ts`: AC-05 query, paging, filters and JWT requirement.
- `punch-store-label.test.ts`: AC-06 label and fallback. The radio punch page has no UI test.
- Manual, before race use: with a real MeOS, send a radio and a finish punch and check the time of
  day, the control mapping and that the result survives the following MOP upload.

## Open questions

- MeOS behaviour above was read from its source
  ([onlineinput.cpp](https://github.com/melinsoftware/meos/blob/master/code/onlineinput.cpp),
  `oRunner.cpp`, `meos_util.cpp`), not observed. `starttime` and `status` are read by MeOS but are
  not part of the published MIP 3.0 schema.
