import {
  checkClassEligibility,
  registrationPattern,
  requiresStartTime,
  resolveEntryBirthYear,
  type EventEntryAvailability,
  type OfficeChangeInput,
} from '@repo/shared';
import { useForm, useStore } from '@tanstack/react-form';
import { CreditCard } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { Field } from '@/components/organisms';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { findDuplicates, type DeskPerson } from '@/lib/office/duplicates';
import { formatMinor } from '@/lib/office/money';
import {
  actionPriceMinor,
  freePlaces,
  freeSlots,
  type CartChange,
  type CartItem,
  type ChangeKey,
} from '@/lib/office/transaction';

import { clock } from '../StartList/start-list.utils';
import { parseCardNumber } from './CardChangeDialog';
import { DuplicateList } from './DuplicateList';
import { fullName } from './office-view';
import { PANEL } from './OfficeHome';
import type { OfficeListedCompetitor } from './useOfficeData';

export interface OfficeCompetitorPanelProps {
  competitor: OfficeListedCompetitor;
  availability: EventEntryAvailability | null;
  /** The transaction without an earlier change of this competitor. */
  cart: readonly CartItem[];
  /** Everybody else, to find the holder of a card. */
  people: readonly DeskPerson[];
  canChange: boolean;
  canChangeCard: boolean;
  timezone: string;
  locale: string;
  onCancel: () => void;
  onAdd: (item: CartChange) => void;
  /** The free card change, which works without a connection as well. */
  onFreeCard: () => void;
}

