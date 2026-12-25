import { gql } from '@apollo/client';
import type { ReactionKey, ReactionNegativePolicy } from '@repo/shared';
import type { Burst, ReactionCount } from './reactions';

export interface CompetitorReactionCountsData {
  competitorId: number;
  counts: ReactionCount[];
}

export interface EventReactionSettingsData {
  enabled: boolean;
  negativePolicy: ReactionNegativePolicy;
  requireSignIn: boolean;
}

const COUNTS = `competitors { competitorId counts { reaction count } }`;

export const EVENT_REACTIONS = gql`
  query EventReactions($eventId: String!) {
    eventReactions(eventId: $eventId) {
      settings { enabled negativePolicy requireSignIn }
      windowOpen
      positiveOnlyClassIds
      ${COUNTS}
      mine { competitorId reaction }
    }
  }
`;

export interface EventReactionsQueryData {
  eventReactions: {
    settings: EventReactionSettingsData;
    windowOpen: boolean;
    positiveOnlyClassIds: number[];
    competitors: CompetitorReactionCountsData[];
    mine: Array<{ competitorId: number; reaction: ReactionKey }>;
  };
}

export const REACTIONS_UPDATED = gql`
  subscription ReactionsUpdated($eventId: String!) {
    reactionsUpdated(eventId: $eventId) {
      full
      ${COUNTS}
      bursts { competitorId reaction n }
    }
  }
`;

export interface ReactionsUpdatedData {
  reactionsUpdated: {
    full: boolean;
    competitors: CompetitorReactionCountsData[];
    bursts: Burst[];
  };
}

export const SET_COMPETITOR_REACTION = gql`
  mutation SetCompetitorReaction(
    $eventId: String!
    $competitorId: Int!
    $reaction: ReactionKey
  ) {
    setCompetitorReaction(
      eventId: $eventId
      competitorId: $competitorId
      reaction: $reaction
    ) {
      reaction
      counts {
        reaction
        count
      }
    }
  }
`;

export interface SetCompetitorReactionData {
  setCompetitorReaction: {
    reaction: ReactionKey | null;
    counts: ReactionCount[];
  };
}

export const EVENT_REACTION_SETTINGS = gql`
  query EventReactionSettings($eventId: String!) {
    eventReactionSettings(eventId: $eventId) {
      enabled
      negativePolicy
      requireSignIn
    }
  }
`;

export interface EventReactionSettingsQueryData {
  eventReactionSettings: EventReactionSettingsData;
}

export const UPDATE_EVENT_REACTION_SETTINGS = gql`
  mutation UpdateEventReactionSettings(
    $eventId: String!
    $input: EventReactionSettingsInput!
  ) {
    updateEventReactionSettings(eventId: $eventId, input: $input) {
      enabled
      negativePolicy
      requireSignIn
    }
  }
`;

export interface UpdateEventReactionSettingsData {
  updateEventReactionSettings: EventReactionSettingsData;
}
