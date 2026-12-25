import { gql } from '@apollo/client';
import type {
  EventIntegrationErrorCode,
  EventIntegrationProviderValue,
} from '@repo/shared';

/** The API key is write-only: the server returns only whether one is stored. */
export interface EventIntegration {
  eventId: string;
  provider: EventIntegrationProviderValue;
  available: boolean;
  enabled: boolean;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  startListUploadedAt: string | null;
  resultsUploadedAt: string | null;
  lastErrorCode: EventIntegrationErrorCode | null;
  lastErrorDetail: string | null;
}

const FIELDS = gql`
  fragment EventIntegrationFields on EventIntegration {
    eventId
    provider
    available
    enabled
    hasApiKey
    apiKeyHint
    startListUploadedAt
    resultsUploadedAt
    lastErrorCode
    lastErrorDetail
  }
`;

export const EVENT_INTEGRATIONS = gql`
  query EventIntegrations($eventId: String!) {
    eventIntegrations(eventId: $eventId) {
      ...EventIntegrationFields
    }
  }
  ${FIELDS}
`;
export interface EventIntegrationsData {
  eventIntegrations: EventIntegration[];
}

export const SAVE_EVENT_INTEGRATION = gql`
  mutation SaveEventIntegration(
    $eventId: String!
    $provider: EventIntegrationProvider!
    $enabled: Boolean!
    $apiKey: String
  ) {
    saveEventIntegration(
      eventId: $eventId
      provider: $provider
      enabled: $enabled
      apiKey: $apiKey
    ) {
      ...EventIntegrationFields
    }
  }
  ${FIELDS}
`;

export const REMOVE_EVENT_INTEGRATION = gql`
  mutation RemoveEventIntegration(
    $eventId: String!
    $provider: EventIntegrationProvider!
  ) {
    removeEventIntegration(eventId: $eventId, provider: $provider) {
      ...EventIntegrationFields
    }
  }
  ${FIELDS}
`;

export const REQUEST_EVENT_INTEGRATION_UPLOAD = gql`
  mutation RequestEventIntegrationUpload(
    $eventId: String!
    $provider: EventIntegrationProvider!
  ) {
    requestEventIntegrationUpload(eventId: $eventId, provider: $provider) {
      ...EventIntegrationFields
    }
  }
  ${FIELDS}
`;