/** Detail of an entered competitor with the change form. Mount it per person. */
export function OfficeCompetitorPanel({
  competitor,
  availability,
  cart,
  people,
  canChange,
  canChangeCard,
  timezone,
  locale,
  onCancel,
  onAdd,
  onFreeCard,
}: OfficeCompetitorPanelProps) {
  const { t } = useTranslation();
  const [submitted, setSubmitted] = useState(false);
  const currency = availability?.currency.code ?? '';
  const price = (key: ChangeKey) =>
    availability ? actionPriceMinor(availability, key) : null;
  // The class and the start change only before the start.
  const waiting = competitor.status === 'Inactive';
  const cardPrice = price('CARD_CHANGE');
  const paidCard = cardPrice !== null && cardPrice > 0;
  const offered = {
    CLASS_CHANGE: waiting && price('CLASS_CHANGE') !== null,
    START_TIME_CHANGE: waiting && price('START_TIME_CHANGE') !== null,
    CARD_CHANGE: paidCard,
    NAME_CHANGE: price('NAME_CHANGE') !== null,
  } satisfies Record<ChangeKey, boolean>;

  const form = useForm({
    defaultValues: {
      classId: String(competitor.classId),
      startTime: '',
      card: String(competitor.card ?? ''),
      firstname: competitor.firstname,
      lastname: competitor.lastname,
      birthYear: '',
    },
    onSubmit: () => {
      if (
        changes.length === 0 ||
        problems.length > 0 ||
        cardHolders.some(item => item.blocking) ||
        !target
      )
        return;
      const input: OfficeChangeInput = {
        competitorId: competitor.id,
        ...(classChanged ? { classId: target.id } : {}),
        ...(values.startTime ? { startTime: values.startTime } : {}),
        ...(cardChanged && card !== null ? { card } : {}),
        ...(nameChanged ? { firstname, lastname } : {}),
        ...(classChanged && birthYear ? { birthYear: Number(birthYear) } : {}),
      };
      onAdd({
        kind: 'change',
        key: `competitor-${competitor.id}`,
        name: fullName(competitor) || competitor.registration,
        classId: target.id,
        className: target.name,
        changes,
        priceMinor: changes.reduce((sum, item) => sum + item.priceMinor, 0),
        input,
      });
    },
  });
  const values = useStore(form.store, state => state.values);
  const classes = availability?.classes ?? [];
  const target = classes.find(item => String(item.id) === values.classId);
  const classChanged = values.classId !== String(competitor.classId);
  const slots = target ? freeSlots(target, cart) : [];
  const needsStart =
    classChanged && target !== undefined && requiresStartTime(target);
  const card = parseCardNumber(values.card);
  const cardChanged = paidCard && values.card !== String(competitor.card ?? '');
  const firstname = values.firstname.trim();
  const lastname = values.lastname.trim();
  const nameChanged =
    offered.NAME_CHANGE &&
    (firstname !== competitor.firstname || lastname !== competitor.lastname);
  const birthYear = values.birthYear.trim();
  // The registration tells the year of birth; without one it checks the age limit.
  const asksBirthYear =
    classChanged && !registrationPattern.test(competitor.registration);

  const referenceYear = new Date().getFullYear();
  const birthYearValid =
    /^\d{4}$/.test(birthYear) &&
    Number(birthYear) >= 1900 &&
    Number(birthYear) <= referenceYear;
  const eligible =
    !classChanged ||
    !target ||
    (asksBirthYear && !birthYearValid) ||
    checkClassEligibility(
      resolveEntryBirthYear(
        {
          birthYear: asksBirthYear ? Number(birthYear) : null,
          registration: competitor.registration,
        },
        referenceYear
      ),
      { birthYearFrom: target.birthYearFrom, birthYearTo: target.birthYearTo }
    ).eligible;
  const cardHolders = findDuplicates(
    { identity: null, card: cardChanged ? card : null },
    people,
    referenceYear
  );

  const change = (key: ChangeKey, value: string) => ({
    key,
    value,
    priceMinor: price(key) ?? 0,
  });
  const changes: CartChange['changes'] = [
    ...(classChanged && target
      ? [
          change(
            'CLASS_CHANGE',
            values.startTime
              ? `${target.name}, ${clock(values.startTime, timezone)}`
              : target.name
          ),
        ]
      : values.startTime
        ? [change('START_TIME_CHANGE', clock(values.startTime, timezone))]
        : []),
    ...(cardChanged ? [change('CARD_CHANGE', values.card.trim())] : []),
    ...(nameChanged ? [change('NAME_CHANGE', `${lastname} ${firstname}`)] : []),
  ];
  const problems = [
    ...(needsStart && !values.startTime
      ? [t('Pages.Event.Entries.Form.Errors.StartTimeRequired')]
      : []),
    ...(cardChanged && card === null ? [t('Pages.Office.Card.Invalid')] : []),
    ...(nameChanged && !firstname
      ? [t('Pages.Event.Entries.Form.Errors.FirstnameRequired')]
      : []),
    ...(nameChanged && !lastname
      ? [t('Pages.Event.Entries.Form.Errors.LastnameRequired')]
      : []),
    ...(asksBirthYear && !birthYearValid
      ? [t('Pages.Event.Entries.Form.Errors.BirthYearInvalid')]
      : []),
    ...(eligible
      ? []
      : [t('Pages.Event.Entries.Form.Errors.BirthYearNotEligible')]),
  ];
  const total = changes.reduce((sum, item) => sum + item.priceMinor, 0);
  const label = (text: string, key: ChangeKey) => {
    const minor = price(key);
    return minor ? `${text} (+${formatMinor(minor, currency, locale)})` : text;
  };
  const anyOffered = Object.values(offered).some(Boolean);

  return (
    <form
      className={`${PANEL} space-y-4`}
      aria-labelledby="office-competitor-title"
      noValidate
      onSubmit={event => {
        event.preventDefault();
        setSubmitted(true);
        void form.handleSubmit();
      }}
    >
      <div>
        <h2 id="office-competitor-title" className="text-lg font-semibold">
          {fullName(competitor) || competitor.registration}
        </h2>
        <p className="text-sm text-ink-muted tabular-nums">
          {[
            competitor.className,
            competitor.registration,
            competitor.organisation,
            competitor.startTime && clock(competitor.startTime, timezone),
            competitor.card &&
              t('Pages.Office.Change.Card', { card: competitor.card }),
            competitor.bibNumber &&
              t('Pages.Office.Change.Bib', { bib: competitor.bibNumber }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      {!paidCard && (
        <Button
          type="button"
          variant="outline"
          disabled={!canChangeCard}
          onClick={onFreeCard}
        >
          <CreditCard aria-hidden="true" />
          {t('Pages.Office.Change.FreeCard')}
        </Button>
      )}
      {canChange && availability && (
        <>
          <h3 className="font-semibold">{t('Pages.Office.Change.Title')}</h3>
          {!anyOffered && (
            <p className="text-sm text-ink-muted">
              {t('Pages.Office.Change.NotOffered')}
            </p>
          )}
          {!waiting && (
            <p className="text-sm text-ink-muted">
              {t('Pages.Office.Change.Started')}
            </p>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {offered.CLASS_CHANGE && (
              <div className="grid content-start gap-2">
                <Label htmlFor="office-change-class">
                  {label(t('Pages.Office.Columns.Class'), 'CLASS_CHANGE')}
                </Label>
                <NativeSelect
                  id="office-change-class"
                  value={values.classId}
                  onChange={event => {
                    const next = classes.find(
                      item => String(item.id) === event.target.value
                    );
                    form.setFieldValue('classId', event.target.value);
                    form.setFieldValue(
                      'startTime',
                      next &&
                        next.id !== competitor.classId &&
                        requiresStartTime(next)
                        ? (freeSlots(next, cart)[0] ?? '')
                        : ''
                    );
                  }}
                >
                  {classes.map(item => {
                    const own = item.id === competitor.classId;
                    const free = freePlaces(item, cart);
                    return (
                      <option
                        key={item.id}
                        value={item.id}
                        disabled={!own && free === 0}
                      >
                        {own || item.unlimited
                          ? item.name
                          : free === 0
                            ? t('Pages.Office.Entry.ClassFull', {
                                name: item.name,
                              })
                            : t('Pages.Office.Entry.ClassFree', {
                                name: item.name,
                                free,
                              })}
                      </option>
                    );
                  })}
                </NativeSelect>
              </div>
            )}
            {slots.length > 0 &&
              (needsStart || (!classChanged && offered.START_TIME_CHANGE)) && (
                <div className="grid content-start gap-2">
                  <Label htmlFor="office-change-start">
                    {classChanged
                      ? t('Pages.Event.Entries.Form.StartTime')
                      : label(
                          t('Pages.Event.Entries.Form.StartTime'),
                          'START_TIME_CHANGE'
                        )}
                  </Label>
                  <NativeSelect
                    id="office-change-start"
                    value={values.startTime}
                    onChange={event =>
                      form.setFieldValue('startTime', event.target.value)
                    }
                  >
                    {!needsStart && (
                      <option value="">
                        {t('Pages.Office.Change.KeepStart')}
                      </option>
                    )}
                    {slots.map(time => (
                      <option key={time} value={time}>
                        {clock(time, timezone)}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              )}
            {asksBirthYear && (
              <Field
                form={form}
                name="birthYear"
                label={t('Pages.Event.Entries.Form.BirthYear')}
                placeholder="1995"
              />
            )}
            {offered.CARD_CHANGE && (
              <Field
                form={form}
                name="card"
                label={label(t('Pages.Event.Entries.Form.Card'), 'CARD_CHANGE')}
              />
            )}
            {offered.NAME_CHANGE && (
              <>
                <Field
                  form={form}
                  name="lastname"
                  label={label(
                    t('Pages.Event.Entries.Form.Lastname'),
                    'NAME_CHANGE'
                  )}
                />
                <Field
                  form={form}
                  name="firstname"
                  label={t('Pages.Event.Entries.Form.Firstname')}
                />
              </>
            )}
          </div>
          <DuplicateList duplicates={cardHolders} />
          {submitted && problems.length > 0 && (
            <ul
              role="alert"
              className="space-y-1 rounded-md bg-destructive/10 p-3 text-sm text-destructive"
            >
              {problems.map(problem => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tabular-nums">
          {changes.length > 0 &&
            t('Pages.Office.Entry.Price', {
              amount: formatMinor(total, currency, locale),
            })}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>
            {t('Pages.Office.Back')}
          </Button>
          {canChange && anyOffered && (
            <Button type="submit" disabled={changes.length === 0}>
              {t('Pages.Office.Cart.Add')}
            </Button>
          )}
        </div>
      </div>
    </form>
  );
}
