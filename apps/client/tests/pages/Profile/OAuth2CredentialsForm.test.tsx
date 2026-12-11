import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../../utils/account-i18n';

const state = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  del: vi.fn(),
  toast: vi.fn(),
  useQuery: vi.fn(),
}));

vi.mock('../../../src/hooks', () => ({
  useApi: () => ({ get: state.get, post: state.post, delete: state.del }),
}));
vi.mock('../../../src/utils', () => ({ toast: state.toast }));
vi.mock('@apollo/client/react', () => ({ useQuery: state.useQuery }));

const { OAuth2CredentialsCard } =
  await import('@/pages/Profile/OAuth2CredentialsForm');
const { useProfileRegistrations } =
  await import('@/pages/Profile/ProfileRegistrations');

function renderCard() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <OAuth2CredentialsCard />
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('OAuth2CredentialsCard', () => {
  it('generates credentials, reveals the secret and warns', async () => {
    state.get.mockResolvedValue({ data: { client_id: '' } });
    state.post.mockResolvedValue({
      data: { client_id: 'cid', client_secret: 'top-secret' },
    });
    renderCard();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Generate new Client Secret' })
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Important warning'
    );
    expect(screen.getByDisplayValue('top-secret')).toBeInTheDocument();
    expect(state.toast).toHaveBeenCalled();
    expect(screen.getByText('How to use OAuth2')).toBeInTheDocument();
    expect(screen.getByText(/client_id=cid/)).toBeInTheDocument();
  });

  it('revokes existing credentials', async () => {
    state.get.mockResolvedValue({ data: { client_id: 'cid' } });
    state.del.mockResolvedValue(undefined);
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(state.del).toHaveBeenCalled());
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Credentials have been successfully revoked!',
        })
      )
    );
  });

  it('reports generate and revoke failures', async () => {
    state.get.mockResolvedValue({ data: { client_id: 'cid' } });
    state.post.mockRejectedValue(new Error('gen failed'));
    state.del.mockRejectedValue(new Error('revoke failed'));
    renderCard();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Regenerate Client Secret' })
    );
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'gen failed' })
      )
    );
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(state.toast).toHaveBeenCalledWith(
        expect.objectContaining({ description: 'revoke failed' })
      )
    );
  });
});

describe('useProfileRegistrations', () => {
  it('skips the query when disabled', () => {
    state.useQuery.mockReturnValue({ data: undefined });
    renderHook(() => useProfileRegistrations(false));
    const options = state.useQuery.mock.calls[0]![1] as {
      skip: boolean;
      skipPollAttempt: () => boolean;
    };
    expect(options.skip).toBe(true);
    expect(typeof options.skipPollAttempt()).toBe('boolean');
  });
});
