import {
  acceptSignin,
  getDeviceMetadata,
  withSessionLock,
} from '@/stores/auth/session-manager';
import { Label } from '@/components/ui/label';
import { useForm, useStore } from '@tanstack/react-form';
import { Link, useRouter } from '@tanstack/react-router';

import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { useTranslation } from 'react-i18next';
import { ButtonWithSpinner } from '../../../components/molecules';
import { Field } from '../../../components/organisms';
import { SsoButtons } from '../../../components/organisms/SsoButtons';
import { AuthPageLayout } from '../../../templates';
import { AuthHeading } from '../AuthHeading';
import { toast } from '../../../utils';

interface LoginFormValues {
  email: string;
  password: string;
}

type SignInResponse = {
  signin: {
    accessToken: string;
    expiresIn: number;
    user: {
      id: number;
      firstname: string;
      lastname: string;
      email: string;
      role: 'USER' | 'ADMIN';
      organisation?: string | null;
      emergencyContact?: string | null;
    };
  };
};
type SignInVars = {
  input: {
    username: string;
    password: string;
    deviceId: string;
    deviceName: string;
  };
};

const SIGNIN_MUTATION = gql`
  mutation SignIn($input: LoginInput) {
    signin(input: $input) {
      accessToken
      expiresIn
      user {
        id
        firstname
        lastname
        email
        role
        organisation
        emergencyContact
      }
    }
  }
`;

export const SignInPage = () => {
  const { t } = useTranslation(['translation', 'common']);
  const router = useRouter();
  const [doSignin, { loading: isLoadingMutation }] = useMutation<
    SignInResponse,
    SignInVars
  >(SIGNIN_MUTATION);

  // Validation functions
  const validateEmail = (value: string): string | undefined => {
    if (!value) {
      return t('validation.emailRequired', 'Email is required');
    }
    if (!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(value)) {
      return t('validation.emailInvalid', 'Invalid email address');
    }
    return undefined;
  };

  const validatePassword = (value: string): string | undefined => {
    if (!value) {
      return t('validation.passwordRequired', 'Password is required');
    }
    return undefined;
  };

  const form = useForm({
    defaultValues: {
      email: '',
      password: '',
    },
    validators: {
      onChange: ({ value }) => {
        const errors: Partial<Record<keyof LoginFormValues, string>> = {};

        // Email validation
        const emailError = validateEmail(value.email);
        if (emailError) errors.email = emailError;

        // Password validation (only if email is present)
        if (value.email && value.password) {
          const passwordError = validatePassword(value.password);
          if (passwordError) errors.password = passwordError;
        }

        return Object.keys(errors).length > 0 ? errors : undefined;
      },
    },
    onSubmit: async ({ value }) => {
      try {
        const { data } = await withSessionLock(() =>
          doSignin({
            variables: {
              input: {
                ...getDeviceMetadata(),
                username: value.email,
                password: value.password,
              },
            },
            context: {
              headers: { 'X-Ofeed-Session': 'web' },
            },
          })
        );

        const payload = data?.signin;
        if (!payload?.accessToken || !payload?.user) {
          throw new Error('Missing signin payload');
        }

        // Save the token and user to the auth store
        acceptSignin(payload.accessToken, payload.user);

        // Redirect po úspěšném přihlášení
        router.navigate({ to: '/' });
      } catch (error: unknown) {
        console.error('Login error:', error);
        toast({
          title: t('Errors.SignInFailedTitle', 'Sign-in failed'),
          description:
            error instanceof Error
              ? error.message
              : t('Errors.Generic', 'Something went wrong'),
          variant: 'error',
        });
      }
    },
  });

  // Get email value from form state
  const emailValue = useStore(
    form.store,
    (state: { values: LoginFormValues }) => state.values.email
  );
  const passwordValue = useStore(
    form.store,
    (state: { values: LoginFormValues }) => state.values.password
  );
  const canSubmit = useStore(
    form.store,
    (state: { canSubmit: boolean }) => state.canSubmit
  );
  const showPasswordField = emailValue && emailValue.length > 0;
  const isSubmitDisabled =
    !canSubmit || !emailValue || !passwordValue || isLoadingMutation;

  return (
    <AuthPageLayout t={t}>
      <AuthHeading
        eyebrow={t('Pages.Auth.Eyebrow.SignIn')}
        title={t('Pages.Auth.SignInUpPage.WelcomeBack')}
        description={t('Pages.Auth.SignInUpPage.EnterYourEmailToSignIn')}
      />

      <div className="mb-5">
        <SsoButtons mode="signin" />
      </div>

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

        {/* Password field - only shown when email is filled */}
        {showPasswordField && (
          <div className="space-y-2 animate-in fade-in-50 duration-300">
            <Label htmlFor="password" className="text-sm font-semibold">
              {t('Pages.Auth.User.Password')}
            </Label>
            <Field
              form={form}
              name="password"
              id="password"
              type="password"
              placeholder={t('Pages.Auth.User.Placeholder.Password')}
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="current-password"
              disabled={isLoadingMutation}
              validate={validatePassword}
              className="h-11 w-full"
            />
            <div className="flex justify-end">
              <Link
                to="/auth/forgot-password"
                className="rounded-sm text-sm font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('Pages.Auth.RequestPasswordResetPage.ForgottenPassword')}
              </Link>
            </div>
          </div>
        )}

        <ButtonWithSpinner
          type="submit"
          className="w-full"
          disabled={isSubmitDisabled}
          isSubmitting={isLoadingMutation}
          size="lg"
        >
          {t('Pages.Auth.SignInUpPage.SignInWithEmail')}
        </ButtonWithSpinner>
      </form>

      <p className="mt-5 border-t border-line pt-5 text-center text-sm text-ink-muted">
        {t('Pages.Auth.SignInUpPage.DontHaveAnAccount')}{' '}
        <Link
          to="/auth/signup"
          className="rounded-sm font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('Pages.Auth.SignInUpPage.SignUp')}
        </Link>
      </p>
    </AuthPageLayout>
  );
};
