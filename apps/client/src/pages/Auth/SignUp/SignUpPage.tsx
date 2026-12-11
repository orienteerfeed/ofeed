import { Label } from '@/components/ui/label';
import {
  acceptSignin,
  getDeviceMetadata,
  withSessionLock,
} from '@/stores/auth/session-manager';
import PATHNAMES from '@/lib/paths/pathnames';
import { gql } from '@apollo/client';
import { useMutation } from '@apollo/client/react';
import { useForm } from '@tanstack/react-form';
import { Link, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  ButtonWithSpinner,
  PasswordStrengthIndicator,
} from '../../../components/molecules';
import { Field } from '../../../components/organisms';
import { SsoButtons } from '../../../components/organisms/SsoButtons';
import { AuthPageLayout } from '../../../templates';
import { AuthHeading } from '../AuthHeading';
import { toast } from '../../../utils';
import {
  SIGNIN_MUTATION,
  WEB_SESSION_CONTEXT,
  type SignInResponse,
  type SignInVars,
} from '../signin-mutation';

interface SignUpFormValues {
  firstName: string;
  lastName: string;
  email: string;
  club: string;
  password: string;
  confirmPassword: string;
}

const SIGNUP_MUTATION = gql`
  mutation Signup($input: UserInput!) {
    signup(input: $input) {
      success
      message
    }
  }
`;

type SignUpResponse = {
  signup: {
    success: boolean;
    message?: string;
  };
};
type SignUpVars = {
  input: {
    firstname: string;
    lastname: string;
    email: string;
    password: string;
    organisation?: string | null;
  };
};

