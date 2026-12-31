import { useQuery } from '@apollo/client/react';
import { useIsAuthenticated } from '@/stores/auth';
import { MY_RACE_COMPETITOR } from './queries';

/** The signed-in user's unambiguous entry in the event, otherwise null. */
export function useMyRaceCompetitorId(
  eventId: string,
  enabled = true
): number | null {
  const isAuthenticated = useIsAuthenticated();
  const { data } = useQuery<{ myRaceCompetitorId: number | null }>(
    MY_RACE_COMPETITOR,
    {
      variables: { eventId },
      skip: !isAuthenticated || !enabled,
      fetchPolicy: 'no-cache',
    }
  );
  return isAuthenticated ? (data?.myRaceCompetitorId ?? null) : null;
}
