import {
  eventDataSourceSchema,
  timingPrecisionSchema,
  eventStaffRoleSchema,
  organizerOrganizationKindSchema,
  organizerRoleSchema,
} from '@repo/shared';
import { builder } from '../../graphql/builder.js';
import {
  acceptEventInvitation,
  assignEventToOrganization,
  createEventInvitation,
  listEventMembers,
  listOrganizerEvents,
  myEventPermissions,
  removeEventMember,
  setEventMemberRoles,
  transferEventOwnership,
} from './event-staff.service.js';
import {
  getMyCzechClubPrefill,
  lookupBusinessRegistry,
  verifyOrganizerClub,
  type OrganizationPrefill,
} from './czech-club.service.js';
import {
  getEventDataSourceSettings,
  setEventDataSource,
  type EventDataSourceSettings,
} from './event-data-source.service.js';
import {
  getEventTimingSettings,
  setEventTimingPrecision,
  type EventTimingSettings,
} from './event-timing.service.js';
import { listOwnershipReviews, resolveOwnershipReview } from './ownership-review.service.js';
import {
  acceptOrganizerInvitation,
  addOrganizerBankAccount,
  archiveOrganizerBankAccount,
  archiveOrganizerOrganization,
  confirmOrganizationRegistry,
  createOrganizerInvitation,
  createOrganizerOrganization,
  getOrganizerOrganization,
  listMyOrganizerOrganizations,
  listOrganizerBankAccounts,
  listOrganizerMembers,
  previewOrganizationRegistry,
  removeOrganizerMember,
  setOrganizerMemberRoles,
  updateOrganizerOrganization,
} from './organizer.service.js';

const KindRef = builder.enumType('OrganizerOrganizationKind', {
  values: organizerOrganizationKindSchema.options,
});
const OrganizerRoleRef = builder.enumType('OrganizerRole', { values: organizerRoleSchema.options });
const EventStaffRoleRef = builder.enumType('EventStaffRole', {
  values: eventStaffRoleSchema.options,
});

type AddressShape = { street: string; city: string; postalCode: string; countryCode: string };

const AddressRef = builder.objectRef<AddressShape>('PostalAddress').implement({
  fields: (t) => ({
    street: t.exposeString('street'),
    city: t.exposeString('city'),
    postalCode: t.exposeString('postalCode'),
    countryCode: t.exposeString('countryCode'),
  }),
});

const AddressInput = builder.inputType('PostalAddressInput', {
  fields: (t) => ({
    street: t.string({ required: true }),
    city: t.string({ required: true }),
    postalCode: t.string({ required: true }),
    countryCode: t.string({ required: true }),
  }),
});

function asAddress(value: unknown): AddressShape | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const fields = ['street', 'city', 'postalCode', 'countryCode'] as const;
  return fields.every((field) => typeof record[field] === 'string')
    ? (record as unknown as AddressShape)
    : null;
}

type OrganizationShape = {
  id: string;
  slug: string;
  kind: (typeof organizerOrganizationKindSchema.options)[number];
  displayName: string;
  legalName: string | null;
  companyId: string | null;
  taxId: string | null;
  legalForm: string | null;
  registeredAddress: unknown;
  billingAddress: unknown;
  countryCode: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  defaultLanguage: string;
  defaultCurrency: string;
  registrySource: string | null;
  registryVerifiedAt: Date | null;
  clubAbbr: string | null;
  clubVerifiedAt: Date | null;
  createdAt: Date;
  myRoles?: Array<(typeof organizerRoleSchema.options)[number]>;
};

