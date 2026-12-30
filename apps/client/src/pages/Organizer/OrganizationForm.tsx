import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  organizerOrganizationKindSchema,
  type OrganizerOrganizationKind,
} from '@repo/shared';
import { useForm } from '@tanstack/react-form';
import { Loader2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  validateOrganizationForm,
  type OrganizationFormField,
  type OrganizationFormValues,
} from './organization-form';
import { OrganizationCountrySelect } from './OrganizationCountrySelect';
import { OrganizationCurrencySelect } from './OrganizationCurrencySelect';
import type { OrganizerOrganizationInput } from './organizer.gql';
import { ApiErrorAlert } from './OrganizerParts';
import { useOrganizationPrefill } from './useOrganizationPrefill';
import { useOrganizerLabels } from './useOrganizerLabels';

type TextField = Exclude<OrganizationFormField, 'kind'>;

export interface OrganizationFormProps {
  mode: 'create' | 'edit';
  initialValues: OrganizationFormValues;
  /** Resolves on success; rejections are shown above the submit button. */
  onSubmit: (input: OrganizerOrganizationInput) => Promise<void>;
  submitLabel: string;
  readOnly?: boolean;
  footer?: ReactNode;
}

const LANGUAGES = ['cs', 'en'] as const;

export function OrganizationForm({
  mode,
  initialValues,
  onSubmit,
  submitLabel,
  readOnly = false,
  footer,
}: OrganizationFormProps) {
  const { t } = useTranslation();
  const labels = useOrganizerLabels();
  const [submitError, setSubmitError] = useState<unknown>(null);

  const form = useForm({
    defaultValues: initialValues,
    validators: {
      onSubmit: ({ value }) => {
        const result = validateOrganizationForm(value, mode);
        if (result.ok) return undefined;
        const fields: Partial<Record<OrganizationFormField, string>> = {};
        for (const field of Object.keys(result.fields)) {
          fields[field as OrganizationFormField] = validationMessage(
            field as OrganizationFormField
          );
        }
        return { fields };
      },
    },
    onSubmit: async ({ value }) => {
      const result = validateOrganizationForm(value, mode);
      if (!result.ok) return;
      setSubmitError(null);
      try {
        await onSubmit(result.input);
      } catch (error: unknown) {
        setSubmitError(error);
      }
    },
  });

  const prefill = useOrganizationPrefill(form, mode === 'create');
  const lookupMessage = {
    idle: null,
    club: null,
    loading: t('Pages.Organizer.Prefill.Loading'),
    filled: t('Pages.Organizer.Prefill.Filled'),
    notFound: t('Pages.Organizer.Registry.NotFound'),
    failed: t('Pages.Organizer.Prefill.Failed'),
  }[prefill.status.kind];

  function validationMessage(field: OrganizationFormField): string {
    switch (field) {
      case 'slug':
        return t('Pages.Organizer.Validation.Slug');
      case 'displayName':
        return t('Pages.Organizer.Validation.DisplayName');
      case 'email':
        return t('Pages.Organizer.Validation.Email');
      case 'website':
        return t('Pages.Organizer.Validation.Website');
      case 'countryCode':
      case 'addressCountryCode':
        return t('Pages.Organizer.Validation.CountryCode');
      case 'defaultCurrency':
        return t('Pages.Organizer.Validation.Currency');
      case 'street':
      case 'city':
      case 'postalCode':
        return t('Pages.Organizer.Validation.Address');
      default:
        return t('Pages.Organizer.Validation.Invalid');
    }
  }

  const text = (
    name: TextField,
    label: string,
    options: {
      type?: string;
      hint?: string | undefined;
      placeholder?: string;
      autoComplete?: string;
      className?: string;
      onValueChange?: (value: string) => void;
    } = {}
  ) => (
    <form.Field name={name}>
      {field => {
        const id = `organization-${name}`;
        const error = field.state.meta.errors.filter(Boolean).join(', ');
        const describedBy = [
          options.hint ? `${id}-hint` : null,
          error ? `${id}-error` : null,
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <div className={options.className ?? 'space-y-1.5'}>
            <Label htmlFor={id}>{label}</Label>
            <Input
              id={id}
              name={name}
              type={options.type ?? 'text'}
              value={field.state.value}
              autoComplete={options.autoComplete ?? 'off'}
              readOnly={readOnly}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy || undefined}
              onBlur={field.handleBlur}
              placeholder={options.placeholder}
              onChange={event => {
                field.handleChange(event.target.value);
                options.onValueChange?.(event.target.value);
              }}
            />
            {options.hint ? (
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {options.hint}
              </p>
            ) : null}
            {error ? (
              <p id={`${id}-error`} className="text-sm text-destructive">
                {error}
              </p>
            ) : null}
          </div>
        );
      }}
    </form.Field>
  );

  const country = (
    name: 'countryCode' | 'addressCountryCode',
    label: string,
    optional = false
  ) => (
    <form.Field name={name}>
      {field => (
        <OrganizationCountrySelect
          id={`organization-${name}`}
          label={label}
          value={field.state.value}
          optional={optional}
          disabled={readOnly}
          error={field.state.meta.errors.filter(Boolean).join(', ')}
          onValueChange={value => field.handleChange(value)}
        />
      )}
    </form.Field>
  );

  return (
    <form
      noValidate
      className="space-y-6"
      onSubmit={event => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
    >
      {prefill.status.kind === 'club' ? (
        <p role="status" className="text-sm text-ink-muted">
          {t('Pages.Organizer.Prefill.Club', { abbr: prefill.status.abbr })}
        </p>
      ) : null}

      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={readOnly}>
        <legend className="mb-2 text-base font-semibold">
          {t('Pages.Organizer.Form.Basics')}
        </legend>
        {mode === 'create'
          ? text('slug', t('Pages.Organizer.Form.Slug'), {
              hint: t('Pages.Organizer.Form.SlugHint'),
              placeholder: t('Pages.Organizer.Form.SlugPlaceholder'),
            })
          : null}
        {text('displayName', t('Pages.Organizer.Form.DisplayName'), {
          autoComplete: 'organization',
        })}
        <form.Field name="kind">
          {field => (
            <div className="space-y-1.5">
              <Label id="organization-kind-label">
                {t('Pages.Organizer.Form.Kind')}
              </Label>
              <Select
                value={field.state.value}
                disabled={readOnly}
                onValueChange={value =>
                  field.handleChange(value as OrganizerOrganizationKind)
                }
              >
                <SelectTrigger
                  aria-labelledby="organization-kind-label"
                  className="h-10"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {organizerOrganizationKindSchema.options.map(kind => (
                    <SelectItem key={kind} value={kind}>
                      {labels.kind(kind)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>
        {text('email', t('Pages.Organizer.Form.Email'), {
          type: 'email',
          autoComplete: 'email',
        })}
        {text('phone', t('Pages.Organizer.Form.Phone'), {
          type: 'tel',
          autoComplete: 'tel',
        })}
        {text('website', t('Pages.Organizer.Form.Website'), {
          type: 'url',
          hint: t('Pages.Organizer.Form.WebsiteHint'),
        })}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-2" disabled={readOnly}>
        <legend className="mb-2 text-base font-semibold">
          {t('Pages.Organizer.Form.Legal')}
        </legend>
        {text('legalName', t('Pages.Organizer.Form.LegalName'))}
        {text('legalForm', t('Pages.Organizer.Form.LegalForm'))}
        {text('companyId', t('Pages.Organizer.Form.CompanyId'), {
          hint:
            mode === 'create'
              ? (lookupMessage ?? t('Pages.Organizer.Prefill.CompanyIdHint'))
              : undefined,
          onValueChange: value => void prefill.lookupCompany(value),
        })}
        {text('taxId', t('Pages.Organizer.Form.TaxId'))}
        {text('street', t('Pages.Organizer.Form.Street'), {
          autoComplete: 'street-address',
          className: 'space-y-1.5 sm:col-span-2',
        })}
        {text('city', t('Pages.Organizer.Form.City'), {
          autoComplete: 'address-level2',
        })}
        {text('postalCode', t('Pages.Organizer.Form.PostalCode'), {
          autoComplete: 'postal-code',
        })}
        {country(
          'addressCountryCode',
          t('Pages.Organizer.Form.AddressCountry')
        )}
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3" disabled={readOnly}>
        <legend className="mb-2 text-base font-semibold">
          {t('Pages.Organizer.Form.Defaults')}
        </legend>
        {country('countryCode', t('Pages.Organizer.Form.Country'), true)}
        <form.Field name="defaultCurrency">
          {field => (
            <OrganizationCurrencySelect
              id="organization-defaultCurrency"
              label={t('Pages.Organizer.Form.Currency')}
              value={field.state.value}
              disabled={readOnly}
              error={field.state.meta.errors.filter(Boolean).join(', ')}
              onValueChange={value => field.handleChange(value)}
            />
          )}
        </form.Field>
        <form.Field name="defaultLanguage">
          {field => (
            <div className="space-y-1.5">
              <Label id="organization-language-label">
                {t('Pages.Organizer.Form.Language')}
              </Label>
              <Select
                value={field.state.value}
                disabled={readOnly}
                onValueChange={value => field.handleChange(value)}
              >
                <SelectTrigger
                  aria-labelledby="organization-language-label"
                  className="h-10"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LANGUAGES.map(language => (
                    <SelectItem key={language} value={language}>
                      {t(`Pages.Organizer.Form.Languages.${language}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </form.Field>
      </fieldset>

      {submitError ? <ApiErrorAlert error={submitError} /> : null}

      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <form.Subscribe selector={state => state.isSubmitting}>
            {isSubmitting => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : null}
                {submitLabel}
              </Button>
            )}
          </form.Subscribe>
          {footer}
        </div>
      )}
    </form>
  );
}
