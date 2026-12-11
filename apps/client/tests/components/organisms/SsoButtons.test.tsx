import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import googleLogo from '@/assets/icons/google-sign-in.png';
import orisLogo from '@/assets/icons/oris_icon.svg';
import orisLogoNegative from '@/assets/icons/oris_icon_negative.svg';

const state = vi.hoisted(() => ({
  get: vi.fn(),
  startSso: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({ get: state.get }),
}));
vi.mock('@/lib/auth/sso', () => ({
  SSO_PROVIDER_LABELS: { oris: 'ORIS', google: 'Google' },
  startSso: state.startSso,
}));
vi.mock('@/utils', () => ({ toast: state.toast }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options: Record<string, unknown> = {}) => {
      const dictionary: Record<string, string> = {
        'Sso.SignInWith': 'Sign in with {{provider}}',
        'Sso.ContinueWith': 'Continue with {{provider}}',
        'Sso.OrWithEmail': 'or with e-mail',
        'Sso.StartFailed': 'Could not start sign-in',
      };
      let text = dictionary[key] ?? key;
      for (const [name, value] of Object.entries(options))
        text = text.replaceAll(`{{${name}}}`, String(value));
      return text;
    },
  }),
}));

import { SsoButtons } from '@/components/organisms/SsoButtons';

function renderButtons(mode?: 'signin' | 'signup') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SsoButtons {...(mode ? { mode } : {})} />
    </QueryClientProvider>
  );
}

describe('SsoButtons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.startSso.mockResolvedValue(undefined);
  });

  it('renders nothing when the server enables no provider', async () => {
    state.get.mockResolvedValue({ data: { providers: [] } });
    const { container } = renderButtons();
    await vi.waitFor(() => expect(state.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('renders one button per provider and the e-mail divider', async () => {
    state.get.mockResolvedValue({ data: { providers: ['google', 'oris'] } });
    renderButtons();
    expect(await screen.findAllByRole('button')).toHaveLength(2);
    expect(screen.getByRole('separator')).toHaveTextContent('or with e-mail');
  });

  it('labels sign-in buttons with the provider and its logo', async () => {
    state.get.mockResolvedValue({ data: { providers: ['oris', 'google'] } });
    renderButtons('signin');
    const google = await screen.findByRole('button', {
      name: 'Sign in with Google',
    });
    expect(google.querySelector('img')).toHaveAttribute('src', googleLogo);
    const oris = screen.getByRole('button', { name: /Sign in with ORIS/ });
    const logos = oris.querySelectorAll('img');
    expect(logos[0]).toHaveAttribute('src', orisLogo);
    expect(logos[1]).toHaveAttribute('src', orisLogoNegative);
  });

  it('uses "Continue with" on registration', async () => {
    state.get.mockResolvedValue({ data: { providers: ['google', 'oris'] } });
    renderButtons('signup');
    expect(
      await screen.findByRole('button', { name: 'Continue with Google' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Continue with ORIS/ })
    ).toBeInTheDocument();
  });

  it('falls back to the raw provider id for unknown providers', async () => {
    state.get.mockResolvedValue({ data: { providers: ['keycloak'] } });
    renderButtons();
    expect(
      await screen.findByRole('button', { name: 'Sign in with keycloak' })
    ).toBeInTheDocument();
  });

  it('starts SSO and disables the buttons while redirecting', async () => {
    state.get.mockResolvedValue({ data: { providers: ['google', 'oris'] } });
    renderButtons();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Sign in with Google' })
    );
    expect(state.startSso).toHaveBeenCalledWith('google', 'login');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /Sign in with ORIS/ })
      ).toBeDisabled()
    );
  });

  it('shows a toast and re-enables the buttons when SSO fails', async () => {
    state.get.mockResolvedValue({ data: { providers: ['google'] } });
    state.startSso.mockRejectedValue(new Error('boom'));
    renderButtons();
    const button = await screen.findByRole('button', {
      name: 'Sign in with Google',
    });
    fireEvent.click(button);
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Could not start sign-in',
          description: 'boom',
        })
      )
    );
    expect(button).toBeEnabled();
  });

  it('uses a generic description for non-Error failures', async () => {
    state.get.mockResolvedValue({ data: { providers: ['google'] } });
    state.startSso.mockRejectedValue('nope');
    renderButtons();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Sign in with Google' })
    );
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'Errors.Generic' })
      )
    );
  });
});