export const SignUpPage = () => {
  const { t } = useTranslation(['translation', 'common']);
  const router = useRouter();

  const [doSignup, { loading: isLoadingMutation }] = useMutation<
    SignUpResponse,
    SignUpVars
  >(SIGNUP_MUTATION);
  const [doSignin, { loading: isSigningIn }] = useMutation<
    SignInResponse,
    SignInVars
  >(SIGNIN_MUTATION);
  const isSubmitting = isLoadingMutation || isSigningIn;

  /**
   * Signs the new account in with the credentials just registered, using the
   * regular browser sign-in (device session + HttpOnly refresh cookie). The
   * signup mutation itself never issues tokens (ADR 0006).
   */
  const signInAfterSignup = async (
    email: string,
    password: string
  ): Promise<boolean> => {
    try {
      const { data } = await withSessionLock(() =>
        doSignin({
          variables: {
            input: { ...getDeviceMetadata(), username: email, password },
          },
          context: WEB_SESSION_CONTEXT,
        })
      );
      const payload = data?.signin;
      if (!payload?.accessToken || !payload.user) {
        throw new Error('Missing signin payload');
      }
      acceptSignin(payload.accessToken, payload.user);
      return true;
    } catch (error: unknown) {
      // The account exists; fall back to the manual sign-in page.
      console.error('Automatic sign-in after registration failed:', error);
      return false;
    }
  };

  // Validation functions
  const validateFirstName = (value: string): string | undefined => {
    if (!value) {
      return t('validation.firstNameRequired', 'First name is required');
    }
    if (value.length < 2) {
      return t(
        'validation.firstNameMinLength',
        'First name must be at least 2 characters'
      );
    }
    return undefined;
  };

  const validateLastName = (value: string): string | undefined => {
    if (!value) {
      return t('validation.lastNameRequired', 'Last name is required');
    }
    if (value.length < 2) {
      return t(
        'validation.lastNameMinLength',
        'Last name must be at least 2 characters'
      );
    }
    return undefined;
  };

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
    if (value.length < 8) {
      return t(
        'validation.passwordMinLength',
        'Password must be at least 8 characters'
      );
    }
    return undefined;
  };

  const validateConfirmPassword = (value: string): string | undefined => {
    const password = form.getFieldValue('password');
    if (!value) {
      return t(
        'validation.confirmPasswordRequired',
        'Please confirm your password'
      );
    }
    if (value !== password) {
      return t('validation.passwordsDoNotMatch', 'Passwords do not match');
    }
    return undefined;
  };

  const form = useForm({
    defaultValues: {
      firstName: '',
      lastName: '',
      email: '',
      club: '',
      password: '',
      confirmPassword: '',
    },
    validators: {
      onChange: ({ value }) => {
        const errors: Partial<Record<keyof SignUpFormValues, string>> = {};

        // Basic validations
        const firstNameError = validateFirstName(value.firstName);
        if (firstNameError) errors.firstName = firstNameError;

        const lastNameError = validateLastName(value.lastName);
        if (lastNameError) errors.lastName = lastNameError;

        const emailError = validateEmail(value.email);
        if (emailError) errors.email = emailError;

        // Password validations
        if (value.password) {
          const passwordError = validatePassword(value.password);
          if (passwordError) errors.password = passwordError;
        }

        // Confirm password validation (only if password is filled)
        if (value.password && value.confirmPassword) {
          const confirmPasswordError = validateConfirmPassword(
            value.confirmPassword
          );
          if (confirmPasswordError)
            errors.confirmPassword = confirmPasswordError;
        }

        return Object.keys(errors).length > 0 ? errors : undefined;
      },
    },
    onSubmit: async ({ value }) => {
      try {
        const { data } = await doSignup({
          variables: {
            input: {
              firstname: value.firstName,
              lastname: value.lastName,
              email: value.email,
              password: value.password,
              organisation: value.club.trim() ? value.club.trim() : null,
            },
          },
          context: {
            headers: {
              'x-orienteerfeed-app-activate-user-url':
                window.location.origin + PATHNAMES.getVerifyEmail().to,
            },
          },
        });

        const payload = data?.signup;
        if (!payload?.success) {
          throw new Error('Missing signup payload');
        }

        if (await signInAfterSignup(value.email, value.password)) {
          router.navigate({ to: '/' });
          return;
        }

        toast({
          title: t('Pages.Auth.SignUpPage.AccountCreated', 'Account created'),
          description: t(
            'Pages.Auth.SignUpPage.SignInToContinue',
            'Sign in to continue.'
          ),
        });
        router.navigate({ to: '/auth/signin' });
      } catch (error: unknown) {
        console.error('Registration error:', error);
        toast({
          title: t('Errors.SignUpFailedTitle', 'Sign-up failed'),
          description:
            error instanceof Error
              ? error.message
              : t('Errors.Generic', 'Something went wrong'),
          variant: 'error',
        });
      }
    },
  });

  return (
    <AuthPageLayout t={t}>
      <AuthHeading
        eyebrow={t('Pages.Auth.Eyebrow.SignUp')}
        title={t('Pages.Auth.SignInUpPage.CreateAnAccount')}
        description={t('Pages.Auth.SignInUpPage.EnterYourInformation')}
      />

      <div className="mb-5">
        <SsoButtons mode="signup" />
      </div>

      <form
        onSubmit={e => {
          e.preventDefault();
          e.stopPropagation();
          form.handleSubmit();
        }}
      >
        <div className="space-y-4">
          {/* Name fields */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="firstName" className="text-sm font-semibold">
                {t('Pages.Auth.User.Firstname')}
              </Label>
              <Field
                form={form}
                name="firstName"
                id="firstName"
                type="text"
                placeholder={t('Pages.Auth.User.Placeholder.Firstname')}
                autoComplete="given-name"
                disabled={isLoadingMutation}
                validate={validateFirstName}
                className="h-11 w-full"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lastName" className="text-sm font-semibold">
                {t('Pages.Auth.User.Lastname')}
              </Label>
              <Field
                form={form}
                name="lastName"
                id="lastName"
                type="text"
                placeholder={t('Pages.Auth.User.Placeholder.Lastname')}
                autoComplete="family-name"
                disabled={isLoadingMutation}
                validate={validateLastName}
                className="h-11 w-full"
              />
            </div>
          </div>

          {/* Email field */}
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

          {/* Club field */}
          <div className="space-y-2">
            <Label htmlFor="club" className="text-sm font-semibold">
              {t('Pages.Auth.User.Club')}
            </Label>
            <Field
              form={form}
              name="club"
              id="club"
              type="text"
              placeholder={t('Pages.Auth.User.Placeholder.Club')}
              autoComplete="organization"
              disabled={isLoadingMutation}
              className="h-11 w-full"
            />
          </div>

          <div className="space-y-4 animate-in fade-in-50 duration-300">
            <div className="space-y-2">
              <form.Field name="password">
                {field => (
                  <>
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
                      autoComplete="new-password"
                      disabled={isLoadingMutation}
                      validate={validatePassword}
                      className="h-11 w-full"
                    />
                    {field.state.value && (
                      <PasswordStrengthIndicator password={field.state.value} />
                    )}
                  </>
                )}
              </form.Field>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="confirmPassword"
                className="text-sm font-semibold"
              >
                {t('Pages.Auth.User.Placeholder.PasswordConfirmation')}
              </Label>
              <Field
                form={form}
                name="confirmPassword"
                id="confirmPassword"
                type="password"
                placeholder={t(
                  'Pages.Auth.User.Placeholder.PasswordConfirmation'
                )}
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="new-password"
                disabled={isLoadingMutation}
                validate={validateConfirmPassword}
                className="h-11 w-full"
              />
            </div>
          </div>
        </div>

        <div className="mt-5 flex flex-col space-y-4">
          <ButtonWithSpinner
            type="submit"
            className="w-full"
            disabled={!form.state.canSubmit || isSubmitting}
            isSubmitting={isSubmitting}
            size="lg"
          >
            {isSubmitting
              ? t('Pages.Auth.SignUpPage.CreatingAccount')
              : t('Pages.Auth.SignUpPage.CreateAccount')}
          </ButtonWithSpinner>

          <p className="text-center text-xs leading-relaxed text-ink-muted">
            {t('Pages.Auth.SignInUpPage.ClickConsent')}{' '}
            {t('Pages.Auth.SignInUpPage.TermsOfService')}{' '}
            {t('And', { ns: 'common' })}{' '}
            {t('Pages.Auth.SignInUpPage.PrivacyPolicy')}.
          </p>

          <p className="border-t border-line pt-5 text-center text-sm text-ink-muted">
            {t('Pages.Auth.SignUpPage.AlreadyHaveAnAccount')}{' '}
            <Link
              to="/auth/signin"
              className="rounded-sm font-semibold text-ink hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t('Pages.Auth.SignInUpPage.Login')}
            </Link>
          </p>
        </div>
      </form>
    </AuthPageLayout>
  );
};
