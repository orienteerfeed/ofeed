import { gql } from '@apollo/client';
import { useMutation, useQuery as useApolloQuery } from '@apollo/client/react';
import type {
  EntryItemActionKey,
  EntryStatus,
  OfficeTransactionInput,
  OfficeTransactionResult,
} from '@repo/shared';
import { useQuery } from '@tanstack/react-query';

import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';

export interface OfficeCompetitor {
  id: number;
  firstname: string;
  lastname: string;
  registration: string;
  classId: number;
  className: string;
  card: number | null;
  bibNumber: number | null;
  startTime: string | null;
}

/** An entered competitor as listed at the desk. */
export interface OfficeListedCompetitor extends OfficeCompetitor {
  organisation: string | null;
  status: string;
}

/** Order with its balance; amounts in minor units. */
export interface OfficeBalance {
  id: string;
  paymentReference: string;
  status: string;
  contactFirstname: string;
  contactLastname: string;
  currency: string;
  totalMinor: number;
  receivedMinor: number;
  outstandingMinor: number;
  /** Sum of earlier refunds, positive. */
  refundedMinor: number;
  legacyPaid: boolean;
}

export interface OfficeEntry extends OfficeBalance {
  competitors: { firstname: string; lastname: string; className: string }[];
}

export interface OfficeOrderItem {
  id: number;
  competitorId: number | null;
  actionKey: EntryItemActionKey;
  firstname: string;
  lastname: string;
  registration: string | null;
  organisation: string | null;
  className: string;
  card: number | null;
  cardRental: boolean;
  startTime: string | null;
}

export interface OfficeOrder extends OfficeBalance {
  status: EntryStatus;
  createdAt: string;
  items: OfficeOrderItem[];
}

export interface OfficeOrders {
  /** From the application, not processed yet; oldest first. */
  waiting: OfficeOrder[];
  /** Processed and still due; newest first. */
  unpaid: OfficeOrder[];
  /** Last processed; newest first. */
  recent: OfficeOrder[];
  /** Rental cards nobody holds. */
  rentalCards: number[];
}

export interface OfficeQrPayment {
  payload: string;
  bankAccountIban: string;
  bankAccountName: string | null;
  amount: number;
  currency: string;
  paymentReference: string;
}

export interface OfficeTransactionOutcome extends OfficeTransactionResult {
  qrPayment: OfficeQrPayment | null;
}

export interface OfficeSearchResult {
  competitors: OfficeCompetitor[];
  entries: OfficeEntry[] | null;
}

export interface CashdeskSessionSummary {
  clientId: string;
  deviceId: string;
  operatorId: number;
  currency: string;
  openingMinor: number;
  cashMinor: number;
  otherMinor: number;
  receiptCount: number;
  closingMinor: number | null;
  expectedMinor: number | null;
  differenceMinor: number | null;
  openedAt: string;
  closedAt: string | null;
}

export const OFFICE_MIN_QUERY = 2;

export const officeSearchKey = (eventId: string, q: string) =>
  ['office-search', eventId, q] as const;
export const cashdeskSessionsKey = (eventId: string) =>
  ['cashdesk-sessions', eventId] as const;

/** Server lookup; needs the network, unlike the journaled actions. */
export function useOfficeSearch(eventId: string, query: string) {
  const { get } = useApi();
  const q = query.trim();
  return useQuery({
    queryKey: officeSearchKey(eventId, q),
    queryFn: async () =>
      (
        await get<{ data: OfficeSearchResult }>(
          ENDPOINTS.officeSearch(eventId, { q, limit: 20 })
        )
      ).data,
    enabled: q.length >= OFFICE_MIN_QUERY,
    retry: false,
    staleTime: 5_000,
  });
}

export function useCashdeskSessions(eventId: string, enabled: boolean) {
  const { get } = useApi();
  return useQuery({
    queryKey: cashdeskSessionsKey(eventId),
    queryFn: async () =>
      (
        await get<{ data: CashdeskSessionSummary[] }>(
          ENDPOINTS.cashdeskSessions(eventId)
        )
      ).data,
    enabled,
    refetchInterval: 15_000,
    retry: false,
  });
}

export const OFFICE_EVENT_CURRENCY = gql`
  query OfficeEventCurrency($eventId: String!) {
    event(id: $eventId) {
      id
      currency
    }
  }
`;

/** ISO 4217 currency of the event, or null when the event has none set. */
export function useEventCurrency(eventId: string) {
  const { data, loading } = useApolloQuery<
    { event: { id: string; currency: string | null } | null },
    { eventId: string }
  >(OFFICE_EVENT_CURRENCY, { variables: { eventId } });
  return { currency: data?.event?.currency ?? null, loading };
}

export interface EventCashdeskSettings {
  eventId: string;
  currency: string;
  /** Most a cash desk operator may return per entry; null means nothing. */
  refundLimitMinor: number | null;
}

export const EVENT_CASHDESK_SETTINGS = gql`
  query EventCashdeskSettings($eventId: String!) {
    eventCashdeskSettings(eventId: $eventId) {
      eventId
      currency
      refundLimitMinor
    }
  }
`;
export interface EventCashdeskSettingsData {
  eventCashdeskSettings: EventCashdeskSettings;
}

