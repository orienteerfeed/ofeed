import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { Link, useParams } from '@tanstack/react-router';
import { AlertCircle, CheckCircle2, Loader2, MailCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../components/atoms';
import { AuthPageLayout } from '../../../templates';
import { AuthHeading } from '../AuthHeading';

type VerificationStatus =
  'loading' | 'success' | 'already_verified' | 'expired' | 'error';

type VerifyEmailResponse = {
  verifyEmail: {
    success: boolean;
    message?: string;
  };
};

type VerifyEmailVars = {
  token: string;
};

const VERIFY_EMAIL_MUTATION = gql`
  mutation VerifyEmail($token: String!) {
    verifyEmail(token: $token) {
      success
      message
    }
  }
`;

export const VerifyEmailPage = () => {
  const { t } = useTranslation(['translation', 'common']);
  const { token } = useParams({ from: '/auth/verify-email/$token' });
  const hasVerifiedRef = useRef(false);
  const [status, setStatus] = useState<VerificationStatus>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifyEmailMutation] = useMutation<
    VerifyEmailResponse,
    VerifyEmailVars
  >(VERIFY_EMAIL_MUTATION);

  useEffect(() => {
    if (hasVerifiedRef.current) return;
    hasVerifiedRef.current = true;

    void (async () => {
      try {
        const { data } = await verifyEmailMutation({ variables: { token } });

        const payload = data?.verifyEmail;
        if (!payload?.success) {
          throw new Error('Missing verification payload');
        }

        setStatus('success');
      } catch (error: unknown) {
        const msg =
          error instanceof Error
            ? error.message
            : t('Errors.Generic', 'Something went wrong');
        const lower = msg.toLowerCase();

        if (lower.includes('expired')) {
          setStatus('expired');
        } else if (lower.includes('already verified')) {
          setStatus('already_verified');
        } else {
          setErrorMessage(msg);
          setStatus('error');
        }
      }
    })();
  }, [verifyEmailMutation, t, token]);

  const icon = {
    loading: (
      <Loader2 aria-hidden className="size-10 animate-spin text-ink-muted" />
    ),
    success: <CheckCircle2 aria-hidden className="size-10 text-success" />,
    already_verified: <MailCheck aria-hidden className="size-10 text-info" />,
    expired: <AlertCircle aria-hidden className="size-10 text-warning" />,
    error: <AlertCircle aria-hidden className="size-10 text-error" />,
  }[status];

  const title = {
    loading: t('Pages.Auth.VerifyEmailPage.Verifying'),
    success: t('Pages.Auth.VerifyEmailPage.Verified'),
    already_verified: t('Pages.Auth.VerifyEmailPage.AlreadyVerified'),
    expired: t('Pages.Auth.VerifyEmailPage.TokenExpired'),
    error: t('Pages.Auth.VerifyEmailPage.Failed'),
  }[status];

  const description = {
    loading: t('Pages.Auth.VerifyEmailPage.VerifyingDescription'),
    success: t('Pages.Auth.VerifyEmailPage.VerifiedDescription'),
    already_verified: t(
      'Pages.Auth.VerifyEmailPage.AlreadyVerifiedDescription'
    ),
    expired: t('Pages.Auth.VerifyEmailPage.TokenExpiredDescription'),
    error: errorMessage ?? t('Pages.Auth.VerifyEmailPage.FailedDescription'),
  }[status];

  return (
    <AuthPageLayout t={t}>
      <AuthHeading
        eyebrow={t('Pages.Auth.Eyebrow.VerifyEmail')}
        title={title}
        icon={icon}
        description={description}
        descriptionRole={
          status === 'error' || status === 'expired' ? 'alert' : 'status'
        }
      />

      {status === 'success' && (
        <p className="mb-5 text-sm text-ink-muted">
          {t('Pages.Auth.VerifyEmailPage.ContinueDescription')}
        </p>
      )}

      {status !== 'loading' && (
        <Button
          asChild
          size="lg"
          variant={
            status === 'success' || status === 'already_verified'
              ? 'default'
              : 'outline'
          }
          className="w-full"
        >
          <Link to="/auth/signin">
            {t('Pages.Auth.VerifyEmailPage.BackToSignIn')}
          </Link>
        </Button>
      )}
    </AuthPageLayout>
  );
};