const OrganizationRef = builder.objectRef<OrganizationShape>('OrganizerOrganization').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    slug: t.exposeString('slug'),
    kind: t.expose('kind', { type: KindRef }),
    displayName: t.exposeString('displayName'),
    legalName: t.exposeString('legalName', { nullable: true }),
    companyId: t.exposeString('companyId', { nullable: true }),
    taxId: t.exposeString('taxId', { nullable: true }),
    legalForm: t.exposeString('legalForm', { nullable: true }),
    registeredAddress: t.field({
      type: AddressRef,
      nullable: true,
      resolve: (organization) => asAddress(organization.registeredAddress),
    }),
    billingAddress: t.field({
      type: AddressRef,
      nullable: true,
      resolve: (organization) => asAddress(organization.billingAddress),
    }),
    countryCode: t.exposeString('countryCode', { nullable: true }),
    email: t.exposeString('email', { nullable: true }),
    phone: t.exposeString('phone', { nullable: true }),
    website: t.exposeString('website', { nullable: true }),
    defaultLanguage: t.exposeString('defaultLanguage'),
    defaultCurrency: t.exposeString('defaultCurrency'),
    registrySource: t.exposeString('registrySource', { nullable: true }),
    registryVerifiedAt: t.expose('registryVerifiedAt', { type: 'DateTime', nullable: true }),
    clubAbbr: t.exposeString('clubAbbr', { nullable: true }),
    clubVerifiedAt: t.expose('clubVerifiedAt', {
      type: 'DateTime',
      nullable: true,
      description: 'Set when a member proved the organization is this ČSOS club.',
    }),
    createdAt: t.expose('createdAt', { type: 'DateTime' }),
    myRoles: t.field({
      type: [OrganizerRoleRef],
      resolve: (organization) => organization.myRoles ?? [],
    }),
  }),
});

type MemberShape = {
  userId: number;
  firstname: string;
  lastname: string;
  email: string;
  createdAt: Date;
};

const OrganizerMemberRef = builder
  .objectRef<MemberShape & { roles: Array<(typeof organizerRoleSchema.options)[number]> }>(
    'OrganizerMember',
  )
  .implement({
    fields: (t) => ({
      userId: t.exposeInt('userId'),
      firstname: t.exposeString('firstname'),
      lastname: t.exposeString('lastname'),
      email: t.exposeString('email'),
      roles: t.expose('roles', { type: [OrganizerRoleRef] }),
      createdAt: t.expose('createdAt', { type: 'DateTime' }),
    }),
  });

const EventMemberRef = builder
  .objectRef<MemberShape & { roles: Array<(typeof eventStaffRoleSchema.options)[number]> }>(
    'EventStaffMember',
  )
  .implement({
    fields: (t) => ({
      userId: t.exposeInt('userId'),
      firstname: t.exposeString('firstname'),
      lastname: t.exposeString('lastname'),
      email: t.exposeString('email'),
      roles: t.expose('roles', { type: [EventStaffRoleRef] }),
      createdAt: t.expose('createdAt', { type: 'DateTime' }),
    }),
  });

type BankAccountShape = {
  id: string;
  label: string;
  iban: string;
  bic: string | null;
  accountName: string | null;
  currency: string;
  isDefault: boolean;
};

const BankAccountRef = builder.objectRef<BankAccountShape>('OrganizerBankAccount').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    label: t.exposeString('label'),
    iban: t.exposeString('iban'),
    bic: t.exposeString('bic', { nullable: true }),
    accountName: t.exposeString('accountName', { nullable: true }),
    currency: t.exposeString('currency'),
    isDefault: t.exposeBoolean('isDefault'),
  }),
});

type RegistryShape = {
  name: string;
  street: string;
  city: string;
  postalCode: string;
  country: string;
  companyId: string;
  vatId?: string | undefined;
};

const RegistryRecordRef = builder.objectRef<RegistryShape>('BusinessRegistryRecord').implement({
  fields: (t) => ({
    name: t.exposeString('name'),
    street: t.exposeString('street'),
    city: t.exposeString('city'),
    postalCode: t.exposeString('postalCode'),
    country: t.exposeString('country'),
    companyId: t.exposeString('companyId'),
    vatId: t.string({ nullable: true, resolve: (record) => record.vatId ?? null }),
  }),
});

const PrefillRef = builder.objectRef<OrganizationPrefill>('OrganizationPrefill').implement({
  description: 'Public registry values offered to the organization form; nothing is stored.',
  fields: (t) => ({
    abbr: t.exposeString('abbr', { nullable: true }),
    displayName: t.exposeString('displayName', { nullable: true }),
    legalName: t.exposeString('legalName', { nullable: true }),
    legalForm: t.exposeString('legalForm', { nullable: true }),
    companyId: t.exposeString('companyId', { nullable: true }),
    taxId: t.exposeString('taxId', { nullable: true }),
    street: t.exposeString('street', { nullable: true }),
    city: t.exposeString('city', { nullable: true }),
    postalCode: t.exposeString('postalCode', { nullable: true }),
    countryCode: t.exposeString('countryCode', { nullable: true }),
    email: t.exposeString('email', { nullable: true }),
    phone: t.exposeString('phone', { nullable: true }),
    website: t.exposeString('website', { nullable: true }),
  }),
});

