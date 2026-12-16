import {
  createOrganizerOrganizationInputSchema,
  organizerOrganizationDetailsSchema,
  type OrganizerOrganizationKind,
} from '@repo/shared';
import type { z } from 'zod';
import type {
  OrganizerOrganization,
  OrganizerOrganizationInput,
} from './organizer.gql';

/** Flat string values edited by the organization form. */
export interface OrganizationFormValues {
  slug: string;
  kind: OrganizerOrganizationKind;
  displayName: string;
  legalName: string;
  companyId: string;
  taxId: string;
  legalForm: string;
  email: string;
  phone: string;
  website: string;
  countryCode: string;
  street: string;
  city: string;
  postalCode: string;
  addressCountryCode: string;
  defaultLanguage: string;
  defaultCurrency: string;
}

export type OrganizationFormField = keyof OrganizationFormValues;

export const EMPTY_ORGANIZATION_FORM: OrganizationFormValues = {
  slug: '',
  kind: 'ORIENTEERING_CLUB',
  displayName: '',
  legalName: '',
  companyId: '',
  taxId: '',
  legalForm: '',
  email: '',
  phone: '',
  website: '',
  countryCode: 'CZ',
  street: '',
  city: '',
  postalCode: '',
  addressCountryCode: 'CZ',
  defaultLanguage: 'cs',
  defaultCurrency: 'CZK',
};

export function organizationToFormValues(
  organization: OrganizerOrganization
): OrganizationFormValues {
  return {
    slug: organization.slug,
    kind: organization.kind,
    displayName: organization.displayName,
    legalName: organization.legalName ?? '',
    companyId: organization.companyId ?? '',
    taxId: organization.taxId ?? '',
    legalForm: organization.legalForm ?? '',
    email: organization.email ?? '',
    phone: organization.phone ?? '',
    website: organization.website ?? '',
    countryCode: organization.countryCode ?? '',
    street: organization.registeredAddress?.street ?? '',
    city: organization.registeredAddress?.city ?? '',
    postalCode: organization.registeredAddress?.postalCode ?? '',
    addressCountryCode: organization.registeredAddress?.countryCode ?? 'CZ',
    defaultLanguage: organization.defaultLanguage,
    defaultCurrency: organization.defaultCurrency,
  };
}

const optional = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

const ADDRESS_FIELDS = ['street', 'city', 'postalCode'] as const;

/** Maps schema issue paths back to form fields. */
const ISSUE_FIELD: Record<string, OrganizationFormField> = {
  slug: 'slug',
  kind: 'kind',
  displayName: 'displayName',
  legalName: 'legalName',
  companyId: 'companyId',
  taxId: 'taxId',
  legalForm: 'legalForm',
  email: 'email',
  phone: 'phone',
  website: 'website',
  countryCode: 'countryCode',
  defaultLanguage: 'defaultLanguage',
  defaultCurrency: 'defaultCurrency',
  'registeredAddress.street': 'street',
  'registeredAddress.city': 'city',
  'registeredAddress.postalCode': 'postalCode',
  'registeredAddress.countryCode': 'addressCountryCode',
};

export type OrganizationValidationResult =
  | { ok: true; input: OrganizerOrganizationInput }
  | { ok: false; fields: Partial<Record<OrganizationFormField, true>> };

/**
 * Validates form values with the shared Zod contracts and builds the GraphQL
 * input. `create` also validates the slug; edits never send it.
 */
export function validateOrganizationForm(
  values: OrganizationFormValues,
  mode: 'create' | 'edit'
): OrganizationValidationResult {
  const hasAddress = ADDRESS_FIELDS.some(field => values[field].trim() !== '');
  const details = {
    kind: values.kind,
    displayName: values.displayName.trim(),
    legalName: optional(values.legalName),
    companyId: optional(values.companyId),
    taxId: optional(values.taxId),
    legalForm: optional(values.legalForm),
    email: optional(values.email),
    phone: optional(values.phone),
    website: optional(values.website),
    countryCode: optional(values.countryCode.toUpperCase()),
    registeredAddress: hasAddress
      ? {
          street: values.street.trim(),
          city: values.city.trim(),
          postalCode: values.postalCode.trim(),
          countryCode: values.addressCountryCode.trim().toUpperCase(),
        }
      : null,
    defaultLanguage: values.defaultLanguage,
    defaultCurrency: values.defaultCurrency.trim().toUpperCase(),
  };
  const schema: z.ZodType =
    mode === 'create'
      ? createOrganizerOrganizationInputSchema
      : organizerOrganizationDetailsSchema;
  const candidate =
    mode === 'create' ? { ...details, slug: values.slug.trim() } : details;
  const result = schema.safeParse(candidate);
  if (!result.success) {
    const fields: Partial<Record<OrganizationFormField, true>> = {};
    for (const issue of result.error.issues) {
      const field = ISSUE_FIELD[issue.path.map(String).join('.')];
      if (field) fields[field] = true;
    }
    return { ok: false, fields };
  }
  const input: OrganizerOrganizationInput = {
    ...details,
    ...(mode === 'create' ? { slug: values.slug.trim().toLowerCase() } : {}),
  };
  if (mode === 'edit' && !hasAddress) {
    // `null` keeps the stored address; the API has no "clear" semantics.
    delete input.registeredAddress;
  }
  return { ok: true, input };
}

/**
 * Keeps only changed keys. The server clears the registry verification when
 * legal fields are sent, so unchanged values must not be re-sent.
 */
export function changedOrganizationInput(
  next: OrganizerOrganizationInput,
  previous: OrganizerOrganizationInput
): OrganizerOrganizationInput {
  const changed: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    const before = (previous as Record<string, unknown>)[key];
    if (JSON.stringify(value) !== JSON.stringify(before)) changed[key] = value;
  }
  return changed as OrganizerOrganizationInput;
}
