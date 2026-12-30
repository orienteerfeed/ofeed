import { gql } from '@apollo/client';
import type {
  EventDataSourceValue,
  EventStaffRole,
  OrganizerOrganizationKind,
  OrganizerRole,
  TimingPrecision,
} from '@repo/shared';

/**
 * GraphQL documents and result types of the organizer area. Shapes mirror the
 * server adapter `apps/server/src/modules/organizer/organizer.graphql.ts`.
 */

export interface PostalAddress {
  street: string;
  city: string;
  postalCode: string;
  countryCode: string;
}

export interface OrganizerOrganizationSummary {
  id: string;
  slug: string;
  kind: OrganizerOrganizationKind;
  displayName: string;
  clubVerifiedAt: string | null;
  myRoles: OrganizerRole[];
}

export interface OrganizerOrganization extends OrganizerOrganizationSummary {
  legalName: string | null;
  companyId: string | null;
  taxId: string | null;
  legalForm: string | null;
  registeredAddress: PostalAddress | null;
  countryCode: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  defaultLanguage: string;
  defaultCurrency: string;
  registrySource: string | null;
  registryVerifiedAt: string | null;
  clubAbbr: string | null;
  clubVerifiedAt: string | null;
  createdAt: string;
}

export interface OrganizerMember {
  userId: number;
  firstname: string;
  lastname: string;
  email: string;
  roles: OrganizerRole[];
  createdAt: string;
}

export interface EventStaffMember {
  userId: number;
  firstname: string;
  lastname: string;
  email: string;
  roles: EventStaffRole[];
  createdAt: string;
}

export interface OrganizerBankAccount {
  id: string;
  label: string;
  iban: string;
  bic: string | null;
  accountName: string | null;
  currency: string;
  isDefault: boolean;
}

export interface BusinessRegistryRecord {
  name: string;
  street: string;
  city: string;
  postalCode: string;
  country: string;
  companyId: string;
  vatId: string | null;
}

export interface StaffInvitation {
  id: string;
  email: string;
  expiresAt: string;
  token: string;
}

export interface OrganizerEventSummary {
  id: string;
  name: string;
  date: string;
  timezone: string;
  location: string | null;
  published: boolean;
  managementMode: 'EXTERNAL_TIMING' | 'SIMPLE' | 'FULL';
  organizationId: string | null;
  organizationName: string | null;
  myRoles: string[];
  myOrganizationRoles: string[];
}

/** System of record of an event (ADR 0022). */
export type EventDataSource = EventDataSourceValue;

export interface EventDataSourceSettings {
  eventId: string;
  source: EventDataSource | null;
  detected: EventDataSource[];
  suggested: EventDataSource | null;
  orisLinked: boolean;
  /** Sources the event may switch to now; deleting all event data unlocks the rest. */
  allowed: EventDataSource[];
}

export interface EventTimingSettings {
  eventId: string;
  precision: TimingPrecision;
  precisionMs: number;
  allowedPrecisions: TimingPrecision[];
  rulesetId: string | null;
  rulesetVersion: string | null;
}

const ORGANIZATION_FIELDS = gql`
  fragment OrganizerOrganizationFields on OrganizerOrganization {
    id
    slug
    kind
    displayName
    legalName
    companyId
    taxId
    legalForm
    registeredAddress {
      street
      city
      postalCode
      countryCode
    }
    countryCode
    email
    phone
    website
    defaultLanguage
    defaultCurrency
    registrySource
    registryVerifiedAt
    clubAbbr
    clubVerifiedAt
    createdAt
    myRoles
  }
`;

export const MY_ORGANIZER_ORGANIZATIONS = gql`
  query MyOrganizerOrganizations {
    myOrganizerOrganizations {
      id
      slug
      kind
      displayName
      clubVerifiedAt
      myRoles
    }
  }
`;
export interface MyOrganizerOrganizationsData {
  myOrganizerOrganizations: OrganizerOrganizationSummary[];
}

export const ORGANIZER_ORGANIZATION = gql`
  ${ORGANIZATION_FIELDS}
  query OrganizerOrganization($id: ID!) {
    organizerOrganization(id: $id) {
      ...OrganizerOrganizationFields
    }
  }
`;
export interface OrganizerOrganizationData {
  organizerOrganization: OrganizerOrganization;
}

