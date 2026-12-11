import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';
import { renderWithRouter } from '../../utils/router';

const state = vi.hoisted(() => ({
  mutate: vi.fn(),
  navigate: vi.fn(),
  toast: vi.fn(),
  acceptSignin: vi.fn(),
  logoutSession: vi.fn(),
  bootstrapSession: vi.fn(),
  token: null as string | null,
  params: { token: 'tok' },
}));

vi.mock('@apollo/client/react', () => ({
  useMutation: () => [state.mutate, { loading: false }],
}));
vi.mock('@tanstack/react-router', async importOriginal => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useRouter: () => ({ navigate: state.navigate }),
  useNavigate: () => state.navigate,
  useParams: () => state.params,
}));
vi.mock('@/templates/AuthPageLayout', () => ({
  AuthPageLayout: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));
vi.mock('@/components/organisms/SsoButtons', () => ({
  SsoButtons: ({ mode }: { mode?: string }) => (
    <div data-testid="sso">{mode}</div>
  ),
}));
vi.mock('../../../src/utils', () => ({ toast: state.toast }));
vi.mock('@/utils', () => ({ toast: state.toast }));
vi.mock('@/stores/auth/session-manager', () => ({
  acceptSignin: state.acceptSignin,
  getDeviceMetadata: () => ({ deviceId: 'd', deviceName: 'n' }),
  withSessionLock: (fn: () => unknown) => fn(),
  logoutSession: state.logoutSession,
  bootstrapSession: state.bootstrapSession,
}));
vi.mock('@/stores/auth/auth-store', () => ({
  useAuthStore: { getState: () => ({ token: state.token }) },
}));

const { SignInPage } = await import('@/pages/Auth/SignIn/SignInPage');
const { SignUpPage } = await import('@/pages/Auth/SignUp/SignUpPage');
const { ForgotPasswordPage } =
  await import('@/pages/Auth/ForgotPassword/ForgotPasswordPage');
const { ResetPasswordPage } =
  await import('@/pages/Auth/ResetPassword/ResetPasswordPage');
const { VerifyEmailPage } =
  await import('@/pages/Auth/VerifyEmail/VerifyEmailPage');
const { SsoCallbackPage } =
  await import('@/pages/Auth/SsoCallback/SsoCallbackPage');

const type = (el: HTMLElement, value: string) => {
  fireEvent.change(el, { target: { value } });
  fireEvent.blur(el);
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  state.token = null;
});

