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
  it('logs the operation and GraphQL error count without response contents', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const client = createApolloClient(
      { httpUrl: 'http://api.test/graphql' },
      () => null
    );
    try {
      fetchMock.mockResolvedValueOnce(
        json({
          errors: [
            {
              message: 'not for logging',
              extensions: { detail: 'private value' },
            },
          ],
        })
      );
      await expect(client.query({ query: QUERY })).rejects.toThrow(
        'not for logging'
      );
      expect(warn.mock.calls).toEqual([['[GQL errors] Ping', { count: 1 }]]);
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
      expect(error.mock.calls).toEqual([
        ['[Network error] Ping', { kind: 'transport' }],
      ]);
    } finally {
      client.stop();
    }
  });
  it.each([
    { kind: 'http', status: 503 },
    { kind: 'parse', status: 200 },
  ])(
    'logs $kind failure status without raw responses',
    async ({ kind, status }) => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      const client = createApolloClient(
        { httpUrl: 'http://api.test/graphql' },
        () => null
      );
      try {
        fetchMock.mockResolvedValueOnce(
          new Response('private response body', {
            status,
            headers: {
              'Content-Type':
                kind === 'parse'
                  ? 'application/graphql-response+json'
                  : 'application/json',
            },
          })
        );
        await expect(client.query({ query: QUERY })).rejects.toThrow();
        expect(error.mock.calls).toEqual([
          ['[Network error] Ping', { kind, status }],
        ]);
      } finally {
        client.stop();
      }
    }
  );
});
