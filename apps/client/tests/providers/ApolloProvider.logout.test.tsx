import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client';
import { act, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock('@tanstack/react-router', () => ({
  useRouter: () => ({ invalidate: vi.fn().mockResolvedValue(undefined) }),
}));
vi.mock('@/providers/apolloClient', () => ({
  createApolloClient: () =>
    new ApolloClient({ cache: new InMemoryCache(), link: ApolloLink.empty() }),
}));
vi.mock('@/stores/auth/session-manager', () => ({
  bootstrapSession: vi.fn().mockResolvedValue(undefined),
  initializeSessionManager: vi.fn(),
}));
vi.mock('@/lib/api/apollo-client-helper', () => ({
  getGraphQLUrls: () => ({ httpUrl: 'http://test/graphql' }),
  getToken: () => null,
}));
vi.mock('@/utils', () => ({ toast }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

import { ApolloProvider } from '@/providers/ApolloProvider';

describe('ApolloProvider logout feedback', () => {
  it('warns the user when the server did not confirm the logout', () => {
    const { unmount } = render(
      <ApolloProvider>
        <p>child</p>
      </ApolloProvider>
    );

    act(() => {
      window.dispatchEvent(new Event('ofeed-logout-unconfirmed'));
    });
    expect(toast).toHaveBeenCalledWith({
      title: 'Sessions.LogoutUnconfirmed',
      variant: 'error',
    });

    unmount();
    toast.mockClear();
    window.dispatchEvent(new Event('ofeed-logout-unconfirmed'));
    expect(toast).not.toHaveBeenCalled();
  });
});
