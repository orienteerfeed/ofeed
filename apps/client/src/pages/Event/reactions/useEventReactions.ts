import { useApolloClient, useSubscription } from '@apollo/client/react';
import type { ReactionKey } from '@repo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EVENT_REACTIONS,
  REACTIONS_UPDATED,
  SET_COMPETITOR_REACTION,
  type CompetitorReactionCountsData,
  type EventReactionSettingsData,
  type EventReactionsQueryData,
  type ReactionsUpdatedData,
  type SetCompetitorReactionData,
} from './reactions.gql';
import { applyOptimistic, type Burst, type ReactionCount } from './reactions';
import { reactionViewerHeaders } from './viewer-key';

const SNAPSHOT_REFRESH_MS = 60_000;

export interface ReactionsState {
  settings: EventReactionSettingsData | null;
  /** False once the server closed the reaction window: counts stay visible, reacting does not. */
  windowOpen: boolean;
  positiveOnlyClassIds: ReadonlySet<number>;
  counts: ReadonlyMap<number, readonly ReactionCount[]>;
  mine: ReadonlyMap<number, ReactionKey>;
  error: Error | null;
}

const EMPTY: ReactionsState = {
  settings: null,
  windowOpen: false,
  positiveOnlyClassIds: new Set(),
  counts: new Map(),
  mine: new Map(),
  error: null,
};

function mergeCounts(
  previous: ReadonlyMap<number, readonly ReactionCount[]>,
  incoming: readonly CompetitorReactionCountsData[],
  full: boolean
) {
  const next = full
    ? new Map<number, readonly ReactionCount[]>()
    : new Map(previous);
  for (const entry of incoming) {
    if (entry.counts.length) next.set(entry.competitorId, entry.counts);
    else next.delete(entry.competitorId);
  }
  return next;
}

/**
 * Snapshot + subscription for one event. `onBurst` receives other viewers' (and our own)
 * reactions for the flight animation; counts always converge from absolute values.
 */
export function useEventReactions(
  eventId: string,
  onBurst: (bursts: Burst[]) => void
) {
  const client = useApolloClient();
  const [state, setState] = useState<ReactionsState>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const burstRef = useRef(onBurst);
  burstRef.current = onBurst;
  const stateRef = useRef(state);
  stateRef.current = state;
  // Per competitor: how many server updates arrived, to tell if counts moved during a request.
  const serverUpdates = useRef(new Map<number, number>());

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const result = await client.query<EventReactionsQueryData>({
          query: EVENT_REACTIONS,
          variables: { eventId },
          fetchPolicy: 'no-cache',
          context: { headers: reactionViewerHeaders() },
        });
        if (!active) return;
        const snapshot = result.data?.eventReactions;
        if (!snapshot) throw new Error('Missing reactions snapshot');
        setState({
          settings: snapshot.settings,
          windowOpen: snapshot.windowOpen,
          positiveOnlyClassIds: new Set(snapshot.positiveOnlyClassIds),
          counts: mergeCounts(new Map(), snapshot.competitors, true),
          mine: new Map(
            snapshot.mine.map(entry => [entry.competitorId, entry.reaction])
          ),
          error: null,
        });
        setLoaded(true);
      } catch (cause) {
        // Reactions are an enhancement: results stay usable, the error is kept for callers.
        if (active)
          setState(previous => ({
            ...previous,
            error: cause instanceof Error ? cause : new Error(String(cause)),
          }));
      }
    };
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, SNAPSHOT_REFRESH_MS);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [client, eventId]);

  useSubscription<ReactionsUpdatedData>(REACTIONS_UPDATED, {
    variables: { eventId },
    skip: !loaded || !state.settings?.enabled || !state.windowOpen,
    fetchPolicy: 'no-cache',
    ignoreResults: true,
    onData: ({ data }) => {
      const update = data.data?.reactionsUpdated;
      if (!update) return;
      for (const entry of update.competitors) {
        serverUpdates.current.set(
          entry.competitorId,
          (serverUpdates.current.get(entry.competitorId) ?? 0) + 1
        );
      }
      setState(previous => ({
        ...previous,
        counts: mergeCounts(previous.counts, update.competitors, update.full),
      }));
      if (update.bursts.length) burstRef.current(update.bursts);
    },
  });

  /** Sets (or clears with null) the viewer's reaction; rolls back and rethrows on failure. */
  const react = useCallback(
    async (competitorId: number, next: ReactionKey | null) => {
      const before = stateRef.current;
      const previous = before.mine.get(competitorId) ?? null;
      if (previous === next) return;
      const stamp = serverUpdates.current.get(competitorId) ?? 0;
      setState(current => {
        const mine = new Map(current.mine);
        if (next) mine.set(competitorId, next);
        else mine.delete(competitorId);
        const counts = new Map(current.counts);
        const optimistic = applyOptimistic(
          counts.get(competitorId) ?? [],
          previous,
          next
        );
        if (optimistic.length) counts.set(competitorId, optimistic);
        else counts.delete(competitorId);
        return { ...current, mine, counts };
      });
      try {
        const result = await client.mutate<SetCompetitorReactionData>({
          mutation: SET_COMPETITOR_REACTION,
          variables: { eventId, competitorId, reaction: next },
          context: { headers: reactionViewerHeaders() },
        });
        const confirmed = result.data?.setCompetitorReaction;
        if (!confirmed) throw new Error('Missing reaction result');
        setState(current => {
          const counts = new Map(current.counts);
          if (confirmed.counts.length)
            counts.set(competitorId, confirmed.counts);
          else counts.delete(competitorId);
          return { ...current, counts };
        });
      } catch (cause) {
        // Undo only this competitor: reactions on other rows and counts pushed meanwhile stay.
        const moved = (serverUpdates.current.get(competitorId) ?? 0) !== stamp;
        setState(current => {
          const mine = new Map(current.mine);
          if (previous) mine.set(competitorId, previous);
          else mine.delete(competitorId);
          // A server update that arrived meanwhile is absolute and never included the failed
          // change, so only an untouched optimistic count needs reverting.
          if (moved) return { ...current, mine };
          const counts = new Map(current.counts);
          const reverted = applyOptimistic(
            counts.get(competitorId) ?? [],
            next,
            previous
          );
          if (reverted.length) counts.set(competitorId, reverted);
          else counts.delete(competitorId);
          return { ...current, mine, counts };
        });
        throw cause;
      }
    },
    [client, eventId]
  );

  return { state, react };
}
