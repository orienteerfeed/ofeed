import { gql } from '@apollo/client';

export const CONNECTOR_AUTHORIZATION_REQUEST = gql`
  query ConnectorAuthorizationRequest($requestId: ID!) {
    connectorAuthorizationRequest(requestId: $requestId) {
      requestId
      scopes
      previouslyGrantedScopes
      expiresAt
      client {
        name
        clientUri
        logoUri
        registrationType
        verified
        redirectHost
      }
    }
  }
`;

export const APPROVE_CONNECTOR_AUTHORIZATION = gql`
  mutation ApproveConnectorAuthorization($requestId: ID!) {
    approveConnectorAuthorization(requestId: $requestId) {
      redirectUrl
    }
  }
`;

export const DENY_CONNECTOR_AUTHORIZATION = gql`
  mutation DenyConnectorAuthorization($requestId: ID!) {
    denyConnectorAuthorization(requestId: $requestId) {
      redirectUrl
    }
  }
`;

export interface ConnectorAuthorizationRequestData {
  connectorAuthorizationRequest: {
    requestId: string;
    scopes: string[];
    previouslyGrantedScopes: string[];
    expiresAt: string;
    client: {
      name: string;
      clientUri: string | null;
      logoUri: string | null;
      registrationType: string;
      verified: boolean;
      redirectHost: string;
    };
  };
}

export interface ConnectorDecisionData {
  approveConnectorAuthorization?: { redirectUrl: string };
  denyConnectorAuthorization?: { redirectUrl: string };
}

export const OPERATION_PROPOSAL = gql`
  query OperationProposal($id: ID!) {
    operationProposal(id: $id) {
      id
      kind
      status
      errorCode
      resultRef
      expiresAt
      createdAt
      clientName
      eventId
      eventName
      eventDate
      eventLocation
      contactEmail
      contactName
      paymentMethod
      cards
      valid
      problems {
        code
        message
      }
      items {
        index
        classId
        className
        name
        fee
        cardRentalFee
        startTime
      }
      currency
      subtotal
      discount
      total
      cancelEntryId
      cancelEntryPaid
    }
  }
`;

export const APPROVE_OPERATION_PROPOSAL = gql`
  mutation ApproveOperationProposal($id: ID!) {
    approveOperationProposal(id: $id) {
      status
      resultRef
      errorCode
    }
  }
`;

export const REJECT_OPERATION_PROPOSAL = gql`
  mutation RejectOperationProposal($id: ID!) {
    rejectOperationProposal(id: $id) {
      status
      resultRef
      errorCode
    }
  }
`;

export interface OperationProposalView {
  id: string;
  kind: 'ENTRY_ORDER_SUBMIT' | 'ENTRY_ORDER_CANCEL' | string;
  status: string;
  errorCode: string | null;
  resultRef: string | null;
  expiresAt: string;
  createdAt: string;
  clientName: string | null;
  eventId: string;
  eventName: string | null;
  eventDate: string | null;
  eventLocation: string | null;
  contactEmail: string | null;
  contactName: string | null;
  paymentMethod: string | null;
  cards: Array<number | null>;
  valid: boolean;
  problems: Array<{ code: string; message: string }>;
  items: Array<{
    index: number;
    classId: number;
    className: string | null;
    name: string;
    fee: number;
    cardRentalFee: number | null;
    startTime: string | null;
  }>;
  currency: string | null;
  subtotal: number | null;
  discount: number | null;
  total: number | null;
  cancelEntryId: string | null;
  cancelEntryPaid: boolean | null;
}

export interface OperationProposalDecision {
  status: string;
  resultRef: string | null;
  errorCode: string | null;
}

export const MY_CONNECTED_APPLICATIONS = gql`
  query MyConnectedApplications {
    myConnectedApplications {
      id
      clientName
      clientUri
      logoUri
      verified
      disabled
      scopes
      createdAt
      lastUsedAt
    }
    myConnectorUsage {
      suspended
      dayUnits
      monthUnits
      dayLimit
      monthLimit
      dayResetAt
      monthResetAt
    }
  }
`;

export const REVOKE_CONNECTED_APPLICATION = gql`
  mutation RevokeConnectedApplication($id: ID!) {
    revokeConnectedApplication(id: $id)
  }
`;

export const REVOKE_ALL_CONNECTED_APPLICATIONS = gql`
  mutation RevokeAllConnectedApplications {
    revokeAllConnectedApplications
  }
`;

export interface ConnectedApplicationsData {
  myConnectedApplications: Array<{
    id: string;
    clientName: string;
    clientUri: string | null;
    logoUri: string | null;
    verified: boolean;
    disabled: boolean;
    scopes: string[];
    createdAt: string;
    lastUsedAt: string | null;
  }>;
  myConnectorUsage: {
    suspended: boolean;
    dayUnits: number | null;
    monthUnits: number | null;
    dayLimit: number;
    monthLimit: number;
    dayResetAt: string;
    monthResetAt: string;
  } | null;
}