describe('SignInPage', () => {
  it('shows eyebrow, title, SSO above the e-mail form and sign-up link', async () => {
    await renderWithRouter(<SignInPage />, { initialPath: '/auth/signin' });
    expect(screen.getByText('Sign in')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Welcome back' })
    ).toBeVisible();
    const sso = screen.getByTestId('sso');
    expect(sso).toHaveTextContent('signin');
    const email = screen.getByPlaceholderText('newman@example.com');
    expect(
      sso.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Sign Up' })).toHaveAttribute(
      'href',
      '/auth/signup'
    );
  });

  it('reveals the password and signs in', async () => {
    const user = {
      id: 1,
      firstname: 'Jan',
      lastname: 'Novák',
      email: 'a@b.cz',
      role: 'USER',
    };
    state.mutate.mockResolvedValue({
      data: { signin: { accessToken: 'tok', expiresIn: 1, user } },
    });
    await renderWithRouter(<SignInPage />, { initialPath: '/auth/signin' });
    type(screen.getByPlaceholderText('newman@example.com'), 'a@b.cz');
    expect(
      await screen.findByRole('link', { name: /Forgotten password/i })
    ).toHaveAttribute('href', '/auth/forgot-password');
    type(screen.getByPlaceholderText(/secret password/i), 'secret');
    const submit = screen.getByRole('button', { name: 'Sign In With Email' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(state.acceptSignin).toHaveBeenCalledWith('tok', user)
    );
    expect(state.navigate).toHaveBeenCalledWith({ to: '/' });
  });

  it('associates the e-mail and password labels with their inputs', async () => {
    await renderWithRouter(<SignInPage />, { initialPath: '/auth/signin' });
    const email = screen.getByLabelText('Email');
    expect(email).toBe(screen.getByPlaceholderText('newman@example.com'));
    type(email, 'a@b.cz');
    expect(await screen.findByLabelText('Password')).toHaveAttribute(
      'type',
      'password'
    );
  });

  it('shows a toast when sign-in fails', async () => {
    state.mutate.mockRejectedValue(new Error('Bad credentials'));
    await renderWithRouter(<SignInPage />, { initialPath: '/auth/signin' });
    type(screen.getByPlaceholderText('newman@example.com'), 'a@b.cz');
    type(await screen.findByPlaceholderText(/secret password/i), 'x');
    const submit = screen.getByRole('button', { name: 'Sign In With Email' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Bad credentials' })
      )
    );
  });
});

describe('SignUpPage', () => {
  const fill = () => {
    type(screen.getByPlaceholderText('John'), 'Jan');
    type(screen.getByPlaceholderText('Newman'), 'Novák');
    type(screen.getByPlaceholderText('newman@example.com'), 'jan@b.cz');
    type(screen.getByPlaceholderText('My Club'), ' SK Brno ');
    type(screen.getByPlaceholderText(/secret password/i), 'Abcdef1!x');
    type(
      screen.getAllByPlaceholderText(/Password confirmation/i)[0]!,
      'Abcdef1!x'
    );
  };

  it('uses "continue with" SSO and keeps all fields', async () => {
    await renderWithRouter(<SignUpPage />, { initialPath: '/auth/signup' });
    expect(screen.getByText('Registration')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: 'Create an account' })
    ).toBeVisible();
    expect(screen.getByTestId('sso')).toHaveTextContent('signup');
    expect(screen.getByRole('link', { name: 'Login' })).toHaveAttribute(
      'href',
      '/auth/signin'
    );
  });

  it('registers and signs the new account in', async () => {
    const user = {
      id: 1,
      firstname: 'Jan',
      lastname: 'Novák',
      email: 'jan@b.cz',
      role: 'USER',
    };
    state.mutate
      .mockResolvedValueOnce({ data: { signup: { success: true } } })
      .mockResolvedValueOnce({
        data: { signin: { accessToken: 'tok', expiresIn: 900, user } },
      });
    await renderWithRouter(<SignUpPage />, { initialPath: '/auth/signup' });
    fill();
    const submit = screen.getByRole('button', { name: 'Create Account' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(state.navigate).toHaveBeenCalledWith({ to: '/' })
    );
    expect(state.mutate.mock.calls[0]![0].variables.input).toMatchObject({
      firstname: 'Jan',
      organisation: 'SK Brno',
    });
    expect(state.mutate.mock.calls[1]![0]).toMatchObject({
      variables: {
        input: {
          deviceId: 'd',
          deviceName: 'n',
          username: 'jan@b.cz',
          password: 'Abcdef1!x',
        },
      },
      context: { headers: { 'X-Ofeed-Session': 'web' } },
    });
    expect(state.acceptSignin).toHaveBeenCalledWith('tok', user);
    expect(state.toast).not.toHaveBeenCalled();
  });

  it('falls back to sign-in when automatic sign-in fails', async () => {
    state.mutate
      .mockResolvedValueOnce({ data: { signup: { success: true } } })
      .mockRejectedValueOnce(new Error('Login failed'));
    await renderWithRouter(<SignUpPage />, { initialPath: '/auth/signup' });
    fill();
    const submit = screen.getByRole('button', { name: 'Create Account' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(state.navigate).toHaveBeenCalledWith({ to: '/auth/signin' })
    );
    expect(state.acceptSignin).not.toHaveBeenCalled();
    expect(state.toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Account created' })
    );
    expect(state.toast).not.toHaveBeenCalledWith(
      expect.objectContaining({ variant: 'error' })
    );
  });

  it('shows a toast when registration fails', async () => {
    state.mutate.mockResolvedValue({ data: { signup: { success: false } } });
    await renderWithRouter(<SignUpPage />, { initialPath: '/auth/signup' });
    fill();
    const submit = screen.getByRole('button', { name: 'Create Account' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ variant: 'error' })
      )
    );
    expect(state.mutate).toHaveBeenCalledTimes(1);
    expect(state.acceptSignin).not.toHaveBeenCalled();
    expect(state.navigate).not.toHaveBeenCalled();
  });
});

