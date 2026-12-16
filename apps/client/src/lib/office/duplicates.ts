import { registrationPattern, resolveEntryBirthYear } from '@repo/shared';

import type { CartItem } from './transaction';

/** Where the other person is: in this transaction, in the event, in a waiting order. */
export type DuplicateSource = 'CART' | 'ENTERED' | 'WAITING';

export interface DeskPerson {
  source: DuplicateSource;
  /** As shown to the operator. */
  name: string;
  className: string;
  /** Null when only the card of the person matters. */
  identity: PersonIdentity | null;
  card: number | null;
  /** The server refuses a second holder of this card. */
  cardLocked: boolean;
  competitorId: number | null;
  orderId: string | null;
}

export interface PersonIdentity {
  firstname: string;
  lastname: string;
  registration?: string | null | undefined;
  birthYear?: number | null | undefined;
}

export interface Duplicate {
  kind: 'REGISTRATION' | 'CARD' | 'NAME';
  /** The registration or card both have. */
  value: string;
  person: DeskPerson;
  /** Refused by the server too; the others the operator may confirm. */
  blocking: boolean;
}

interface EnteredPerson extends PersonIdentity {
  id: number;
  className: string;
  card: number | null;
}

interface WaitingOrder {
  id: string;
  items: readonly (PersonIdentity & {
    competitorId: number | null;
    actionKey: string;
    className: string;
    card: number | null;
    cardRental: boolean;
  })[];
}

const displayName = (person: PersonIdentity) =>
  `${person.lastname} ${person.firstname}`.trim();

/** Everybody a new entry or a card may collide with. */
export function deskPeople(
  cart: readonly CartItem[],
  entered: readonly EnteredPerson[],
  waiting: readonly WaitingOrder[]
): DeskPerson[] {
  return [
    ...cart.map((item): DeskPerson => ({
      source: 'CART',
      name: item.name,
      className: item.className,
      // A changed competitor is among the entered ones already.
      identity: item.kind === 'entry' ? item.input : null,
      card: item.input.card ?? null,
      cardLocked: true,
      competitorId: item.kind === 'change' ? item.input.competitorId : null,
      orderId: null,
    })),
    ...entered.map((person): DeskPerson => ({
      source: 'ENTERED',
      name: displayName(person),
      className: person.className,
      identity: person,
      card: person.card,
      cardLocked: true,
      competitorId: person.id,
      orderId: null,
    })),
    ...waiting.flatMap(order =>
      order.items
        .filter(
          item => item.actionKey === 'NEW_ENTRY' && item.competitorId === null
        )
        .map((item): DeskPerson => ({
          source: 'WAITING',
          name: displayName(item),
          className: item.className,
          identity: item,
          card: item.card,
          cardLocked: item.cardRental,
          competitorId: null,
          orderId: order.id,
        }))
    ),
  ];
}

/** The server fills a missing registration with a code that identifies nobody. */
const validRegistration = (person: PersonIdentity): string | null => {
  const registration = person.registration?.trim().toUpperCase() ?? '';
  return registrationPattern.test(registration) ? registration : null;
};

const nameKey = (person: PersonIdentity) =>
  displayName(person)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** Same name, and neither the registration nor the year of birth tells them apart. */
function maybeSamePerson(
  a: PersonIdentity,
  b: PersonIdentity,
  referenceYear: number
): boolean {
  const name = nameKey(a);
  if (!a.firstname.trim() || !a.lastname.trim() || name !== nameKey(b))
    return false;
  const registrations = [validRegistration(a), validRegistration(b)];
  if (!registrations.includes(null)) return false;
  const [yearA, yearB] = [a, b].map(person =>
    resolveEntryBirthYear(
      {
        birthYear: person.birthYear,
        registration: validRegistration(person),
      },
      referenceYear
    )
  );
  return yearA == null || yearB == null || yearA === yearB;
}

/** One finding per person, the most certain one; refused ones first. */
export function findDuplicates(
  candidate: { identity: PersonIdentity | null; card: number | null },
  people: readonly DeskPerson[],
  referenceYear: number
): Duplicate[] {
  const { identity, card } = candidate;
  const registration = identity && validRegistration(identity);
  return people
    .flatMap((person): Duplicate[] => {
      const other = person.identity;
      if (registration && other && validRegistration(other) === registration)
        return [
          { kind: 'REGISTRATION', value: registration, person, blocking: true },
        ];
      if (card !== null && person.card === card)
        return [
          {
            kind: 'CARD',
            value: String(card),
            person,
            blocking: person.cardLocked,
          },
        ];
      if (identity && other && maybeSamePerson(identity, other, referenceYear))
        return [{ kind: 'NAME', value: person.name, person, blocking: false }];
      return [];
    })
    .sort((a, b) => Number(b.blocking) - Number(a.blocking));
}
