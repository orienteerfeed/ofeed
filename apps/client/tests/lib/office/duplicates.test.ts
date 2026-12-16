import { describe, expect, it } from 'vitest';

import {
  deskPeople,
  findDuplicates,
  type PersonIdentity,
} from '@/lib/office/duplicates';
import type { CartItem } from '@/lib/office/transaction';

const cartEntry = {
  kind: 'entry',
  key: 'a',
  name: 'Křivda Martin',
  classId: 1,
  className: 'DH14',
  priceMinor: 0,
  input: {
    classId: 1,
    firstname: 'Martin',
    lastname: 'Křivda',
    birthYear: 1995,
    card: 100,
  },
} satisfies CartItem;
const entered = {
  id: 7,
  firstname: 'Jana',
  lastname: 'Nováková',
  registration: 'ABC9501',
  className: 'D21',
  card: 200,
};
const order = {
  id: 'o1',
  items: [
    {
      competitorId: null,
      actionKey: 'NEW_ENTRY',
      firstname: 'Ota',
      lastname: 'Horák',
      registration: 'ABC9001',
      className: 'H21',
      card: 300,
      cardRental: false,
    },
  ],
};
const people = deskPeople([cartEntry], [entered], [order]);
const find = (identity: PersonIdentity | null, card: number | null = null) =>
  findDuplicates({ identity, card }, people, 2026).map(
    ({ kind, blocking, person }) => [kind, person.source, blocking]
  );
const person = (firstname: string, lastname: string, more = {}) => ({
  firstname,
  lastname,
  ...more,
});

describe('findDuplicates', () => {
  it('refuses a registration that is entered or waits for approval', () => {
    expect(find(person('X', 'Y', { registration: ' abc9501 ' }))).toEqual([
      ['REGISTRATION', 'ENTERED', true],
    ]);
    expect(find(person('X', 'Y', { registration: 'ABC9001' }))).toEqual([
      ['REGISTRATION', 'WAITING', true],
    ]);
  });

  it('refuses a held card and only asks about a card of a waiting order', () => {
    expect(find(null, 100)).toEqual([['CARD', 'CART', true]]);
    expect(find(null, 200)).toEqual([['CARD', 'ENTERED', true]]);
    expect(find(null, 300)).toEqual([['CARD', 'WAITING', false]]);
    expect(find(null, 400)).toEqual([]);
  });

  it('asks about the same name regardless of accents and case', () => {
    expect(find(person('martin', 'KRIVDA'))).toEqual([['NAME', 'CART', false]]);
    expect(find(person('Martin', 'Křivda', { birthYear: 1995 }))).toEqual([
      ['NAME', 'CART', false],
    ]);
  });

  it('tells namesakes apart by the registration or the year of birth', () => {
    expect(find(person('Martin', 'Křivda', { birthYear: 1970 }))).toEqual([]);
    expect(
      find(person('Jana', 'Nováková', { registration: 'XYZ9502' }))
    ).toEqual([]);
  });

  it('does not take the generated code of an unregistered runner as a registration', () => {
    const unregistered = deskPeople(
      [],
      [{ ...entered, registration: 'f3a9c1' }],
      []
    );
    expect(
      findDuplicates(
        {
          identity: person('Jana', 'Nováková', { registration: 'XYZ9502' }),
          card: null,
        },
        unregistered,
        2026
      ).map(item => item.kind)
    ).toEqual(['NAME']);
  });

  it('reports a person once and the refused findings first', () => {
    expect(find(person('Martin', 'Křivda'), 200)).toEqual([
      ['CARD', 'ENTERED', true],
      ['NAME', 'CART', false],
    ]);
  });
});
