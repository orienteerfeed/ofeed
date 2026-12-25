import { gql } from '@apollo/client';
import type { EventDataSourceValue } from '@repo/shared';

export type SourceConnectionKind = 'ORIS' | 'QUICKEVENT' | 'MEOS' | 'IOF_XML';

export interface EventReceivedPayload {
  sourceType: string;
  payloadType: string;
  lastSuccessfulImportAt: string | null;
  successCount: number;
}

export interface EventSourceConnection {
  eventId: string;
  source: EventDataSourceValue | null;
  connection: SourceConnectionKind | null;
  credentialsConfigured: boolean;
  credentialsExpireAt: string | null;
  meosBindingConfigured: boolean;
  received: EventReceivedPayload[];
  lastReceivedAt: string | null;
  lastPayloadType: string | null;
  lastSyncAt: string | null;
  classes: number;
  competitors: number;
  competitorsWithResult: number;
}

export interface EventSourceConnectionData {
  eventSourceConnection: EventSourceConnection;
}

/** Evidence of how data reached the event; never returns the password. */
export const EVENT_SOURCE_CONNECTION = gql`
  query EventSourceConnection($eventId: String!) {
    eventSourceConnection(eventId: $eventId) {
      eventId
      source
      connection
      credentialsConfigured
      credentialsExpireAt
      meosBindingConfigured
      received {
        sourceType
        payloadType
        lastSuccessfulImportAt
        successCount
      }
      lastReceivedAt
      lastPayloadType
      lastSyncAt
      classes
      competitors
      competitorsWithResult
    }
  }
`;

/** True when competition data arrived through the source's channel. */
export function hasReceivedData(connection: EventSourceConnection): boolean {
  if (connection.connection === 'MEOS') return connection.received.length > 0;
  if (connection.connection === 'ORIS') return connection.lastSyncAt !== null;
  return connection.received.some(
    item =>
      item.payloadType === 'StartList' || item.payloadType === 'ResultList'
  );
}
