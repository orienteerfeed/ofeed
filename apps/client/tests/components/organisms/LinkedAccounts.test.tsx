import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';

const state = vi.hoisted(() => ({
  get: vi.fn(),
  del: vi.fn(),
  startSso: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({ get: state.get, delete: state.del }),
}));
vi.mock('@/lib/auth/sso', () => ({
  SSO_PROVIDER_LABELS: { oris: 'ORIS', google: 'Google' },
  startSso: state.startSso,
}));
vi.mock('@/utils', () => ({ toast: state.toast }));

const { LinkedAccounts } =
  await import('@/components/organisms/LinkedAccounts');

function renderLinked() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <LinkedAccounts />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.get.mockImplementation(async (url: string) =>
    url.includes('providers')
      ? { data: { providers: ['google', 'oris', 'github'] } }
      : {
          data: {
            identities: [
              {
                provider: 'GOOGLE',
                email: 'a@b.cz',
                createdAt: '2026-01-02T00:00:00Z',
                lastLoginAt: null,
              },
            ],
          },
        }
  );
});

describe('LinkedAccounts', () => {
  it('lists providers with logos and link state', async () => {
    renderLinked();
    const google = await screen.findByRole('group', { name: 'Google' });
    await waitFor(() => expect(google).toHaveTextContent('Linked since'));
    expect(google.querySelector('img')).toBeInTheDocument();
    const oris = screen.getByRole('group', { name: 'ORIS' });
    expect(oris).toHaveTextContent('Not linked');
    expect(oris.querySelectorAll('img')).toHaveLength(2);
    expect(screen.getByRole('group', { name: 'github' })).toBeInTheDocument();
  });

  it('links and unlinks providers', async () => {
    state.del.mockResolvedValue(undefined);
    renderLinked();
    const unlink = await screen.findByRole('button', { name: 'Unlink' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Link' })[0]!);
    expect(state.startSso).toHaveBeenCalledWith('oris', 'link');
    fireEvent.click(unlink);
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith({ title: 'Account unlinked' })
    );
  });

  it('reports unlink and link failures', async () => {
    state.del.mockRejectedValue(new Error('last_sign_in_method'));
    state.startSso.mockRejectedValue(new Error('down'));
    renderLinked();
    fireEvent.click(await screen.findByRole('button', { name: 'Unlink' }));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Unlinking failed' })
      )
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Link' })[0]!);
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'down' })
      )
    );
  });

  it('renders nothing without providers', async () => {
    state.get.mockResolvedValue({ data: { providers: [] } });
    const { container } = renderLinked();
    await waitFor(() => expect(state.get).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
