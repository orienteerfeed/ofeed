import { Label } from '@/components/ui/label';
import PATHNAMES from '@/lib/paths/pathnames';
import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { useForm } from '@tanstack/react-form';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../components/atoms';
import { ButtonWithSpinner } from '../../../components/molecules';
import { Field } from '../../../components/organisms';
import { AuthPageLayout } from '../../../templates';
import { AuthHeading } from '../AuthHeading';
import { toast } from '../../../utils';

const REQUEST_PASSWORD_RESET_MUTATION = gql`
  mutation RequestPasswordReset($email: String!) {
    requestPasswordReset(email: $email) {
      message
    }
  }
`;

export const ForgotPasswordPage = () => {
  const { t } = useTranslation(['translation', 'common']);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [requestPasswordReset, { loading: isLoadingMutation }] = useMutation(
    REQUEST_PASSWORD_RESET_MUTATION
  );

  // Validation function
  const validateEmail = (value: string): string | undefined => {
    if (!value) {
      return t('validation.emailRequired', 'Email is required');
    }
    if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value)) {
      return t('validation.emailInvalid', 'Invalid email address');
    }
    return undefined;
  };

  const form = useForm({
    defaultValues: {
      email: '',
    },
    onSubmit: async ({ value }: { value: { email: string } }) => {
      try {
        await requestPasswordReset({
          variables: {
            email: value.email,
          },
          context: {
            headers: {
              'x-ofeed-app-reset-password-url':
                window.location.origin + PATHNAMES.getResetPassword().to,
            },
          },
        });

        // Show success state
        setIsSubmitted(true);
      } catch (error: unknown) {
        console.error('Password reset error:', error);
        toast({
          title: t(
            'Errors.ForgotPasswordFailedTitle',
            'Forgot password failed'
          ),
          description:
            error instanceof Error
              ? error.message
              : t('Errors.Generic', 'Something went wrong'),
          variant: 'error',
        });
      }
    },
  });

  if (isSubmitted) {
    return (
      <AuthPageLayout t={t}>
        <AuthHeading
          eyebrow={t('Pages.Auth.Eyebrow.PasswordReset')}
          title={t('Pages.Auth.RequestPasswordResetPage.CheckYourEmail')}
          icon={
            <CheckCircle2
              data-testid="reset-link-sent"
              aria-hidden
              className="size-10 text-success"
            />
          }
          description={
            <>
              {t('Pages.Auth.RequestPasswordResetPage.PasswordResetLinkSent')}{' '}
              <strong className="font-semibold text-ink">
                {form.getFieldValue('email')}
              </strong>
            </>
          }
          descriptionRole="status"
        />
        <Button asChild variant="outline" size="lg" className="w-full">
          <Link to="/auth/signin">
            <ArrowLeft aria-hidden />
            {t('Pages.Auth.RequestPasswordResetPage.BackToSignIn')}
          </Link>
        </Button>
      </AuthPageLayout>
    );
  }

  return (
    <AuthPageLayout t={t}>
      <AuthHeading
        eyebrow={t('Pages.Auth.Eyebrow.PasswordReset')}
        title={t('Pages.Auth.RequestPasswordResetPage.ResetPassword')}
        description={t('Pages.Auth.RequestPasswordResetPage.EnterYourEmail')}
      />

      <form
        className="space-y-4"
        onSubmit={e => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
      >
        <div className="space-y-2">
          <Label htmlFor="email" className="text-sm font-semibold">
            {t('Pages.Auth.User.Email')}
          </Label>
          <Field
            form={form}
            name="email"
            id="email"
            type="email"
            placeholder={t('Pages.Auth.User.Placeholder.Email')}
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect="off"
            disabled={isLoadingMutation}
            validate={validateEmail}
            className="h-11 w-full"
          />
        </div>

        <ButtonWithSpinner
          type="submit"
          className="w-full"
          disabled={!form.state.canSubmit || isLoadingMutation}
          isSubmitting={isLoadingMutation}
          size="lg"
        >
          {isLoadingMutation
            ? t('Pages.Auth.RequestPasswordResetPage.Sending')
            : t('Pages.Auth.RequestPasswordResetPage.ResetPassword')}
        </ButtonWithSpinner>
      </form>

      <p className="mt-5 border-t border-line pt-5 text-center text-sm">
        <Link
          to="/auth/signin"
          className="rounded-sm font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('Pages.Auth.RequestPasswordResetPage.BackToSignIn')}
        </Link>
      </p>
    </AuthPageLayout>
  );
};
