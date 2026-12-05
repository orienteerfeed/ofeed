import { gql } from '@apollo/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const session = vi.hoisted(() => ({
  refreshSession:
    vi.fn<
      (force?: boolean, rejected?: string | null) => Promise<string | null>
    >(),
  getSessionRevision: vi.fn<() => string | null>(),
}));

vi.mock('@/stores/auth/session-manager', () => session);
vi.mock('graphql-ws', () => ({
  createClient: () => ({
    subscribe: vi.fn(),
    dispose: vi.fn(),
    on: vi.fn(),
    terminate: vi.fn(),
    iterate: vi.fn(),
  }),
}));

import { createApolloClient } from '@/providers/apolloClient';

const QUERY = gql`
  query Ping {
    ping
  }
`;

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

let fetchMock: ReturnType<typeof vi.fn<typeof fetch>>;

beforeEach(() => {
  fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  session.refreshSession.mockResolvedValue(null);
  session.getSessionRevision.mockReturnValue(null);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Regression for #710: Apollo Client 4 passes `{ error, operation }` to the
// ErrorLink handler; the Apollo 3 `graphQLErrors`/`networkError` keys no
// longer exist, so nothing was logged.
describe('Apollo ErrorLink', () => {
  it('logs GraphQL errors as warnings with the operation name', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = createApolloClient(
      { httpUrl: 'http://api.test/graphql' },
      () => null
    );
    try {
      fetchMock.mockResolvedValueOnce(json({ errors: [{ message: 'bad' }] }));
      await expect(client.query({ query: QUERY })).rejects.toThrow('bad');
      expect(warn).toHaveBeenCalledWith(
        '[GQL errors] Ping',
        expect.arrayContaining([expect.objectContaining({ message: 'bad' })])
      );
    } finally {
      client.stop();
    }
  });

  it('logs network errors', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const client = createApolloClient(
      { httpUrl: 'http://api.test/graphql' },
      () => null
    );
    try {
      fetchMock.mockRejectedValueOnce(new TypeError('offline'));
      await expect(
        client.query({ query: QUERY, fetchPolicy: 'network-only' })
      ).rejects.toThrow('offline');
      expect(error).toHaveBeenCalledWith(
        '[Network error] Ping',
        expect.objectContaining({ message: 'offline' })
      );
    } finally {
      client.stop();
    }
  });
});