type InvitationShape = { id: string; email: string; expiresAt: Date; token: string };

const InvitationRef = builder.objectRef<InvitationShape>('StaffInvitation').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    email: t.exposeString('email'),
    expiresAt: t.expose('expiresAt', { type: 'DateTime' }),
    token: t.exposeString('token', {
      description: 'Returned once on creation; only its hash is stored.',
    }),
  }),
});

type EventSummaryShape = {
  id: string;
  name: string;
  date: Date;
  timezone: string;
  location: string | null;
  published: boolean;
  managementMode: 'EXTERNAL_TIMING' | 'SIMPLE' | 'FULL';
  organizerOrganizationId: string | null;
  roles?: string[];
  organizationName?: string | null;
  organizationRoles?: string[];
};

const ManagementModeRef = builder.enumType('EventManagementMode', {
  values: ['EXTERNAL_TIMING', 'SIMPLE', 'FULL'] as const,
});

const OrganizerEventRef = builder.objectRef<EventSummaryShape>('OrganizerEventSummary').implement({
  fields: (t) => ({
    id: t.exposeID('id'),
    name: t.exposeString('name'),
    date: t.expose('date', { type: 'DateTime' }),
    timezone: t.exposeString('timezone'),
    location: t.exposeString('location', { nullable: true }),
    published: t.exposeBoolean('published'),
    managementMode: t.expose('managementMode', { type: ManagementModeRef }),
    organizationId: t.exposeString('organizerOrganizationId', { nullable: true }),
    organizationName: t.string({
      nullable: true,
      description: 'Organizing organization, for context next to the event.',
      resolve: (event) => event.organizationName ?? null,
    }),
    myRoles: t.stringList({
      description: 'Direct event roles of the signed-in user.',
      resolve: (event) => event.roles ?? [],
    }),
    myOrganizationRoles: t.stringList({
      description: 'Organization roles of the signed-in user that apply to this event.',
      resolve: (event) => event.organizationRoles ?? [],
    }),
  }),
});

const EventPermissionsRef = builder
  .objectRef<{
    eventId: string;
    organizationId: string | null;
    roles: string[];
    permissions: string[];
  }>('EventAccessSummary')
  .implement({
    fields: (t) => ({
      eventId: t.exposeID('eventId'),
      organizationId: t.exposeString('organizationId', { nullable: true }),
      roles: t.exposeStringList('roles'),
      permissions: t.exposeStringList('permissions', {
        description: 'For navigation only; the server checks permissions on every operation.',
      }),
    }),
  });

const OrganizationInput = builder.inputType('OrganizerOrganizationInput', {
  fields: (t) => ({
    slug: t.string({ required: false }),
    kind: t.field({ type: KindRef, required: false }),
    displayName: t.string({ required: false }),
    legalName: t.string({ required: false }),
    companyId: t.string({ required: false }),
    taxId: t.string({ required: false }),
    legalForm: t.string({ required: false }),
    registeredAddress: t.field({ type: AddressInput, required: false }),
    billingAddress: t.field({ type: AddressInput, required: false }),
    countryCode: t.string({ required: false }),
    email: t.string({ required: false }),
    phone: t.string({ required: false }),
    website: t.string({ required: false }),
    defaultLanguage: t.string({ required: false }),
    defaultCurrency: t.string({ required: false }),
  }),
});

/** Drops GraphQL `undefined` keys; Zod schemas validate the remainder. */
function compact<T extends Record<string, unknown>>(input: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(input).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}

const TimingPrecisionRef = builder.enumType('TimingPrecision', {
  values: timingPrecisionSchema.options,
  description: 'Resolution of official result times: whole seconds, tenths or hundredths.',
});

/** Official time precision of the event (replaces the former hundredthPrecision flag). */
builder.prismaObjectField('Event', 'timingPrecision', (t) =>
  t.expose('timingPrecision', { type: TimingPrecisionRef }),
);

const EventTimingSettingsRef = builder
  .objectRef<EventTimingSettings>('EventTimingSettings')
  .implement({
    fields: (t) => ({
      eventId: t.exposeID('eventId'),
      precision: t.expose('precision', { type: TimingPrecisionRef }),
      precisionMs: t.exposeInt('precisionMs'),
      allowedPrecisions: t.expose('allowedPrecisions', {
        type: [TimingPrecisionRef],
        description: 'Precisions the event ruleset allows (CZ OB: whole seconds only).',
      }),
      rulesetId: t.exposeString('rulesetId', { nullable: true }),
      rulesetVersion: t.exposeString('rulesetVersion', { nullable: true }),
    }),
  });

