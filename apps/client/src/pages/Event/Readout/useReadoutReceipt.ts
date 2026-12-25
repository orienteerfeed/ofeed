import type { SiacBatteryEvidence } from '@repo/shared';
import { useQuery } from '@tanstack/react-query';

import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';

export type ReadoutSplitState = 'OK' | 'MISSING' | 'ACCEPTED' | 'WRONG_ORDER';

export interface ReadoutReason {
  code: string;
  position?: number;
  controlCode?: number;
}

/** `GET …/readouts/{readoutId}/receipt` (server `ReadoutReceipt`). */
export interface ReadoutReceipt {
  readoutId: string;
  commandId: string;
  transponderId: string;
  readAt: string;
  readoutStatus:
    'ASSIGNED' | 'UNKNOWN_CARD' | 'AMBIGUOUS' | 'DUPLICATE' | 'VOIDED';
  timeZone: string;
  rentalCard: boolean;
  competitor: {
    id: number;
    firstname: string;
    lastname: string;
    registration: string;
    bibNumber: number | null;
    organisation: string | null;
    className: string;
  } | null;
  result: {
    status: string;
    evaluatedStatus: string;
    statusKept: boolean;
    resultsWritten: boolean;
    course: {
      id: number;
      name: string;
      length: number | null;
      climb: number | null;
    } | null;
    startMs: number | null;
    finishMs: number | null;
    officialTimeMs: number | null;
    position: number | null;
    behindMs: number | null;
    finishedCount: number;
    splits: Array<{
      position: number;
      controlCode: number;
      punchTimeMs: number | null;
      legMs: number | null;
      cumulativeMs: number | null;
      state: ReadoutSplitState;
      /** Places and loss against the OK results of the class. */
      place: number | null;
      legPlace: number | null;
      legLossMs: number | null;
    }>;
    finishLeg: {
      legMs: number;
      legPlace: number | null;
      legLossMs: number | null;
    } | null;
    lossToBestSplitsMs: number | null;
    paceMsPerKm: number | null;
    extraPunches: Array<{ controlCode: number; timeMs: number | null }>;
    reasons: ReadoutReason[];
  } | null;
  card: {
    cardType: string | null;
    battery: SiacBatteryEvidence | null;
    startMs: number | null;
    finishMs: number | null;
    checkMs: number | null;
    punches: Array<{ controlCode: number; timeMs: number | null }>;
  } | null;
}

export const readoutReceiptKey = (eventId: string, readoutId: string) =>
  ['readout-receipt', eventId, readoutId] as const;

export function useLoadReadoutReceipt(eventId: string) {
  const { get } = useApi();
  return async (readoutId: string): Promise<ReadoutReceipt> =>
    (
      await get<{ data: ReadoutReceipt }>(
        ENDPOINTS.readoutReceipt(eventId, readoutId)
      )
    ).data;
}

/**
 * Receipt of one readout (readout id or the commandId of a local readout).
 * A local readout reaches OFeed only after synchronization, so the query keeps
 * polling quickly until the server knows it.
 */
export function useReadoutReceipt(
  eventId: string,
  readoutId: string | null,
  pollMs = 1_000
) {
  const load = useLoadReadoutReceipt(eventId);
  return useQuery({
    queryKey: readoutReceiptKey(eventId, readoutId ?? ''),
    enabled: readoutId !== null,
    queryFn: () => load(readoutId ?? ''),
    retry: false,
    // Fast until OFeed knows the readout, then slower to follow decisions.
    refetchInterval: query => (query.state.data ? 10_000 : pollMs),
  });
}
