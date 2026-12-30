import { Select } from '@/components/atoms/Select';
import { Label } from '@/components/ui/label';
import { getCurrencyOptions } from '@/lib/currencies';
import { useQuery } from '@apollo/client/react';
import { useTranslation } from 'react-i18next';
import { ORGANIZER_CURRENCIES } from './organizer.gql';

export interface OrganizationCurrencySelectProps {
  id: string;
  label: string;
  /** ISO 4217 alpha-3 code. */
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
}

export function OrganizationCurrencySelect({
  id,
  label,
  value,
  onValueChange,
  disabled = false,
  error,
}: OrganizationCurrencySelectProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n?.resolvedLanguage ?? i18n?.language ?? 'cs';
  const { data, error: loadError } = useQuery<{
    currencies: { iso4217Alpha3: string; name: string }[];
  }>(ORGANIZER_CURRENCIES);
  const currencies = getCurrencyOptions(data?.currencies ?? [], locale);
  // A stored code must stay visible while loading or if the list lacks it.
  const isUnlisted =
    value !== '' && !currencies.some(currency => currency.value === value);

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select
        id={id}
        className="h-10 w-full"
        maxHeightClass="max-h-60"
        disabled={disabled}
        value={value}
        // Radix reports an empty value while the option list is changing.
        onValueChange={next => {
          if (next) onValueChange(next);
        }}
        options={[
          ...(isUnlisted ? [{ value, label: value }] : []),
          ...currencies,
        ]}
      />
      {loadError ? (
        <p role="alert" className="text-sm text-destructive">
          {t('Pages.Organizer.Form.CurrenciesFailed')}
        </p>
      ) : null}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
