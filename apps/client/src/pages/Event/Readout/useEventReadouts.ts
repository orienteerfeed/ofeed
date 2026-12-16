import { useQuery } from '@tanstack/react-query';

import { useApi } from '@/hooks/useApi';
import { ENDPOINTS } from '@/lib/api/endpoints';

export type ServerReadoutStatus =
  'ASSIGNED' | 'UNKNOWN_CARD' | 'AMBIGUOUS' | 'DUPLICATE' | 'VOIDED';

export interface ServerReadout {
  id: string;
  commandId: string;
  transponderId: string;
  deviceId: string;
  readAt: string;
  status: ServerReadoutStatus;
  punchCount: number;
  competitor: {
    id: number;
    firstname: string;
    lastname: string;
    registration: string;
    className: string;
    /** Current result status and time in seconds. */
    status: string;
    time: number | null;
  } | null;
}

export const eventReadoutsKey = (eventId: string) =>
  ['event-readouts', eventId] as const;

/** Server view of recent readouts; refreshed while the page is open. */
export function useEventReadouts(eventId: string, refreshMs = 10_000) {
  const { get } = useApi();
  return useQuery({
    queryKey: eventReadoutsKey(eventId),
    queryFn: async () =>
      (
        await get<{ data: ServerReadout[] }>(
          ENDPOINTS.eventReadouts(eventId, { limit: 50 })
        )
      ).data,
    refetchInterval: refreshMs,
    retry: false,
  });
}
