import { Select } from '@/components/atoms/Select';
import { Label } from '@/components/ui/label';
import { getCountryOptions } from '@/lib/countries';
import { useQuery } from '@apollo/client/react';
import type { Country } from '@repo/shared';
import { useTranslation } from 'react-i18next';
import { ORGANIZER_COUNTRIES } from './organizer.gql';

/** Radix Select items cannot have an empty value. */
const NO_COUNTRY = 'none';

export interface OrganizationCountrySelectProps {
  id: string;
  label: string;
  /** ISO 3166-1 alpha-2 code, or an empty string when not set. */
  value: string;
  onValueChange: (value: string) => void;
  /** Offers an item that clears the value. */
  optional?: boolean;
  disabled?: boolean;
  error?: string;
}

export function OrganizationCountrySelect({
  id,
  label,
  value,
  onValueChange,
  optional = false,
  disabled = false,
  error,
}: OrganizationCountrySelectProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n?.resolvedLanguage ?? i18n?.language ?? 'cs';
  const { data, error: loadError } = useQuery<{ countries: Country[] }>(
    ORGANIZER_COUNTRIES
  );
  const countries = getCountryOptions(data?.countries ?? [], locale);
  // A stored code must stay visible while loading or if the list lacks it.
  const isUnlisted =
    value !== '' && !countries.some(country => country.value === value);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select
        id={id}
        className="h-10 w-full"
        maxHeightClass="max-h-60"
        disabled={disabled}
        value={value || NO_COUNTRY}
        // Radix reports an empty value while the option list is changing.
        onValueChange={next => {
          if (next) onValueChange(next === NO_COUNTRY ? '' : next);
        }}
        options={[
          ...(optional
            ? [
                {
                  value: NO_COUNTRY,
                  label: t('Pages.Organizer.Form.NoCountry'),
                },
              ]
            : []),
          ...(isUnlisted ? [{ value, label: value }] : []),
          ...countries,
        ]}
      />
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('Billing.CountriesFailed')}
        </p>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
