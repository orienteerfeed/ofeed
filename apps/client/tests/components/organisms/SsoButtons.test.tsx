import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import googleLogo from '@/assets/icons/google-sign-in.png';
import orisLogo from '@/assets/icons/oris_icon.svg';

const apiGetMock = vi.fn();

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({ get: apiGetMock }),
}));

import { SsoButtons } from '@/components/organisms/SsoButtons';

function renderButtons(showProviderLogos = false) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SsoButtons showProviderLogos={showProviderLogos} />
    </QueryClientProvider>
  );
}

describe('SsoButtons', () => {
  beforeEach(() => apiGetMock.mockReset());

  it('renders nothing when the server enables no provider', async () => {
    apiGetMock.mockResolvedValue({ data: { providers: [] } });
    const { container } = renderButtons();
    await vi.waitFor(() => expect(apiGetMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it('renders one button per enabled provider', async () => {
    apiGetMock.mockResolvedValue({ data: { providers: ['oris'] } });
    renderButtons();
    expect(await screen.findAllByRole('button')).toHaveLength(1);
  });

  it('shows the ORIS logo with an accessible button name on sign-in', async () => {
    apiGetMock.mockResolvedValue({ data: { providers: ['oris'] } });
    renderButtons(true);
    const button = await screen.findByRole('button', { name: /ORIS/ });
    expect(button).toHaveTextContent(/\S/);
    expect(button).not.toHaveTextContent('ORIS');
    expect(screen.getByRole('img', { name: 'ORIS' })).toHaveAttribute(
      'src',
      orisLogo
    );
  });

  it('shows the Google logo only when Google is enabled', async () => {
    apiGetMock.mockResolvedValue({ data: { providers: ['oris', 'google'] } });
    renderButtons(true);
    const button = await screen.findByRole('button', { name: /Google/ });
    expect(button).toHaveTextContent('Google');
    expect(button.querySelector('img')).toHaveAttribute('src', googleLogo);
  });
});
