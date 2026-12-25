import {
  OFFICE_TRANSACTION_ERRORS,
  type OfficeTransactionError,
} from '@repo/shared';

import { errorCode } from '../StartList/start-list.utils';
import type {
  OfficeBalance,
  OfficeEntry,
  OfficeOrder,
  OfficeQrPayment,
} from './useOfficeData';

/** An order from the lists or from the server search. */
export type DeskOrder = OfficeOrder | OfficeEntry;

/** What the operator is doing in the middle of the desk. */
export type OfficeView =
  | { kind: 'home' }
  | { kind: 'entry'; classId: number | null }
  | { kind: 'order'; order: DeskOrder }
  | { kind: 'competitor'; competitorId: number }
  | { kind: 'payment'; payment: DuePayment };

export interface DuePayment {
  entryId: string;
  paymentReference: string;
  currency: string;
  dueMinor: number;
  /** Known right after the transaction; otherwise it is read for the order. */
  qrPayment?: OfficeQrPayment | null;
}

export const fullName = (person: { firstname: string; lastname: string }) =>
  `${person.lastname} ${person.firstname}`.trim();

export const contactName = (order: DeskOrder) =>
  fullName({
    firstname: order.contactFirstname,
    lastname: order.contactLastname,
  });

/** People of the order; several changes of one person count once. */
export function orderPeople(
  order: DeskOrder
): { name: string; className: string }[] {
  const people = 'items' in order ? order.items : order.competitors;
  const byName = new Map(
    people.map(item => [
      `${fullName(item)}|${item.className}`,
      { name: fullName(item), className: item.className },
    ])
  );
  return [...byName.values()];
}

/** Rest to pay without what this device recorded and has not synchronized. */
export const dueMinor = (
  order: OfficeBalance,
  recorded: Readonly<Record<string, number>>
): number => Math.max(0, order.outstandingMinor - (recorded[order.id] ?? 0));

const OTHER_ERRORS = ['BAD_USER_INPUT', 'FORBIDDEN', 'CONFLICT'] as const;
export type OfficeErrorKey =
  OfficeTransactionError | (typeof OTHER_ERRORS)[number] | 'UNKNOWN';

/** Text key of a refused server action; `UNKNOWN` when no answer came. */
export function officeErrorKey(cause: unknown): OfficeErrorKey {
  const code = errorCode(cause);
  return (
    [...OFFICE_TRANSACTION_ERRORS, ...OTHER_ERRORS].find(
      item => item === code
    ) ?? 'UNKNOWN'
  );
}