export const SET_EVENT_CASHDESK_REFUND_LIMIT = gql`
  mutation SetEventCashdeskRefundLimit(
    $eventId: String!
    $refundLimitMinor: Float
  ) {
    setEventCashdeskRefundLimit(
      eventId: $eventId
      refundLimitMinor: $refundLimitMinor
    ) {
      eventId
      currency
      refundLimitMinor
    }
  }
`;
export interface SetEventCashdeskRefundLimitData {
  setEventCashdeskRefundLimit: EventCashdeskSettings;
}

export function useEventCashdeskSettings(eventId: string, enabled: boolean) {
  const { data } = useApolloQuery<
    EventCashdeskSettingsData,
    { eventId: string }
  >(EVENT_CASHDESK_SETTINGS, {
    variables: { eventId },
    skip: !enabled,
    fetchPolicy: 'cache-and-network',
  });
  return data?.eventCashdeskSettings ?? null;
}

/**
 * What a cash desk operator may still return for an entry. The limit counts
 * all refunds of the entry; the server checks it again.
 */
export function limitedRefundMinor(
  entry: OfficeBalance,
  settings: EventCashdeskSettings | null
): number {
  if (
    settings === null ||
    settings.refundLimitMinor === null ||
    settings.currency !== entry.currency
  )
    return 0;
  const left = settings.refundLimitMinor - entry.refundedMinor;
  return Math.max(0, Math.min(entry.receivedMinor, left));
}

/** How often the desk reads what other desks and the application changed. */
const OFFICE_POLL_MS = 30_000;

export const OFFICE_COMPETITORS = gql`
  query OfficeCompetitors($eventId: String!) {
    officeCompetitors(eventId: $eventId) {
      id
      firstname
      lastname
      registration
      organisation
      classId
      className
      card
      bibNumber
      startTime
      status
    }
  }
`;

/** Everybody entered in the event, by name. */
export function useOfficeCompetitors(eventId: string, enabled: boolean) {
  const { data, error, refetch } = useApolloQuery<
    { officeCompetitors: OfficeListedCompetitor[] },
    { eventId: string }
  >(OFFICE_COMPETITORS, {
    variables: { eventId },
    skip: !enabled,
    fetchPolicy: 'network-only',
    nextFetchPolicy: 'cache-first',
    pollInterval: OFFICE_POLL_MS,
  });
  return {
    competitors: data?.officeCompetitors ?? null,
    error: error ?? null,
    refetch,
  };
}

export const OFFICE_ORDERS = gql`
  query OfficeOrders($eventId: String!) {
    officeOrders(eventId: $eventId) {
      waiting {
        ...OfficeOrderFields
      }
      unpaid {
        ...OfficeOrderFields
      }
      recent {
        ...OfficeOrderFields
      }
      rentalCards
    }
  }
  fragment OfficeOrderFields on OfficeOrder {
    id
    paymentReference
    status
    contactFirstname
    contactLastname
    currency
    totalMinor
    receivedMinor
    outstandingMinor
    refundedMinor
    legacyPaid
    createdAt
    items {
      id
      competitorId
      actionKey
      firstname
      lastname
      registration
      organisation
      className
      card
      cardRental
      startTime
    }
  }
`;

export function useOfficeOrders(eventId: string, enabled: boolean) {
  const { data, error, refetch } = useApolloQuery<
    { officeOrders: OfficeOrders },
    { eventId: string }
  >(OFFICE_ORDERS, {
    variables: { eventId },
    skip: !enabled,
    fetchPolicy: 'network-only',
    nextFetchPolicy: 'cache-first',
    pollInterval: OFFICE_POLL_MS,
  });
  return { orders: data?.officeOrders ?? null, error: error ?? null, refetch };
}

export const OFFICE_QR_PAYMENT = gql`
  query OfficeQrPayment($eventId: String!, $entryId: String!) {
    officeQrPayment(eventId: $eventId, entryId: $entryId) {
      payload
      bankAccountIban
      bankAccountName
      amount
      currency
      paymentReference
    }
  }
`;

/** QR payment of the rest an order owes; null when the event offers none. */
export function useOfficeQrPayment(eventId: string, entryId: string | null) {
  const { data, loading, error } = useApolloQuery<
    { officeQrPayment: OfficeQrPayment | null },
    { eventId: string; entryId: string }
  >(OFFICE_QR_PAYMENT, {
    variables: { eventId, entryId: entryId ?? '' },
    skip: entryId === null,
    fetchPolicy: 'no-cache',
  });
  return {
    qrPayment: data?.officeQrPayment ?? null,
    loading,
    error: error ?? null,
  };
}

export const OFFICE_TRANSACTION = gql`
  mutation OfficeTransaction($input: OfficeTransactionInput!) {
    officeTransactionCreate(input: $input) {
      entryId
      competitorIds
      paymentReference
      currency
      totalMinor
      qrPayment {
        payload
        bankAccountIban
        bankAccountName
        amount
        currency
        paymentReference
      }
    }
  }
`;

export function useCreateOfficeTransaction() {
  const [mutate] = useMutation<
    { officeTransactionCreate: OfficeTransactionOutcome },
    { input: OfficeTransactionInput }
  >(OFFICE_TRANSACTION, { fetchPolicy: 'no-cache' });
  return async (input: OfficeTransactionInput) => {
    const { data } = await mutate({ variables: { input } });
    if (!data) throw new Error('The server returned no transaction');
    return data.officeTransactionCreate;
  };
}
