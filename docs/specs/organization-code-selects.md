# Organization country and currency select

## Goal

Organizer organization settings pick countries and currencies from the code
lists instead of free-text codes.

## Acceptance criteria

- AC-1: "Address country" and default "Country" are selects with localized,
  alphabetically sorted country names, in both the create and edit forms.
- AC-2: The submitted value stays an ISO 3166-1 alpha-2 code.
- AC-3: The default country can be left unset; the address country cannot.
- AC-4: The default currency and the new bank account currency are selects
  showing the ISO 4217 code and localized name; the value stays the code.
  A new bank account starts with the organization default currency.

## Edge cases

- A stored code missing from the list, or a list still loading, shows the code.
- A failed list request shows an error and keeps the current value.
- Read-only users see disabled selects.

## API

No change. Uses the existing GraphQL `countries` and `currencies` queries.

## Test plan

`apps/client/tests/pages/Organizer/OrganizationForm.test.tsx`: picking and
clearing countries and picking a currency.
