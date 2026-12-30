import { useApolloClient, useQuery } from '@apollo/client/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EMPTY_ORGANIZATION_FORM,
  type OrganizationFormField,
  type OrganizationFormValues,
} from './organization-form';
import {
  BUSINESS_REGISTRY_LOOKUP,
  MY_CZECH_CLUB_PREFILL,
  type BusinessRegistryLookupData,
  type MyCzechClubPrefillData,
  type OrganizationPrefill,
} from './organizer.gql';

export type PrefillStatus =
  | { kind: 'idle' | 'loading' | 'filled' | 'notFound' | 'failed' }
  | { kind: 'club'; abbr: string };

type TextFields = Exclude<OrganizationFormField, 'kind'>;

interface PrefillForm {
  getFieldValue: (field: OrganizationFormField) => string;
  setFieldValue: (field: TextFields, value: string) => void;
}

const COMPANY_ID = /^\d{8}$/;

const withProtocol = (website: string) =>
  /^https?:\/\//i.test(website) ? website : `https://${website}`;

/** Fields a registry record describes: a newly looked-up IČO replaces them. */
function legalValues(
  record: OrganizationPrefill
): Partial<OrganizationFormValues> {
  return {
    legalName: record.legalName ?? '',
    legalForm: record.legalForm ?? '',
    taxId: record.taxId ?? '',
    street: record.street ?? '',
    city: record.city ?? '',
    postalCode: record.postalCode ?? '',
    addressCountryCode: record.countryCode ?? 'CZ',
  };
}

function clubValues(
  club: OrganizationPrefill
): Partial<OrganizationFormValues> {
  return {
    ...legalValues(club),
    slug: club.abbr?.toLowerCase() ?? '',
    displayName: club.displayName ?? '',
    companyId: club.companyId ?? '',
    email: club.email ?? '',
    phone: club.phone ?? '',
    website: club.website ? withProtocol(club.website) : '',
  };
}

/**
 * Create-form prefill: the user's own ČSOS club on load and an ARES lookup
 * when a complete IČO is typed. Nothing is saved until the form is submitted.
 */
export function useOrganizationPrefill(form: PrefillForm, enabled: boolean) {
  const client = useApolloClient();
  const [status, setStatus] = useState<PrefillStatus>({ kind: 'idle' });
  const latestCompanyId = useRef('');
  const clubApplied = useRef(false);
  // What the hook wrote, and for which IČO, so another company never inherits it.
  const filled = useRef(new Map<TextFields, string>());
  const filledFor = useRef('');
  // A failed club prefill leaves the empty form, which is fully usable.
  const { data } = useQuery<MyCzechClubPrefillData>(MY_CZECH_CLUB_PREFILL, {
    skip: !enabled,
  });
  const club = data?.myCzechClubPrefill;

  const fill = useCallback(
    (field: TextFields, value: string) => {
      form.setFieldValue(field, value);
      filled.current.set(field, value);
    },
    [form]
  );

  /** Restores the default of every prefilled field the user has not edited. */
  const revertFilled = () => {
    for (const [field, value] of filled.current) {
      if (form.getFieldValue(field) === value)
        form.setFieldValue(field, EMPTY_ORGANIZATION_FORM[field]);
    }
    filled.current.clear();
    filledFor.current = '';
  };

  /** Fills the fields still at their default with the user's own club. */
  const applyClub = useCallback(
    (record: OrganizationPrefill) => {
      for (const [key, value] of Object.entries(clubValues(record))) {
        const field = key as TextFields;
        // Never replace what the user already typed.
        if (
          value &&
          form.getFieldValue(field) === EMPTY_ORGANIZATION_FORM[field]
        )
          fill(field, value);
      }
      filledFor.current = record.companyId ?? '';
      if (record.abbr) setStatus({ kind: 'club', abbr: record.abbr });
    },
    [fill, form]
  );

  const isClubForm = useCallback(
    () => form.getFieldValue('kind') === EMPTY_ORGANIZATION_FORM.kind,
    [form]
  );

  useEffect(() => {
    if (!club || clubApplied.current) return;
    clubApplied.current = true;
    // The user is already describing somebody else: leave the form alone.
    const typed = form.getFieldValue('companyId').trim();
    if ((typed && typed !== club.companyId) || !isClubForm()) return;
    applyClub(club);
  }, [applyClub, club, form, isClubForm]);

  const lookupCompany = async (value: string) => {
    const companyId = value.trim();
    latestCompanyId.current = companyId;
    // Any other value, even an empty or partial one, orphans the old record.
    if (filledFor.current && filledFor.current !== companyId) {
      // The typed IČO itself stays; everything describing the old one goes.
      filled.current.delete('companyId');
      revertFilled();
    }
    if (!enabled || !COMPANY_ID.test(companyId)) {
      setStatus({ kind: 'idle' });
      return;
    }
    // Back to the user's own club: restore it, including what ARES lacks.
    if (club && club.companyId === companyId && isClubForm()) {
      applyClub(club);
      return;
    }
    setStatus({ kind: 'loading' });
    try {
      const result = await client.query<BusinessRegistryLookupData>({
        query: BUSINESS_REGISTRY_LOOKUP,
        variables: { companyId },
      });
      // A newer input supersedes this answer.
      if (latestCompanyId.current !== companyId) return;
      const record = result.data?.businessRegistryLookup;
      if (!record) {
        setStatus({ kind: 'notFound' });
        return;
      }
      for (const [key, next] of Object.entries(legalValues(record))) {
        fill(key as TextFields, next);
      }
      if (!form.getFieldValue('displayName').trim() && record.displayName)
        fill('displayName', record.displayName);
      filledFor.current = companyId;
      setStatus({ kind: 'filled' });
    } catch {
      // Shown to the user; the fields stay editable by hand.
      if (latestCompanyId.current === companyId) setStatus({ kind: 'failed' });
    }
  };

  return { status, lookupCompany };
}
