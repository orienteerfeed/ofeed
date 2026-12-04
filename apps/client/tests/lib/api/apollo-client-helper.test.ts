import { afterEach, describe, expect, it, vi } from 'vitest';

const configState = vi.hoisted(() => ({ BASE_API_URL: 'http://api.test/' }));
vi.mock('@/config', () => ({ config: configState }));

import { getGraphQLUrls, getToken } from '@/lib/api/apollo-client-helper';
import { useAuthStore } from '@/stores/auth';

afterEach(() => {
  configState.BASE_API_URL = 'http://api.test/';
  useAuthStore.setState({ token: null, user: null });
});

describe('getGraphQLUrls', () => {
  it('derives HTTP and WS URLs from an http base', () => {
    expect(getGraphQLUrls()).toEqual({
      httpUrl: 'http://api.test/graphql',
      wsUrl: 'ws://api.test/graphql',
    });
  });

  it('uses wss for https bases and keeps base paths', () => {
    configState.BASE_API_URL = 'https://api.test/base//';
    expect(getGraphQLUrls()).toEqual({
      httpUrl: 'https://api.test/base/graphql',
      wsUrl: 'wss://api.test/base/graphql',
    });
  });

  it('falls back to a string replacement for unparsable bases', () => {
    configState.BASE_API_URL = 'HTTPS';
    expect(getGraphQLUrls().wsUrl).toBe('wss/graphql');
    configState.BASE_API_URL = 'http';
    expect(getGraphQLUrls().wsUrl).toBe('ws/graphql');
  });
});

describe('getToken', () => {
  it('reads the current token from the auth store', () => {
    expect(getToken()).toBeNull();
    useAuthStore.setState({ token: 'abc' });
    expect(getToken()).toBe('abc');
  });
});