export const CREATE_ORGANIZER_ORGANIZATION = gql`
  ${ORGANIZATION_FIELDS}
  mutation CreateOrganizerOrganization($input: OrganizerOrganizationInput!) {
    createOrganizerOrganization(input: $input) {
      ...OrganizerOrganizationFields
    }
  }
`;
export interface CreateOrganizerOrganizationData {
  createOrganizerOrganization: OrganizerOrganization;
}

export const UPDATE_ORGANIZER_ORGANIZATION = gql`
  ${ORGANIZATION_FIELDS}
  mutation UpdateOrganizerOrganization(
    $organizationId: ID!
    $input: OrganizerOrganizationInput!
  ) {
    updateOrganizerOrganization(
      organizationId: $organizationId
      input: $input
    ) {
      ...OrganizerOrganizationFields
    }
  }
`;
export interface UpdateOrganizerOrganizationData {
  updateOrganizerOrganization: OrganizerOrganization;
}

/** Values accepted by `OrganizerOrganizationInput`; omitted keys stay unchanged. */
export interface OrganizerOrganizationInput {
  slug?: string;
  kind?: OrganizerOrganizationKind;
  displayName?: string;
  legalName?: string | null;
  companyId?: string | null;
  taxId?: string | null;
  legalForm?: string | null;
  registeredAddress?: PostalAddress | null;
  countryCode?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  defaultLanguage?: string;
  defaultCurrency?: string;
}

export const ARCHIVE_ORGANIZER_ORGANIZATION = gql`
  mutation ArchiveOrganizerOrganization($organizationId: ID!) {
    archiveOrganizerOrganization(organizationId: $organizationId)
  }
`;
export interface ArchiveOrganizerOrganizationData {
  archiveOrganizerOrganization: boolean;
}

export const ORGANIZER_REGISTRY_PREVIEW = gql`
  query OrganizerRegistryPreview($organizationId: ID!, $companyId: String!) {
    organizerRegistryPreview(
      organizationId: $organizationId
      companyId: $companyId
    ) {
      name
      street
      city
      postalCode
      country
      companyId
      vatId
    }
  }
`;
export interface OrganizerRegistryPreviewData {
  organizerRegistryPreview: BusinessRegistryRecord | null;
}

export const CONFIRM_ORGANIZER_REGISTRY = gql`
  ${ORGANIZATION_FIELDS}
  mutation ConfirmOrganizerRegistry($organizationId: ID!, $companyId: String!) {
    confirmOrganizerRegistry(
      organizationId: $organizationId
      companyId: $companyId
    ) {
      ...OrganizerOrganizationFields
    }
  }
`;
export interface ConfirmOrganizerRegistryData {
  confirmOrganizerRegistry: OrganizerOrganization;
}

export const ORGANIZER_MEMBERS = gql`
  query OrganizerMembers($organizationId: ID!) {
    organizerMembers(organizationId: $organizationId) {
      userId
      firstname
      lastname
      email
      roles
      createdAt
    }
  }
`;
export interface OrganizerMembersData {
  organizerMembers: OrganizerMember[];
}

export const SET_ORGANIZER_MEMBER_ROLES = gql`
  mutation SetOrganizerMemberRoles(
    $organizationId: ID!
    $userId: Int!
    $roles: [OrganizerRole!]!
  ) {
    setOrganizerMemberRoles(
      organizationId: $organizationId
      userId: $userId
      roles: $roles
    )
  }
`;
export interface SetOrganizerMemberRolesData {
  setOrganizerMemberRoles: boolean;
}

export const REMOVE_ORGANIZER_MEMBER = gql`
  mutation RemoveOrganizerMember($organizationId: ID!, $userId: Int!) {
    removeOrganizerMember(organizationId: $organizationId, userId: $userId)
  }
`;
export interface RemoveOrganizerMemberData {
  removeOrganizerMember: boolean;
}

export const INVITE_ORGANIZER_MEMBER = gql`
  mutation InviteOrganizerMember(
    $organizationId: ID!
    $email: String!
    $roles: [OrganizerRole!]!
  ) {
    inviteOrganizerMember(
      organizationId: $organizationId
      email: $email
      roles: $roles
    ) {
      id
      email
      expiresAt
      token
    }
  }
`;
export interface InviteOrganizerMemberData {
  inviteOrganizerMember: StaffInvitation;
}