const EventDataSourceRef = builder.enumType('EventDataSource', {
  values: eventDataSourceSchema.options,
  description:
    'System of record of an event (ADR 0022): only its channel writes classes, competitors ' +
    'and results, and externalId values are ids of this system.',
});

/** Null for events created before the setting: every import channel stays open. */
builder.prismaObjectField('Event', 'dataSource', (t) =>
  t.expose('dataSource', { type: EventDataSourceRef, nullable: true }),
);

const EventDataSourceSettingsRef = builder
  .objectRef<EventDataSourceSettings>('EventDataSourceSettings')
  .implement({
    fields: (t) => ({
      eventId: t.exposeID('eventId'),
      source: t.expose('source', { type: EventDataSourceRef, nullable: true }),
      detected: t.expose('detected', {
        type: [EventDataSourceRef],
        description: 'Systems whose data the event already holds.',
      }),
      suggested: t.expose('suggested', {
        type: EventDataSourceRef,
        nullable: true,
        description: 'Recommended source when none is set and the data come from one system.',
      }),
      orisLinked: t.exposeBoolean('orisLinked'),
      allowed: t.expose('allowed', {
        type: [EventDataSourceRef],
        description:
          'Sources the event may switch to now; deleting all event data unlocks the others.',
      }),
    }),
  });

const OwnershipReviewRef = builder
  .objectRef<Awaited<ReturnType<typeof listOwnershipReviews>>[number]>('OwnershipReview')
  .implement({
    description: 'An event without an owner, waiting for a platform administrator (ADR 0034).',
    fields: (t) => ({
      eventId: t.exposeString('eventId'),
      eventName: t.exposeString('eventName'),
      eventDate: t.field({ type: 'DateTime', resolve: (review) => review.eventDate }),
      reason: t.exposeString('reason'),
      previousUserId: t.exposeInt('previousUserId', { nullable: true }),
      createdAt: t.field({ type: 'DateTime', resolve: (review) => review.createdAt }),
    }),
  });

