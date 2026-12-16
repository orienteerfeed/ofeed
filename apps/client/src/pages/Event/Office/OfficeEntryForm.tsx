import {
  type EntryAvailabilityClass,
  type EventEntryAvailability,
  type RegistrationLookupItem,
} from '@repo/shared';
import { useForm, useStore } from '@tanstack/react-form';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Field } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { findDuplicates, type DeskPerson } from '@/lib/office/duplicates';
import { formatMinor } from '@/lib/office/money';
import {
  actionPriceMinor,
  entryPriceMinor,
  freePlaces,
  freeSlots,
  isStartListPending,
  type CartEntry,
  type CartItem,
} from '@/lib/office/transaction';

import {
  EMPTY_ENTRY_FORM_VALUES,
  resolveFormBirthYear,
  validateEntryForm,
  type EntryFormErrorCode,
  type EntryFormErrors,
  type EntryFormValues,
} from '../Entries/entry-form.validation';
import {
  ClubAutocomplete,
  RegistrationAutocomplete,
} from '../Entries/RegistrationAutocomplete';
import { clock } from '../StartList/start-list.utils';
import { parseCardNumber } from './CardChangeDialog';
import { DuplicateList } from './DuplicateList';
import { PANEL } from './OfficeHome';

const ERROR_TEXT = {
  FIRSTNAME_REQUIRED: 'Pages.Event.Entries.Form.Errors.FirstnameRequired',
  LASTNAME_REQUIRED: 'Pages.Event.Entries.Form.Errors.LastnameRequired',
  REGISTRATION_OR_BIRTH_YEAR_REQUIRED:
    'Pages.Event.Entries.Form.Errors.RegistrationOrBirthYearRequired',
  REGISTRATION_INVALID: 'Pages.Event.Entries.Form.Errors.RegistrationInvalid',
  BIRTH_YEAR_INVALID: 'Pages.Event.Entries.Form.Errors.BirthYearInvalid',
  BIRTH_YEAR_NOT_ELIGIBLE:
    'Pages.Event.Entries.Form.Errors.BirthYearNotEligible',
  CARD_OR_RENTAL_REQUIRED: 'Pages.Office.Entry.CardRequired',
  CARD_INVALID: 'Pages.Event.Entries.Form.Errors.CardInvalid',
  START_TIME_REQUIRED: 'Pages.Event.Entries.Form.Errors.StartTimeRequired',
} as const satisfies Record<EntryFormErrorCode, string>;

export interface OfficeEntryFormProps {
  availability: EventEntryAvailability;
  cart: readonly CartItem[];
  /** Everybody the entry may repeat, the transaction included. */
  people: readonly DeskPerson[];
  /** Free rental cards of the event; null when they are not known. */
  rentalCards: readonly number[] | null;
  /** Class of the quick action; null to choose. */
  initialClassId: number | null;
  timezone: string;
  locale: string;
  onCancel: () => void;
  onAdd: (item: CartEntry) => void;
}

/**
 * The rules of the public entry form. The card in hand is always required,
 * except before the draw, when it can come later.
 */
function validate(
  values: EntryFormValues,
  entryClass: EntryAvailabilityClass,
  referenceYear: number
): EntryFormErrors {
  const errors = validateEntryForm(values, entryClass, { referenceYear });
  if (values.card.trim()) return errors;
  if (isStartListPending(entryClass)) {
    delete errors.card;
    return errors;
  }
  return { ...errors, card: 'CARD_OR_RENTAL_REQUIRED' };
}

