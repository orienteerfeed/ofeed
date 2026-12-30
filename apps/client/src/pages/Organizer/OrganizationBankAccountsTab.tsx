import { ConfirmDialog } from '@/components/molecules/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { toast } from '@/utils/toast';
import { useMutation, useQuery } from '@apollo/client/react';
import { organizerBankAccountInputSchema } from '@repo/shared';
import { useForm } from '@tanstack/react-form';
import { Loader2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ADD_ORGANIZER_BANK_ACCOUNT,
  ARCHIVE_ORGANIZER_BANK_ACCOUNT,
  ORGANIZER_BANK_ACCOUNTS,
  type AddOrganizerBankAccountData,
  type ArchiveOrganizerBankAccountData,
  type OrganizerBankAccount,
  type OrganizerBankAccountsData,
} from './organizer.gql';
import { OrganizationCurrencySelect } from './OrganizationCurrencySelect';
import { ApiErrorAlert, SectionLoading } from './OrganizerParts';

export interface OrganizationBankAccountsTabProps {
  organizationId: string;
  canManage: boolean;
  defaultCurrency: string;
}

/** Groups an IBAN in blocks of four for readability. */
export function formatIban(iban: string): string {
  return iban
    .replace(/\s+/g, '')
    .replace(/(.{4})/g, '$1 ')
    .trim();
}

