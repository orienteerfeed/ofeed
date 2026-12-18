import PATHNAMES from '@/lib/paths/pathnames';
import { useAuthStore } from '@/stores/auth/auth-store';
import { bootstrapSession } from '@/stores/auth/session-manager';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthPageLayout } from '../../../templates';
import { AuthHeading } from '../AuthHeading';
import { AlertCircle, Loader2 } from 'lucide-react';
import { toast } from '../../../utils';

export const SSO_ERROR_CODES = [
  'invalid_state',
  'provider_unavailable',
  'email_in_use',
  'email_required',
  'identity_taken',
  'account_inactive',
] as const;

interface SsoCallbackPageProps {
  status: 'ok' | 'error';
  mode: 'login' | 'link';
  reason?: string | undefined;
}

export const SsoCallbackPage = ({
  status,
  mode,
  reason,
}: SsoCallbackPageProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(status === 'error');

  useEffect(() => {
    if (status !== 'ok') return;
    if (mode === 'link') {
      toast({ title: t('Sso.LinkedTitle') });
      void navigate(PATHNAMES.profile());
      return;
    }
    // The session manager adopts the refresh cookie the API set during the redirect.
    bootstrapSession()
      .then(() => {
        if (!useAuthStore.getState().token) throw new Error('No session');
        return navigate({ to: '/' });
      })
      .catch(() => setFailed(true));
  }, [status, mode, navigate, t]);

  const errorKey = SSO_ERROR_CODES.find(code => code === reason);
  const backLink = mode === 'link' ? PATHNAMES.profile() : PATHNAMES.signIn();

  return (
    <AuthPageLayout t={t}>
      <AuthHeading
        eyebrow={t('Pages.Auth.Eyebrow.Sso')}
        title={failed ? t('Sso.FailedTitle') : t('Sso.Completing')}
        icon={
          failed ? (
            <AlertCircle aria-hidden className="size-10 text-error" />
          ) : (
            <Loader2
              aria-hidden
              className="size-10 animate-spin text-ink-muted"
            />
          )
        }
        description={
          failed
            ? t(`Sso.Errors.${errorKey ?? 'provider_unavailable'}`)
            : undefined
        }
        descriptionRole={failed ? 'alert' : undefined}
      />
      {failed && (
        <p className="border-t border-line pt-5 text-sm">
          <Link
            {...backLink}
            className="rounded-sm font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {mode === 'link' ? t('Sso.BackToProfile') : t('Sso.BackToSignIn')}
          </Link>
        </p>
      )}
    </AuthPageLayout>
  );
};