describe('ForgotPasswordPage', () => {
  it('sends the reset link and shows the confirmation', async () => {
    state.mutate.mockResolvedValue({ data: {} });
    await renderWithRouter(<ForgotPasswordPage />, {
      initialPath: '/auth/forgot-password',
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Reset password' })
    ).toBeVisible();
    type(screen.getByPlaceholderText('newman@example.com'), 'jan@b.cz');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    expect(
      await screen.findByRole('heading', { name: 'Check your email' })
    ).toBeVisible();
    expect(screen.getByTestId('reset-link-sent')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('jan@b.cz');
    expect(
      screen.getByRole('link', { name: 'Back to sign in' })
    ).toHaveAttribute('href', '/auth/signin');
  });

  it('labels the e-mail input', async () => {
    await renderWithRouter(<ForgotPasswordPage />, {
      initialPath: '/auth/forgot-password',
    });
    expect(screen.getByLabelText('Email')).toBe(
      screen.getByPlaceholderText('newman@example.com')
    );
  });

  it('shows a toast when the request fails', async () => {
    state.mutate.mockRejectedValue(new Error('down'));
    await renderWithRouter(<ForgotPasswordPage />, {
      initialPath: '/auth/forgot-password',
    });
    type(screen.getByPlaceholderText('newman@example.com'), 'jan@b.cz');
    fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
  });
});

describe('ResetPasswordPage', () => {
  const fill = (confirmation = 'Abcdef1!x') => {
    type(screen.getByPlaceholderText(/new secret password/i), 'Abcdef1!x');
    type(screen.getByPlaceholderText(/Password confirmation/i), confirmation);
  };

  it('resets the password, signs out and returns to sign-in', async () => {
    state.mutate.mockResolvedValue({
      data: { resetPassword: { success: true } },
    });
    await renderWithRouter(<ResetPasswordPage />, {
      initialPath: '/auth/signin',
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Reset your password' })
    ).toBeVisible();
    fill();
    const submit = screen.getByRole('button', { name: 'Reset Password' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(state.logoutSession).toHaveBeenCalled());
    expect(state.navigate).toHaveBeenCalledWith({ to: '/auth/signin' });
    expect(state.mutate.mock.calls[0]![0].variables.token).toBe('tok');
  });

  it('reports mismatching passwords and failed resets', async () => {
    state.mutate.mockResolvedValue({ data: { resetPassword: null } });
    await renderWithRouter(<ResetPasswordPage />, {
      initialPath: '/auth/signin',
    });
    fill('different');
    expect(
      await screen.findByText('Passwords do not match')
    ).toBeInTheDocument();
    fill();
    const submit = screen.getByRole('button', { name: 'Reset Password' });
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
    expect(screen.getByRole('link', { name: 'Sign Up' })).toBeVisible();
  });
});

describe('VerifyEmailPage', () => {
  it.each([
    [{ data: { verifyEmail: { success: true } } }, 'Email verified', 'status'],
    [new Error('Token expired'), 'Link expired', 'alert'],
    [new Error('Email already verified'), 'Already verified', 'status'],
    [new Error('nope'), 'Verification failed', 'alert'],
  ])('renders the %s outcome', async (result, title, role) => {
    if (result instanceof Error) state.mutate.mockRejectedValue(result);
    else state.mutate.mockResolvedValue(result);
    await renderWithRouter(<VerifyEmailPage />, {
      initialPath: '/auth/signin',
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: title })
    ).toBeVisible();
    expect(screen.getByRole(role)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Back to sign in' })
    ).toHaveAttribute('href', '/auth/signin');
  });
});

describe('SsoCallbackPage', () => {
  it('shows the translated error with a link back to sign-in', async () => {
    await renderWithRouter(
      <SsoCallbackPage status="error" mode="login" reason="email_in_use" />,
      { initialPath: '/auth/signin' }
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Sign-in failed' })
    ).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(/already exists/);
    expect(
      screen.getByRole('link', { name: 'Back to sign in' })
    ).toHaveAttribute('href', '/auth/signin');
  });

  it('links back to the profile after a failed link', async () => {
    await renderWithRouter(
      <SsoCallbackPage status="error" mode="link" reason="unknown" />,
      { initialPath: '/auth/signin' }
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/not available/);
    expect(
      screen.getByRole('link', { name: 'Back to profile' })
    ).toHaveAttribute('href', '/profile');
  });

  it('completes sign-in and navigates home', async () => {
    state.token = 'tok';
    state.bootstrapSession.mockResolvedValue(undefined);
    await renderWithRouter(<SsoCallbackPage status="ok" mode="login" />, {
      initialPath: '/auth/signin',
    });
    expect(
      screen.getByRole('heading', { level: 1, name: 'Completing sign-in…' })
    ).toBeVisible();
    await waitFor(() =>
      expect(state.navigate).toHaveBeenCalledWith({ to: '/' })
    );
  });

  it('fails when no session was established', async () => {
    state.bootstrapSession.mockResolvedValue(undefined);
    await renderWithRouter(<SsoCallbackPage status="ok" mode="login" />, {
      initialPath: '/auth/signin',
    });
    expect(
      await screen.findByRole('heading', { name: 'Sign-in failed' })
    ).toBeVisible();
  });

  it('confirms a linked account and returns to the profile', async () => {
    await renderWithRouter(<SsoCallbackPage status="ok" mode="link" />, {
      initialPath: '/auth/signin',
    });
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
    expect(state.navigate).toHaveBeenCalled();
  });
});