export const ACCEPT_ORGANIZER_INVITATION = gql`
  mutation AcceptOrganizerInvitation($token: String!) {
    acceptOrganizerInvitation(token: $token)
  }
`;
export interface AcceptOrganizerInvitationData {
  /** Organization id the user joined. */
  acceptOrganizerInvitation: string;
}

export const ORGANIZER_BANK_ACCOUNTS = gql`
  query OrganizerBankAccounts($organizationId: ID!) {
    organizerBankAccounts(organizationId: $organizationId) {
      id
      label
      iban
      bic
      accountName
      currency
      isDefault
    }
  }
`;
export interface OrganizerBankAccountsData {
  organizerBankAccounts: OrganizerBankAccount[];
}

export const ADD_ORGANIZER_BANK_ACCOUNT = gql`
  mutation AddOrganizerBankAccount(
    $organizationId: ID!
    $label: String!
    $account: String!
    $bic: String
    $accountName: String
    $currency: String!
    $isDefault: Boolean
  ) {
    addOrganizerBankAccount(
      organizationId: $organizationId
      label: $label
      account: $account
      bic: $bic
      accountName: $accountName
      currency: $currency
      isDefault: $isDefault
    ) {
      id
      label
      iban
      bic
      accountName
      currency
      isDefault
    }
  }
`;
export interface AddOrganizerBankAccountData {
  addOrganizerBankAccount: OrganizerBankAccount;
}

export const ARCHIVE_ORGANIZER_BANK_ACCOUNT = gql`
  mutation ArchiveOrganizerBankAccount($organizationId: ID!, $accountId: ID!) {
    archiveOrganizerBankAccount(
      organizationId: $organizationId
      accountId: $accountId
    )
  }
`;
export interface ArchiveOrganizerBankAccountData {
  archiveOrganizerBankAccount: boolean;
}

export const ORGANIZER_EVENTS = gql`
  query OrganizerEvents($organizationId: ID) {
    organizerEvents(organizationId: $organizationId) {
      id
      name
      date
      timezone
      location
      published
      managementMode
      organizationId
      organizationName
      myRoles
      myOrganizationRoles
    }
  }
`;
export interface OrganizerEventsData {
  organizerEvents: OrganizerEventSummary[];
}

export const EVENT_STAFF = gql`
  query EventStaff($eventId: String!) {
    eventStaff(eventId: $eventId) {
      userId
      firstname
      lastname
      email
      roles
      createdAt
    }
  }
`;
export interface EventStaffData {
  eventStaff: EventStaffMember[];
}

export const SET_EVENT_STAFF_ROLES = gql`
  mutation SetEventStaffRoles(
    $eventId: String!
    $userId: Int!
    $roles: [EventStaffRole!]!
  ) {
    setEventStaffRoles(eventId: $eventId, userId: $userId, roles: $roles)
  }
`;
export interface SetEventStaffRolesData {
  setEventStaffRoles: boolean;
}

export const REMOVE_EVENT_STAFF = gql`
  mutation RemoveEventStaff($eventId: String!, $userId: Int!) {
    removeEventStaff(eventId: $eventId, userId: $userId)
  }
`;
export interface RemoveEventStaffData {
  removeEventStaff: boolean;
}

export const INVITE_EVENT_STAFF = gql`
  mutation InviteEventStaff(
    $eventId: String!
    $email: String!
    $roles: [EventStaffRole!]!
  ) {
    inviteEventStaff(eventId: $eventId, email: $email, roles: $roles) {
      id
      email
      expiresAt
      token
    }
  }
`;
export interface InviteEventStaffData {
  inviteEventStaff: StaffInvitation;
}

export const ACCEPT_EVENT_STAFF_INVITATION = gql`
  mutation AcceptEventStaffInvitation($token: String!) {
    acceptEventStaffInvitation(token: $token)
  }
`;
export interface AcceptEventStaffInvitationData {
  /** Event id the user joined. */
  acceptEventStaffInvitation: string;
}