export function OrganizationBankAccountsTab({
  organizationId,
  canManage,
  defaultCurrency,
}: OrganizationBankAccountsTabProps) {
  const { t } = useTranslation();
  const [archiving, setArchiving] = useState<OrganizerBankAccount | null>(null);
  const [archiveError, setArchiveError] = useState<unknown>(null);
  const { data, loading, error } = useQuery<OrganizerBankAccountsData>(
    ORGANIZER_BANK_ACCOUNTS,
    { variables: { organizationId } }
  );
  const [archive] = useMutation<ArchiveOrganizerBankAccountData>(
    ARCHIVE_ORGANIZER_BANK_ACCOUNT,
    {
      refetchQueries: [
        { query: ORGANIZER_BANK_ACCOUNTS, variables: { organizationId } },
      ],
      awaitRefetchQueries: true,
    }
  );

  const confirmArchive = async () => {
    const account = archiving;
    setArchiving(null);
    if (!account) return;
    setArchiveError(null);
    try {
      await archive({ variables: { organizationId, accountId: account.id } });
      toast({
        title: t('Pages.Organizer.BankAccounts.Archived'),
        variant: 'success',
      });
    } catch (failure: unknown) {
      setArchiveError(failure);
    }
  };

  const accounts = data?.organizerBankAccounts ?? [];

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>{t('Pages.Organizer.BankAccounts.Title')}</CardTitle>
          <CardDescription>
            {t('Pages.Organizer.BankAccounts.Description')}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {archiveError ? <ApiErrorAlert error={archiveError} /> : null}
          {loading && !data ? (
            <SectionLoading label={t('Pages.Organizer.Loading')} />
          ) : error && !data ? (
            <ApiErrorAlert error={error} />
          ) : accounts.length === 0 ? (
            <p className="text-sm text-ink-muted">
              {t('Pages.Organizer.BankAccounts.Empty')}
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>
                    {t('Pages.Organizer.BankAccounts.Label')}
                  </TableHead>
                  <TableHead>
                    {t('Pages.Organizer.BankAccounts.Iban')}
                  </TableHead>
                  <TableHead className="hidden md:table-cell">
                    {t('Pages.Organizer.BankAccounts.Bic')}
                  </TableHead>
                  <TableHead>
                    {t('Pages.Organizer.BankAccounts.Currency')}
                  </TableHead>
                  {canManage ? (
                    <TableHead className="text-right">
                      {t('Pages.Organizer.Common.Actions')}
                    </TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map(account => (
                  <TableRow key={account.id}>
                    <TableCell className="font-medium">
                      {account.label}
                      {account.isDefault ? (
                        <Badge variant="secondary" className="ml-2">
                          {t('Pages.Organizer.BankAccounts.Default')}
                        </Badge>
                      ) : null}
                      {account.accountName ? (
                        <span className="block text-xs text-ink-muted">
                          {account.accountName}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {formatIban(account.iban)}
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {account.bic ?? '—'}
                    </TableCell>
                    <TableCell>{account.currency}</TableCell>
                    {canManage ? (
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          aria-label={t(
                            'Pages.Organizer.BankAccounts.ArchiveAccount',
                            { label: account.label }
                          )}
                          onClick={() => setArchiving(account)}
                        >
                          {t('Pages.Organizer.BankAccounts.Archive')}
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {canManage ? (
        <AddBankAccountCard
          organizationId={organizationId}
          defaultCurrency={defaultCurrency}
        />
      ) : null}

      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={open => {
          if (!open) setArchiving(null);
        }}
        title={t('Pages.Organizer.BankAccounts.ArchiveTitle')}
        description={t('Pages.Organizer.BankAccounts.ArchiveDescription', {
          label: archiving?.label ?? '',
        })}
        confirmText={t('Pages.Organizer.BankAccounts.Archive')}
        cancelText={t('Pages.Organizer.Common.Cancel')}
        variant="destructive"
        onConfirm={() => void confirmArchive()}
      />
    </div>
  );
}

interface BankAccountFormValues {
  label: string;
  account: string;
  bic: string;
  accountName: string;
  currency: string;
  isDefault: boolean;
}

type BankAccountField = keyof BankAccountFormValues;

function AddBankAccountCard({
  organizationId,
  defaultCurrency,
}: {
  organizationId: string;
  defaultCurrency: string;
}) {
  const { t } = useTranslation();
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [add] = useMutation<AddOrganizerBankAccountData>(
    ADD_ORGANIZER_BANK_ACCOUNT,
    {
      refetchQueries: [
        { query: ORGANIZER_BANK_ACCOUNTS, variables: { organizationId } },
      ],
      awaitRefetchQueries: true,
    }
  );

  const fieldMessage = (field: BankAccountField): string => {
    switch (field) {
      case 'account':
        return t('Pages.Organizer.Validation.Iban');
      case 'bic':
        return t('Pages.Organizer.Validation.Bic');
      case 'currency':
        return t('Pages.Organizer.Validation.Currency');
      case 'label':
        return t('Pages.Organizer.Validation.Required');
      default:
        return t('Pages.Organizer.Validation.Invalid');
    }
  };

  const toCandidate = (value: BankAccountFormValues) => ({
    organizationId,
    label: value.label,
    account: value.account,
    bic: value.bic.trim() === '' ? null : value.bic,
    accountName: value.accountName,
    currency: value.currency.trim().toUpperCase(),
    isDefault: value.isDefault,
  });

  const defaultValues: BankAccountFormValues = {
    label: '',
    account: '',
    bic: '',
    accountName: '',
    currency: defaultCurrency,
    isDefault: false,
  };

  const form = useForm({
    defaultValues,
    validators: {
      onSubmit: ({ value }) => {
        const parsed = organizerBankAccountInputSchema.safeParse(
          toCandidate(value)
        );
        if (parsed.success) return undefined;
        const fields: Partial<Record<BankAccountField, string>> = {};
        for (const issue of parsed.error.issues) {
          const field = issue.path[0];
          if (typeof field === 'string' && field in defaultValues) {
            fields[field as BankAccountField] = fieldMessage(
              field as BankAccountField
            );
          }
        }
        return { fields };
      },
    },
    onSubmit: async ({ value, formApi }) => {
      const parsed = organizerBankAccountInputSchema.safeParse(
        toCandidate(value)
      );
      if (!parsed.success) return;
      setSubmitError(null);
      try {
        await add({
          variables: {
            organizationId,
            label: parsed.data.label,
            account: parsed.data.account,
            bic: parsed.data.bic ?? null,
            accountName: parsed.data.accountName ?? null,
            currency: parsed.data.currency,
            isDefault: parsed.data.isDefault,
          },
        });
        formApi.reset();
        toast({
          title: t('Pages.Organizer.BankAccounts.Added'),
          variant: 'success',
        });
      } catch (failure: unknown) {
        setSubmitError(failure);
      }
    },
  });

  const text = (
    name: Exclude<BankAccountField, 'isDefault'>,
    label: string,
    hint?: string
  ) => (
    <form.Field name={name}>
      {field => {
        const id = `bank-account-${name}`;
        const error = field.state.meta.errors.filter(Boolean).join(', ');
        const describedBy = [
          hint ? `${id}-hint` : null,
          error ? `${id}-error` : null,
        ]
          .filter(Boolean)
          .join(' ');
        return (
          <div className="space-y-1.5">
            <Label htmlFor={id}>{label}</Label>
            <Input
              id={id}
              name={name}
              autoComplete="off"
              value={field.state.value}
              aria-invalid={error ? true : undefined}
              aria-describedby={describedBy || undefined}
              onBlur={field.handleBlur}
              onChange={event => field.handleChange(event.target.value)}
            />
            {hint ? (
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                {hint}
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Organizer.BankAccounts.AddTitle')}</CardTitle>
        <CardDescription>
          {t('Pages.Organizer.BankAccounts.AddDescription')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          noValidate
          className="space-y-4"
          onSubmit={event => {
            event.preventDefault();
            event.stopPropagation();
            void form.handleSubmit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            {text('label', t('Pages.Organizer.BankAccounts.Label'))}
            {text(
              'account',
              t('Pages.Organizer.BankAccounts.Account'),
              t('Pages.Organizer.BankAccounts.AccountHint')
            )}
            {text('bic', t('Pages.Organizer.BankAccounts.Bic'))}
            {text('accountName', t('Pages.Organizer.BankAccounts.AccountName'))}
            <form.Field name="currency">
              {field => (
                <OrganizationCurrencySelect
                  id="bank-account-currency"
                  label={t('Pages.Organizer.BankAccounts.Currency')}
                  value={field.state.value}
                  error={field.state.meta.errors.filter(Boolean).join(', ')}
                  onValueChange={value => field.handleChange(value)}
                />
              )}
            </form.Field>
            <form.Field name="isDefault">
              {field => (
                <div className="flex items-center gap-2 self-end pb-2">
                  <Checkbox
                    id="bank-account-default"
                    checked={field.state.value}
                    onCheckedChange={checked =>
                      field.handleChange(checked === true)
                    }
                  />
                  <Label htmlFor="bank-account-default" className="font-normal">
                    {t('Pages.Organizer.BankAccounts.MakeDefault')}
                  </Label>
                </div>
              )}
            </form.Field>
          </div>
          {submitError ? <ApiErrorAlert error={submitError} /> : null}
          <form.Subscribe selector={state => state.isSubmitting}>
            {isSubmitting => (
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus aria-hidden className="h-4 w-4" />
                )}
                {t('Pages.Organizer.BankAccounts.Add')}
              </Button>
            )}
          </form.Subscribe>
        </form>
      </CardContent>
    </Card>
  );
}
