import { gql } from '@apollo/client';

/**
 * Effective event permissions of the signed-in user (`myEventAccess`).
 * The list drives navigation only; the server checks every operation again.
 */
export interface EventAccessSummary {
  eventId: string;
  organizationId: string | null;
  roles: string[];
  permissions: string[];
}

export const MY_EVENT_ACCESS = gql`
  query MyEventAccess($eventId: String!) {
    myEventAccess(eventId: $eventId) {
      eventId
      organizationId
      roles
      permissions
    }
  }
`;

export interface MyEventAccessData {
  myEventAccess: EventAccessSummary;
}

/** Event permission names from `EVENT_PERMISSIONS` used by the client UI. */
export type EventUiPermission =
  | 'event.read'
  | 'event.update'
  | 'event.members.read'
  | 'event.members.manage'
  | 'event.ownership.transfer'
  | 'event.integrations.manage'
  | 'timing.readout'
  | 'startlist.read'
  | 'startlist.generate'
  | 'startlist.modify'
  | 'startlist.publish'
  | 'startlist.lock'
  | 'results.read'
  | 'courses.read'
  | 'entries.read'
  | 'entries.create'
  | 'entries.update'
  | 'competitors.read'
  | 'competitors.update'
  | 'competitors.cards.assign'
  | 'payments.read'
  | 'payments.collect'
  | 'payments.refund'
  | 'payments.refund.limited'
  | 'cashdesk.close'
  | 'cashdesk.optional'
  | 'reports.print';
