import { z } from 'zod';

import { normalizeBankAccountIban } from './bank-account.js';

export const organizerOrganizationKindSchema = z.enum([
  'SPORTS_CLUB',
  'ORIENTEERING_CLUB',
  'FEDERATION',
  'TIMING_COMPANY',
  'EVENT_ORGANIZER',
  'INFORMAL_GROUP',
]);

export const organizerRoleSchema = z.enum([
  'OWNER',
  'ADMINISTRATOR',
  'EVENT_MANAGER',
  'FINANCE_MANAGER',
  'MEMBER',
]);

export const eventStaffRoleSchema = z.enum([
  'OWNER',
  'EVENT_DIRECTOR',
  'REFEREE',
  'TIMING',
  'STARTER',
  'FINISH_OPERATOR',
  'EVENT_OFFICE',
  'CASHDESK_OPERATOR',
  'COURSE_SETTER',
  'COMMENTATOR',
  'VIEWER',
]);

/** Roles that can be granted through invitations or member management (never OWNER). */
export const assignableEventStaffRoleSchema = eventStaffRoleSchema.exclude(['OWNER']);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform(value => (value === '' ? null : value))
    .nullable()
    .optional();

export const postalAddressSchema = z.object({
  street: z.string().trim().min(1).max(191),
  city: z.string().trim().min(1).max(191),
  postalCode: z.string().trim().min(1).max(20),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/),
});

export const organizerOrganizationDetailsSchema = z.object({
  displayName: z.string().trim().min(2).max(191),
  kind: organizerOrganizationKindSchema,
  legalName: optionalText(255),
  companyId: optionalText(32),
  taxId: optionalText(32),
  legalForm: optionalText(128),
  registeredAddress: postalAddressSchema.nullable().optional(),
  billingAddress: postalAddressSchema.nullable().optional(),
  countryCode: z
    .string()
    .trim()
    .regex(/^[A-Z]{2}$/)
    .nullable()
    .optional(),
  email: z.string().trim().email().max(254).nullable().optional(),
  phone: optionalText(32),
  website: z.string().trim().url().max(255).nullable().optional(),
  defaultLanguage: z.enum(['cs', 'en']).default('cs'),
  defaultCurrency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/)
    .default('CZK'),
});

/** ČSOS club abbreviation as used by ORIS, e.g. `CHC`. */
export const csosClubAbbrSchema = z.string().regex(/^[A-Z0-9]{3}$/);

/** Club abbreviation of a ČSOS registration number (`CHC8901` -> `CHC`). */
export function clubAbbrFromRegistration(registration: string): string | null {
  const match = /^([A-Z0-9]{3})\d{4}$/.exec(registration.trim().toUpperCase());
  return match?.[1] ?? null;
}

/** Marks slugs of archived organizations; new slugs must not contain it. */
export const ARCHIVED_SLUG_MARKER = '-archived-';

export const createOrganizerOrganizationInputSchema = organizerOrganizationDetailsSchema.extend({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9](?:[a-z0-9-]{1,62}[a-z0-9])$/,
      'Use 3–64 lowercase letters, digits or hyphens.'
    )
    .refine(value => !value.includes(ARCHIVED_SLUG_MARKER), 'This identifier is reserved.'),
});

export const updateOrganizerOrganizationInputSchema = organizerOrganizationDetailsSchema
  .partial()
  .extend({ organizationId: z.string().min(1).max(64) });

export const organizerBankAccountInputSchema = z.object({
  organizationId: z.string().min(1).max(64),
  label: z.string().trim().min(1).max(191),
  account: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .transform((value, context) => {
      const iban = normalizeBankAccountIban(value);
      if (!iban) {
        context.addIssue({
          code: 'custom',
          message: 'Enter a valid IBAN or Czech account number.',
        });
        return z.NEVER;
      }
      return iban;
    }),
  bic: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/, 'Enter a valid BIC.')
    .nullable()
    .optional(),
  accountName: optionalText(191),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/),
  isDefault: z.boolean().default(false),
});

export const organizerInvitationInputSchema = z.object({
  organizationId: z.string().min(1).max(64),
  email: z.string().trim().toLowerCase().email().max(254),
  roles: z.array(organizerRoleSchema).min(1).max(5),
});

export const eventInvitationInputSchema = z.object({
  eventId: z.string().min(1).max(64),
  email: z.string().trim().toLowerCase().email().max(254),
  roles: z.array(assignableEventStaffRoleSchema).min(1).max(10),
});

export const setOrganizerMemberRolesInputSchema = z.object({
  organizationId: z.string().min(1).max(64),
  userId: z.number().int().positive(),
  roles: z.array(organizerRoleSchema).min(1).max(5),
});

export const setEventMemberRolesInputSchema = z.object({
  eventId: z.string().min(1).max(64),
  userId: z.number().int().positive(),
  roles: z.array(assignableEventStaffRoleSchema).min(1).max(10),
});

export const transferEventOwnershipInputSchema = z.object({
  eventId: z.string().min(1).max(64),
  newOwnerUserId: z.number().int().positive(),
  /** Keep the previous owner as event director (default) or remove them. */
  // The former owner keeps nothing unless a role is explicitly assigned (ADR 0034).
  keepPreviousOwnerAs: z.enum(['EVENT_DIRECTOR', 'NONE']).default('NONE'),
});

export const acceptInvitationInputSchema = z.object({
  token: z.string().trim().min(32).max(128),
});

export type OrganizerOrganizationKind = z.infer<typeof organizerOrganizationKindSchema>;
export type OrganizerRole = z.infer<typeof organizerRoleSchema>;
export type EventStaffRole = z.infer<typeof eventStaffRoleSchema>;
export type PostalAddress = z.infer<typeof postalAddressSchema>;
export type CreateOrganizerOrganizationInput = z.infer<
  typeof createOrganizerOrganizationInputSchema
>;
export type UpdateOrganizerOrganizationInput = z.infer<
  typeof updateOrganizerOrganizationInputSchema
>;
export type OrganizerBankAccountInput = z.infer<typeof organizerBankAccountInputSchema>;

/** Resolution of official result times (whole seconds, tenths, hundredths). */
export const timingPrecisionSchema = z.enum(['SECONDS', 'TENTHS', 'HUNDREDTHS']);
export type TimingPrecision = z.infer<typeof timingPrecisionSchema>;

export const setEventTimingPrecisionInputSchema = z.object({
  eventId: z.string().trim().min(1).max(191),
  precision: timingPrecisionSchema,
});
export type SetEventTimingPrecisionInput = z.infer<typeof setEventTimingPrecisionInputSchema>;