builder.queryFields((t) => ({
  ownershipReviews: t.field({
    type: [OwnershipReviewRef],
    description: 'Ownerless events to resolve. Platform administrators only.',
    resolve: (_, __, ctx) => listOwnershipReviews(ctx.prisma, ctx.auth),
  }),
  eventDataSourceSettings: t.field({
    type: EventDataSourceSettingsRef,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getEventDataSourceSettings(ctx.prisma, ctx.auth, args.eventId),
  }),
  eventTimingSettings: t.field({
    type: EventTimingSettingsRef,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => getEventTimingSettings(ctx.prisma, ctx.auth, args.eventId),
  }),
  myOrganizerOrganizations: t.field({
    type: [OrganizationRef],
    resolve: (_, __, ctx) => listMyOrganizerOrganizations(ctx.prisma, ctx.auth),
  }),
  organizerOrganization: t.field({
    type: OrganizationRef,
    args: { id: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) => getOrganizerOrganization(ctx.prisma, ctx.auth, String(args.id)),
  }),
  organizerMembers: t.field({
    type: [OrganizerMemberRef],
    args: { organizationId: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) =>
      listOrganizerMembers(ctx.prisma, ctx.auth, String(args.organizationId)),
  }),
  organizerBankAccounts: t.field({
    type: [BankAccountRef],
    args: { organizationId: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) =>
      listOrganizerBankAccounts(ctx.prisma, ctx.auth, String(args.organizationId)),
  }),
  organizerRegistryPreview: t.field({
    type: RegistryRecordRef,
    nullable: true,
    args: {
      organizationId: t.arg.id({ required: true }),
      companyId: t.arg.string({ required: true }),
    },
    resolve: (_, args, ctx) =>
      previewOrganizationRegistry(
        ctx.prisma,
        ctx.auth,
        String(args.organizationId),
        args.companyId,
      ),
  }),
  myCzechClubPrefill: t.field({
    type: PrefillRef,
    nullable: true,
    description: "The signed-in user's own ČSOS club, resolved through their ORIS registration.",
    resolve: (_, __, ctx) => getMyCzechClubPrefill(ctx.prisma, ctx.auth),
  }),
  businessRegistryLookup: t.field({
    type: PrefillRef,
    nullable: true,
    args: { companyId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => lookupBusinessRegistry(ctx.auth, args.companyId),
  }),
  organizerEvents: t.field({
    type: [OrganizerEventRef],
    args: { organizationId: t.arg.id({ required: false }) },
    resolve: (_, args, ctx) =>
      listOrganizerEvents(
        ctx.prisma,
        ctx.auth,
        args.organizationId ? String(args.organizationId) : null,
      ),
  }),
  eventStaff: t.field({
    type: [EventMemberRef],
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => listEventMembers(ctx.prisma, ctx.auth, args.eventId),
  }),
  myEventAccess: t.field({
    type: EventPermissionsRef,
    args: { eventId: t.arg.string({ required: true }) },
    resolve: (_, args, ctx) => myEventPermissions(ctx.prisma, ctx.auth, args.eventId),
  }),
}));

builder.mutationFields((t) => ({
  resolveOwnershipReview: t.boolean({
    description: 'Assigns an owner to an ownerless event. Platform administrators only.',
    args: {
      eventId: t.arg.string({ required: true }),
      newOwnerUserId: t.arg.int({ required: true }),
    },
    resolve: async (_, args, ctx) => {
      await resolveOwnershipReview(ctx.prisma, ctx.auth, args);
      return true;
    },
  }),
  setEventDataSource: t.field({
    type: EventDataSourceSettingsRef,
    description:
      'Sets the system of record. DATA_SOURCE_LOCKED when the event already holds data the ' +
      'new source could not keep in sync; source null reopens every channel.',
    args: {
      eventId: t.arg.string({ required: true }),
      source: t.arg({ type: EventDataSourceRef, required: false }),
    },
    resolve: (_, args, ctx) =>
      setEventDataSource(ctx.prisma, ctx.auth, {
        eventId: args.eventId,
        source: args.source ?? null,
      }),
  }),
  setEventTimingPrecision: t.field({
    type: EventTimingSettingsRef,
    args: {
      eventId: t.arg.string({ required: true }),
      precision: t.arg({ type: TimingPrecisionRef, required: true }),
    },
    resolve: (_, args, ctx) => setEventTimingPrecision(ctx.prisma, ctx.auth, args),
  }),
  createOrganizerOrganization: t.field({
    type: OrganizationRef,
    args: { input: t.arg({ type: OrganizationInput, required: true }) },
    resolve: (_, args, ctx) =>
      createOrganizerOrganization(ctx.prisma, ctx.auth, compact(args.input)),
  }),
  updateOrganizerOrganization: t.field({
    type: OrganizationRef,
    args: {
      organizationId: t.arg.id({ required: true }),
      input: t.arg({ type: OrganizationInput, required: true }),
    },
    resolve: (_, args, ctx) => {
      const { slug: _slug, ...fields } = compact(args.input);
      return updateOrganizerOrganization(ctx.prisma, ctx.auth, {
        ...fields,
        organizationId: String(args.organizationId),
      });
    },
  }),
  archiveOrganizerOrganization: t.boolean({
    description:
      'Archives the organization (owners only). Events and payments are kept; the address ' +
      'and the club verification are released for a new organization.',
    args: { organizationId: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) =>
      archiveOrganizerOrganization(ctx.prisma, ctx.auth, String(args.organizationId)),
  }),
  confirmOrganizerRegistry: t.field({
    type: OrganizationRef,
    args: {
      organizationId: t.arg.id({ required: true }),
      companyId: t.arg.string({ required: true }),
    },
    resolve: (_, args, ctx) =>
      confirmOrganizationRegistry(
        ctx.prisma,
        ctx.auth,
        String(args.organizationId),
        args.companyId,
      ),
  }),
  verifyOrganizerClub: t.field({
    type: OrganizationRef,
    description: 'Grants the Verified club badge when the caller is a member of the matching club.',
    args: { organizationId: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) =>
      verifyOrganizerClub(ctx.prisma, ctx.auth, String(args.organizationId)),
  }),
  inviteOrganizerMember: t.field({
    type: InvitationRef,
    args: {
      organizationId: t.arg.id({ required: true }),
      email: t.arg.string({ required: true }),
      roles: t.arg({ type: [OrganizerRoleRef], required: true }),
    },
    resolve: (_, args, ctx) =>
      createOrganizerInvitation(ctx.prisma, ctx.auth, {
        ...args,
        organizationId: String(args.organizationId),
      }),
  }),
  acceptOrganizerInvitation: t.field({
    type: 'String',
    args: { token: t.arg.string({ required: true }) },
    resolve: async (_, args, ctx) =>
      (await acceptOrganizerInvitation(ctx.prisma, ctx.auth, args)).organizationId,
  }),
  setOrganizerMemberRoles: t.boolean({
    args: {
      organizationId: t.arg.id({ required: true }),
      userId: t.arg.int({ required: true }),
      roles: t.arg({ type: [OrganizerRoleRef], required: true }),
    },
    resolve: async (_, args, ctx) => {
      await setOrganizerMemberRoles(ctx.prisma, ctx.auth, {
        ...args,
        organizationId: String(args.organizationId),
      });
      return true;
    },
  }),
  removeOrganizerMember: t.boolean({
    args: { organizationId: t.arg.id({ required: true }), userId: t.arg.int({ required: true }) },
    resolve: (_, args, ctx) =>
      removeOrganizerMember(ctx.prisma, ctx.auth, String(args.organizationId), args.userId),
  }),
  addOrganizerBankAccount: t.field({
    type: BankAccountRef,
    args: {
      organizationId: t.arg.id({ required: true }),
      label: t.arg.string({ required: true }),
      account: t.arg.string({ required: true }),
      bic: t.arg.string({ required: false }),
      accountName: t.arg.string({ required: false }),
      currency: t.arg.string({ required: true }),
      isDefault: t.arg.boolean({ required: false }),
    },
    resolve: (_, args, ctx) =>
      addOrganizerBankAccount(ctx.prisma, ctx.auth, {
        ...compact(args),
        organizationId: String(args.organizationId),
      }),
  }),
  archiveOrganizerBankAccount: t.boolean({
    args: { organizationId: t.arg.id({ required: true }), accountId: t.arg.id({ required: true }) },
    resolve: (_, args, ctx) =>
      archiveOrganizerBankAccount(
        ctx.prisma,
        ctx.auth,
        String(args.organizationId),
        String(args.accountId),
      ),
  }),
  setEventStaffRoles: t.boolean({
    args: {
      eventId: t.arg.string({ required: true }),
      userId: t.arg.int({ required: true }),
      roles: t.arg({ type: [EventStaffRoleRef], required: true }),
    },
    resolve: async (_, args, ctx) => {
      await setEventMemberRoles(ctx.prisma, ctx.auth, args);
      return true;
    },
  }),
  removeEventStaff: t.boolean({
    args: { eventId: t.arg.string({ required: true }), userId: t.arg.int({ required: true }) },
    resolve: (_, args, ctx) => removeEventMember(ctx.prisma, ctx.auth, args.eventId, args.userId),
  }),
  inviteEventStaff: t.field({
    type: InvitationRef,
    args: {
      eventId: t.arg.string({ required: true }),
      email: t.arg.string({ required: true }),
      roles: t.arg({ type: [EventStaffRoleRef], required: true }),
    },
    resolve: (_, args, ctx) => createEventInvitation(ctx.prisma, ctx.auth, args),
  }),
  acceptEventStaffInvitation: t.field({
    type: 'String',
    args: { token: t.arg.string({ required: true }) },
    resolve: async (_, args, ctx) =>
      (await acceptEventInvitation(ctx.prisma, ctx.auth, args)).eventId,
  }),
  transferEventOwnership: t.boolean({
    args: {
      eventId: t.arg.string({ required: true }),
      newOwnerUserId: t.arg.int({ required: true }),
      keepPreviousOwnerAsDirector: t.arg.boolean({ required: false }),
    },
    resolve: async (_, args, ctx) => {
      await transferEventOwnership(ctx.prisma, ctx.auth, {
        eventId: args.eventId,
        newOwnerUserId: args.newOwnerUserId,
        keepPreviousOwnerAs: args.keepPreviousOwnerAsDirector === true ? 'EVENT_DIRECTOR' : 'NONE',
      });
      return true;
    },
  }),
  assignEventToOrganization: t.boolean({
    args: {
      eventId: t.arg.string({ required: true }),
      organizationId: t.arg.id({ required: false }),
    },
    resolve: async (_, args, ctx) => {
      await assignEventToOrganization(
        ctx.prisma,
        ctx.auth,
        args.eventId,
        args.organizationId ? String(args.organizationId) : null,
      );
      return true;
    },
  }),
}));
