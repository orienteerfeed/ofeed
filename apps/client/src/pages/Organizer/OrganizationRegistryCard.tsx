import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDateTime } from '@/lib/date';
import { toast } from '@/utils/toast';
import { useLazyQuery, useMutation } from '@apollo/client/react';
import { BadgeCheck, Loader2, Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CONFIRM_ORGANIZER_REGISTRY,
  VERIFY_ORGANIZER_CLUB,
  ORGANIZER_REGISTRY_PREVIEW,
  type BusinessRegistryRecord,
  type ConfirmOrganizerRegistryData,
  type OrganizerOrganization,
  type OrganizerRegistryPreviewData,
} from './organizer.gql';
import { ApiErrorAlert } from './OrganizerParts';
import { VerifiedClubBadge } from './VerifiedClubBadge';

const COMPANY_ID_PATTERN = /^\d{8}$/;

export interface OrganizationRegistryCardProps {
  organization: OrganizerOrganization;
  canUpdate: boolean;
}

/**
 * ARES lookup by IČO: the preview stores nothing; only the explicit
 * confirmation makes the server re-fetch and save the registry data.
 */
export function OrganizationRegistryCard({
  organization,
  canUpdate,
}: OrganizationRegistryCardProps) {
  const { t } = useTranslation();
  const [companyId, setCompanyId] = useState(organization.companyId ?? '');
  const [inputError, setInputError] = useState<string | null>(null);
  const [preview, setPreview] = useState<BusinessRegistryRecord | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [lookupError, setLookupError] = useState<unknown>(null);
  const [confirmError, setConfirmError] = useState<unknown>(null);

  const [lookup, { loading: looking }] =
    useLazyQuery<OrganizerRegistryPreviewData>(ORGANIZER_REGISTRY_PREVIEW, {
      fetchPolicy: 'network-only',
    });
  const [confirm, { loading: confirming }] =
    useMutation<ConfirmOrganizerRegistryData>(CONFIRM_ORGANIZER_REGISTRY);

  const [clubError, setClubError] = useState<unknown>(null);
  const [verifyClub, { loading: verifying }] = useMutation(
    VERIFY_ORGANIZER_CLUB
  );

  const runVerifyClub = async () => {
    setClubError(null);
    try {
      await verifyClub({ variables: { organizationId: organization.id } });
    } catch (error: unknown) {
      setClubError(error);
    }
  };

  const runLookup = async () => {
    const trimmed = companyId.trim();
    setPreview(null);
    setNotFound(false);
    setLookupError(null);
    setConfirmError(null);
    if (!COMPANY_ID_PATTERN.test(trimmed)) {
      setInputError(t('Pages.Organizer.Registry.InvalidCompanyId'));
      return;
    }
    setInputError(null);
    try {
      const result = await lookup({
        variables: { organizationId: organization.id, companyId: trimmed },
      });
      const record = result.data?.organizerRegistryPreview ?? null;
      setPreview(record);
      setNotFound(record === null);
    } catch (error: unknown) {
      setLookupError(error);
    }
  };

  const runConfirm = async () => {
    if (!preview) return;
    setConfirmError(null);
    try {
      await confirm({
        variables: {
          organizationId: organization.id,
          companyId: preview.companyId,
        },
      });
      setPreview(null);
      toast({
        title: t('Pages.Organizer.Registry.Confirmed'),
        variant: 'success',
      });
    } catch (error: unknown) {
      setConfirmError(error);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Pages.Organizer.Registry.Title')}</CardTitle>
        <CardDescription>
          {t('Pages.Organizer.Registry.Description')}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex items-start gap-2 text-sm">
          {organization.registryVerifiedAt ? (
            <>
              <BadgeCheck
                aria-hidden
                className="mt-0.5 h-4 w-4 shrink-0 text-success"
              />
              {t('Pages.Organizer.Registry.VerifiedAt', {
                source: organization.registrySource ?? 'ARES',
                date: formatDateTime(organization.registryVerifiedAt),
              })}
            </>
          ) : (
            t('Pages.Organizer.Registry.NotVerified')
          )}
        </p>

        {organization.clubVerifiedAt ? (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <VerifiedClubBadge />
            {t('Pages.Organizer.Club.VerifiedClub', {
              abbr: organization.clubAbbr,
            })}
          </p>
        ) : canUpdate && organization.kind === 'ORIENTEERING_CLUB' ? (
          <div className="space-y-2">
            <Button
              type="button"
              variant="outline"
              disabled={verifying}
              onClick={() => void runVerifyClub()}
            >
              {verifying ? (
                <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
              ) : null}
              {t('Pages.Organizer.Club.Verify')}
            </Button>
            <p className="text-xs text-ink-muted">
              {t('Pages.Organizer.Club.VerifyHint')}
            </p>
            {clubError ? <ApiErrorAlert error={clubError} /> : null}
          </div>
        ) : null}

        {canUpdate ? (
          <form
            noValidate
            className="space-y-2"
            onSubmit={event => {
              event.preventDefault();
              void runLookup();
            }}
          >
            <Label htmlFor="registry-company-id">
              {t('Pages.Organizer.Registry.CompanyId')}
            </Label>
            <div className="flex gap-2">
              <Input
                id="registry-company-id"
                inputMode="numeric"
                value={companyId}
                aria-invalid={inputError ? true : undefined}
                aria-describedby={
                  inputError ? 'registry-company-id-error' : undefined
                }
                onChange={event => setCompanyId(event.target.value)}
              />
              <Button type="submit" variant="outline" disabled={looking}>
                {looking ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : (
                  <Search aria-hidden className="h-4 w-4" />
                )}
                {t('Pages.Organizer.Registry.Lookup')}
              </Button>
            </div>
            {inputError ? (
              <p
                id="registry-company-id-error"
                className="text-sm text-destructive"
              >
                {inputError}
              </p>
            ) : null}
          </form>
        ) : null}

        {lookupError ? <ApiErrorAlert error={lookupError} /> : null}
        {notFound ? (
          <p role="status" className="text-sm text-ink-muted">
            {t('Pages.Organizer.Registry.NotFound')}
          </p>
        ) : null}

        {preview ? (
          <section
            aria-label={t('Pages.Organizer.Registry.PreviewTitle')}
            className="space-y-3 rounded-md border border-line p-3"
          >
            <h3 className="text-sm font-semibold">
              {t('Pages.Organizer.Registry.PreviewTitle')}
            </h3>
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
              <dt className="text-ink-muted">
                {t('Pages.Organizer.Form.LegalName')}
              </dt>
              <dd>{preview.name}</dd>
              <dt className="text-ink-muted">
                {t('Pages.Organizer.Form.CompanyId')}
              </dt>
              <dd>{preview.companyId}</dd>
              <dt className="text-ink-muted">
                {t('Pages.Organizer.Form.TaxId')}
              </dt>
              <dd>{preview.vatId ?? '—'}</dd>
              <dt className="text-ink-muted">
                {t('Pages.Organizer.Registry.Address')}
              </dt>
              <dd>
                {[preview.street, `${preview.postalCode} ${preview.city}`]
                  .filter(Boolean)
                  .join(', ')}
              </dd>
            </dl>
            <p className="text-xs text-ink-muted">
              {t('Pages.Organizer.Registry.ConfirmHint')}
            </p>
            {confirmError ? <ApiErrorAlert error={confirmError} /> : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => void runConfirm()}
                disabled={confirming}
              >
                {confirming ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : null}
                {t('Pages.Organizer.Registry.Confirm')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPreview(null)}
              >
                {t('Pages.Organizer.Common.Cancel')}
              </Button>
            </div>
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