/** One new entry for the transaction. Mount it per entry. */
export function OfficeEntryForm({
  availability,
  cart,
  people,
  rentalCards,
  initialClassId,
  timezone,
  locale,
  onCancel,
  onAdd,
}: OfficeEntryFormProps) {
  const { t } = useTranslation();
  const referenceYear = new Date().getFullYear();
  const [classId, setClassId] = useState(initialClassId);
  const [submitted, setSubmitted] = useState(false);
  // One key per form, so a double click cannot add the entry twice.
  const [key] = useState(() => crypto.randomUUID());
  // The findings the operator confirmed; any other ones ask again.
  const [confirmed, setConfirmed] = useState('');
  const classOf = (id: number | null) =>
    availability.classes.find(item => item.id === id) ?? null;
  const firstSlot = (id: number | null) => {
    const item = classOf(id);
    return item && !isStartListPending(item)
      ? (freeSlots(item, cart)[0] ?? '')
      : '';
  };
  const entryClass = classOf(classId);
  const slots = entryClass ? freeSlots(entryClass, cart) : [];
  const pending = entryClass !== null && isStartListPending(entryClass);
  const rentalMinor = actionPriceMinor(availability, 'CARD_RENTAL');

  const form = useForm({
    defaultValues: {
      ...EMPTY_ENTRY_FORM_VALUES,
      startTime: firstSlot(initialClassId),
    },
    onSubmit: ({ value }) => {
      if (
        !entryClass ||
        Object.keys(validate(value, entryClass, referenceYear)).length > 0
      )
        return;
      const registration = value.registration.trim().toUpperCase();
      const birthYear = resolveFormBirthYear(value, referenceYear);
      const firstname = value.firstname.trim();
      const lastname = value.lastname.trim();
      const organisation = value.organisation.trim();
      const note = value.note.trim();
      onAdd({
        kind: 'entry',
        key,
        name: `${lastname} ${firstname}`,
        classId: entryClass.id,
        className: entryClass.name,
        priceMinor: entryPriceMinor(
          availability,
          entryClass,
          registration,
          value.cardRental
        ),
        input: {
          classId: entryClass.id,
          firstname,
          lastname,
          ...(registration ? { registration } : {}),
          ...(birthYear === null ? {} : { birthYear }),
          ...(organisation ? { organisation } : {}),
          ...(note ? { note } : {}),
          ...(value.card.trim() ? { card: Number(value.card.trim()) } : {}),
          cardRental: value.cardRental,
          ...(value.startTime ? { startTime: value.startTime } : {}),
        },
      });
    },
  });
  const values = useStore(form.store, state => state.values);
  const duplicates = findDuplicates(
    {
      identity: {
        firstname: values.firstname,
        lastname: values.lastname,
        registration: values.registration,
        birthYear: resolveFormBirthYear(values, referenceYear),
      },
      card: parseCardNumber(values.card),
    },
    people,
    referenceYear
  );
  const duplicateKey = JSON.stringify(
    duplicates.map(({ kind, value, person }) => [
      kind,
      value,
      person.source,
      person.name,
      person.className,
    ])
  );
  const freeRentalCards =
    rentalCards?.filter(card => !cart.some(item => item.input.card === card)) ??
    null;
  // Before the draw the card can be handed out later.
  const noRentalCard = freeRentalCards?.length === 0 && !pending;

  const chooseClass = (id: number | null) => {
    setClassId(id);
    form.setFieldValue('startTime', firstSlot(id));
  };
  const applyRegistration = useCallback(
    (item: RegistrationLookupItem) => {
      if (item.firstname) form.setFieldValue('firstname', item.firstname);
      if (item.lastname) form.setFieldValue('lastname', item.lastname);
      if (item.organisation)
        form.setFieldValue('organisation', item.organisation);
      if (item.birthYear !== null)
        form.setFieldValue('birthYear', String(item.birthYear));
      const { card, cardRental } = form.state.values;
      if (item.card !== null && !cardRental && !card.trim())
        form.setFieldValue('card', String(item.card));
    },
    [form]
  );
  const problems = entryClass
    ? [...new Set(Object.values(validate(values, entryClass, referenceYear)))]
    : [];

  return (
    <form
      className={`${PANEL} space-y-4`}
      aria-labelledby="office-entry-title"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        setSubmitted(true);
        // Checked here: the form submits later, after the findings may change.
        const unresolved =
          duplicates.some(item => item.blocking) ||
          (duplicates.length > 0 && confirmed !== duplicateKey);
        if (!unresolved) void form.handleSubmit();
      }}
    >
      <h2 id="office-entry-title" className="text-lg font-semibold">
        {t('Pages.Office.Entry.Title')}
      </h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor="office-entry-class">
            {t('Pages.Office.Columns.Class')}
          </Label>
          <NativeSelect
            id="office-entry-class"
            value={classId ?? ''}
            aria-invalid={submitted && !entryClass}
            onChange={event =>
              chooseClass(
                event.target.value ? Number(event.target.value) : null
              )
            }
          >
            <option value="">{t('Pages.Office.Entry.ChooseClass')}</option>
            {availability.classes.map(item => {
              const free = freePlaces(item, cart);
              return (
                <option key={item.id} value={item.id} disabled={free === 0}>
                  {free === 0
                    ? t('Pages.Office.Entry.ClassFull', { name: item.name })
                    : item.unlimited
                      ? item.name
                      : t('Pages.Office.Entry.ClassFree', {
                          name: item.name,
                          free,
                        })}
                </option>
              );
            })}
          </NativeSelect>
        </div>
        {pending ? (
          <p className="self-end text-sm text-ink-muted">
            {t('Pages.Office.Entry.BeforeDraw')}
          </p>
        ) : (
          slots.length > 0 && (
            <div className="grid content-start gap-2">
              <Label htmlFor="office-entry-start">
                {t('Pages.Event.Entries.Form.StartTime')}
              </Label>
              <NativeSelect
                id="office-entry-start"
                value={values.startTime}
                onChange={event =>
                  form.setFieldValue('startTime', event.target.value)
                }
              >
                {!values.startTime && <option value="" />}
                {slots.map(time => (
                  <option key={time} value={time}>
                    {clock(time, timezone)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          )
        )}
        <RegistrationAutocomplete
          form={form}
          label={t('Pages.Event.Entries.Form.Registration')}
          placeholder="XXX9901"
          onMatch={applyRegistration}
        />
        <Field
          form={form}
          name="birthYear"
          label={t('Pages.Event.Entries.Form.BirthYear')}
          placeholder="1995"
        />
        <Field
          form={form}
          name="lastname"
          label={t('Pages.Event.Entries.Form.Lastname')}
        />
        <Field
          form={form}
          name="firstname"
          label={t('Pages.Event.Entries.Form.Firstname')}
        />
        <ClubAutocomplete
          form={form}
          label={t('Pages.Event.Entries.Form.Organisation')}
        />
        {values.cardRental && freeRentalCards ? (
          <div className="grid content-start gap-2">
            <Label htmlFor="office-entry-rental-card">
              {t('Pages.Event.Entries.Form.Card')}
            </Label>
            <NativeSelect
              id="office-entry-rental-card"
              value={values.card}
              onChange={event => form.setFieldValue('card', event.target.value)}
            >
              <option value="" />
              {freeRentalCards.map(card => (
                <option key={card} value={card}>
                  {card}
                </option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <Field
            form={form}
            name="card"
            label={t('Pages.Event.Entries.Form.Card')}
            placeholder="8123456"
          />
        )}
        <Field
          form={form}
          name="note"
          label={t('Pages.Event.Entries.Form.Note')}
        />
      </div>
      {rentalMinor !== null && (
        <div className="flex flex-wrap items-center gap-2">
          <Checkbox
            id="office-entry-rental"
            checked={values.cardRental}
            disabled={noRentalCard && !values.cardRental}
            onCheckedChange={checked => {
              const rental = checked === true;
              form.setFieldValue('cardRental', rental);
              if (!freeRentalCards) return;
              // An own card is no rental card and the other way round.
              form.setFieldValue(
                'card',
                rental && !pending ? String(freeRentalCards[0] ?? '') : ''
              );
            }}
          />
          <Label htmlFor="office-entry-rental">
            {t('Pages.Office.Entry.Rental')} (
            {formatMinor(rentalMinor, availability.currency.code, locale)})
          </Label>
          {noRentalCard && (
            <span className="text-sm text-ink-muted">
              {t('Pages.Office.Entry.NoRentalCards')}
            </span>
          )}
        </div>
      )}
      <DuplicateList
        duplicates={duplicates}
        confirmation={{
          confirmed: confirmed === duplicateKey,
          onChange: value => setConfirmed(value ? duplicateKey : ''),
        }}
      />
      {submitted && (!entryClass || problems.length > 0) && (
        <ul
          role="alert"
          className="space-y-1 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
        >
          {entryClass ? (
            problems.map(code => <li key={code}>{t(ERROR_TEXT[code])}</li>)
          ) : (
            <li>{t('Pages.Office.Entry.ClassRequired')}</li>
          )}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tabular-nums">
          {entryClass &&
            t('Pages.Office.Entry.Price', {
              amount: formatMinor(
                entryPriceMinor(
                  availability,
                  entryClass,
                  values.registration,
                  values.cardRental
                ),
                availability.currency.code,
                locale
              ),
            })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('Pages.Office.Cancel')}
          </Button>
          <Button type="submit">{t('Pages.Office.Cart.Add')}</Button>
        </div>
      </div>
    </form>
  );
}
