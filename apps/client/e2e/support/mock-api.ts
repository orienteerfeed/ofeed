import type { Page, Route } from '@playwright/test';
import { roadmapFixture } from './feedback-fixtures';

/**
 * Deterministic API for screen-level e2e tests: the real app runs against
 * mocked GraphQL and REST responses, so specs need no backend or database.
 *
 * GraphQL handlers are keyed by operation name. Unknown operations answer
 * `{ data: null }` so pages render their empty or error states.
 */
export type GraphqlHandler =
  | Record<string, unknown>
  | ((variables: Record<string, unknown>) => Record<string, unknown>);

export interface MockApiOptions {
  signedIn?: boolean;
  user?: Partial<MockUser>;
  graphql?: Record<string, GraphqlHandler>;
  /** REST handlers keyed by path after `/rest/v1`, e.g. `/auth/sso/providers`. */
  rest?: Record<string, { status?: number; body: unknown }>;
  theme?: 'light' | 'dark';
  language?: string;
}

export interface MockUser {
  id: number;
  firstname: string;
  lastname: string;
  email: string;
  role: string;
  organisation: string | null;
  emergencyContact: string | null;
}

export const mockUser: MockUser = {
  id: 1,
  firstname: 'Jan',
  lastname: 'Novák',
  email: 'novak@priklad.cz',
  role: 'USER',
  organisation: 'SK Brno',
  emergencyContact: null,
};

function base64Url(value: string): string {
  return Buffer.from(value)
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

/** Unsigned JWT-shaped token; the client only reads `exp`. */
export function fakeAccessToken(): string {
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return [
    base64Url(JSON.stringify({ alg: 'none', typ: 'JWT' })),
    base64Url(JSON.stringify({ sub: '1', exp })),
    'signature',
  ].join('.');
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });

export async function mockApi(page: Page, options: MockApiOptions = {}) {
  const user = { ...mockUser, ...options.user };
  const signedIn = options.signedIn ?? false;

  await page.addInitScript(
    ({ theme, language }) => {
      try {
        if (language) localStorage.setItem('i18nextLng', language);
        if (theme) localStorage.setItem('theme', theme);
      } catch {
        // storage unavailable: defaults apply
      }
    },
    { theme: options.theme ?? 'light', language: options.language ?? 'cs' }
  );

  // Third-party analytics: never send real hits from tests, and do not let a
  // slow external script delay the page load event.
  await page.route(/^https:\/\/analytics\./, route =>
    route.fulfill({ status: 204, body: '' })
  );

  await page.route(/\/graphql(\?.*)?$/, async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.fulfill({ status: 204 });
    let body: {
      operationName?: string;
      query?: string;
      variables?: Record<string, unknown>;
    } = {};
    try {
      body = request.postDataJSON() ?? {};
    } catch {
      body = {};
    }
    if (body.query?.includes('currentUser') && !body.operationName) {
      return json(route, {
        data: { currentUser: signedIn ? user : null },
      });
    }
    const handler = body.operationName
      ? options.graphql?.[body.operationName]
      : undefined;
    const data =
      typeof handler === 'function'
        ? handler(body.variables ?? {})
        : (handler ?? null);
    return json(route, { data });
  });

  await page.route(/\/rest\/v1\//, async route => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace(/^.*\/rest\/v1/, '');
    const custom = options.rest?.[path];
    if (custom) return json(route, custom.body, custom.status ?? 200);
    if (path === '/auth/refresh') {
      return signedIn
        ? json(route, { results: { data: { accessToken: fakeAccessToken() } } })
        : json(route, { message: 'Unauthorized' }, 401);
    }
    if (path === '/auth/logout') return json(route, { results: { data: {} } });
    if (path === '/auth/sso/providers') {
      return json(route, {
        results: { data: { providers: ['google', 'oris'] } },
      });
    }
    if (path === '/roadmap') {
      return json(route, { results: { data: roadmapFixture() } });
    }
    if (path === '/feedback' && route.request().method() === 'POST') {
      return json(route, { results: { data: { delivered: true } } }, 201);
    }
    return json(route, { results: { data: null } });
  });
}