export const TRANSFER_EVENT_OWNERSHIP = gql`
  mutation TransferEventOwnership(
    $eventId: String!
    $newOwnerUserId: Int!
    $keepPreviousOwnerAsDirector: Boolean
  ) {
    transferEventOwnership(
      eventId: $eventId
      newOwnerUserId: $newOwnerUserId
      keepPreviousOwnerAsDirector: $keepPreviousOwnerAsDirector
    )
  }
`;
export interface TransferEventOwnershipData {
  transferEventOwnership: boolean;
}

export const ASSIGN_EVENT_TO_ORGANIZATION = gql`
  mutation AssignEventToOrganization($eventId: String!, $organizationId: ID) {
    assignEventToOrganization(
      eventId: $eventId
      organizationId: $organizationId
    )
  }
`;
export interface AssignEventToOrganizationData {
  assignEventToOrganization: boolean;
}

export const EVENT_TIMING_SETTINGS = gql`
  query EventTimingSettings($eventId: String!) {
    eventTimingSettings(eventId: $eventId) {
      eventId
      precision
      precisionMs
      allowedPrecisions
      rulesetId
      rulesetVersion
    }
  }
`;
export interface EventTimingSettingsData {
  eventTimingSettings: EventTimingSettings;
}

export const SET_EVENT_TIMING_PRECISION = gql`
  mutation SetEventTimingPrecision(
    $eventId: String!
    $precision: TimingPrecision!
  ) {
    setEventTimingPrecision(eventId: $eventId, precision: $precision) {
      eventId
      precision
      precisionMs
      allowedPrecisions
      rulesetId
      rulesetVersion
    }
  }
`;
export interface SetEventTimingPrecisionData {
  setEventTimingPrecision: EventTimingSettings;
}

export const EVENT_DATA_SOURCE_SETTINGS = gql`
  query EventDataSourceSettings($eventId: String!) {
    eventDataSourceSettings(eventId: $eventId) {
      eventId
      source
      detected
      suggested
      orisLinked
      allowed
    }
  }
`;
export interface EventDataSourceSettingsData {
  eventDataSourceSettings: EventDataSourceSettings;
}

export const SET_EVENT_DATA_SOURCE = gql`
  mutation SetEventDataSource($eventId: String!, $source: EventDataSource) {
    setEventDataSource(eventId: $eventId, source: $source) {
      eventId
      source
      detected
      suggested
      orisLinked
      allowed
    }
  }
`;
export interface SetEventDataSourceData {
  setEventDataSource: EventDataSourceSettings;
}

export const ORGANIZER_COUNTRIES = gql`
  query OrganizerCountries {
    countries {
      countryCode
      countryName
    }
  }
`;

export const ORGANIZER_CURRENCIES = gql`
  query OrganizerCurrencies {
    currencies {
      iso4217Alpha3
      name
    }
  }
`;

export interface OrganizationPrefill {
  abbr: string | null;
  displayName: string | null;
  legalName: string | null;
  legalForm: string | null;
  companyId: string | null;
  taxId: string | null;
  street: string | null;
  city: string | null;
  postalCode: string | null;
  countryCode: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
}

const PREFILL_FIELDS = gql`
  fragment OrganizationPrefillFields on OrganizationPrefill {
    abbr
    displayName
    legalName
    legalForm
    companyId
    taxId
    street
    city
    postalCode
    countryCode
    email
    phone
    website
  }
`;

export const MY_CZECH_CLUB_PREFILL = gql`
  ${PREFILL_FIELDS}
  query MyCzechClubPrefill {
    myCzechClubPrefill {
      ...OrganizationPrefillFields
    }
  }
`;
export interface MyCzechClubPrefillData {
  myCzechClubPrefill: OrganizationPrefill | null;
}

export const BUSINESS_REGISTRY_LOOKUP = gql`
  ${PREFILL_FIELDS}
  query BusinessRegistryLookup($companyId: String!) {
    businessRegistryLookup(companyId: $companyId) {
      ...OrganizationPrefillFields
    }
  }
`;
export interface BusinessRegistryLookupData {
  businessRegistryLookup: OrganizationPrefill | null;
}

export const VERIFY_ORGANIZER_CLUB = gql`
  ${ORGANIZATION_FIELDS}
  mutation VerifyOrganizerClub($organizationId: ID!) {
    verifyOrganizerClub(organizationId: $organizationId) {
      ...OrganizerOrganizationFields
    }
  }
`;
export interface VerifyOrganizerClubData {
  verifyOrganizerClub: OrganizerOrganization;
}
