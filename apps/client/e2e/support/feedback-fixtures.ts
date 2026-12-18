import type { Page } from '@playwright/test';

/** Milestones as the server maps them (see RoadmapResponse in @repo/shared). */
const DAY = 24 * 60 * 60 * 1000;

export interface RoadmapFixtureOptions {
  stale?: boolean;
  empty?: boolean;
}

export function roadmapFixture({
  stale = false,
  empty = false,
}: RoadmapFixtureOptions = {}) {
  const now = Date.now();
  const iso = (offsetDays: number) =>
    new Date(now + offsetDays * DAY).toISOString();
  const milestone = (
    id: number,
    title: string,
    state: 'open' | 'closed',
    open: number,
    closed: number,
    dueOn: string | null,
    closedAt: string | null,
    description: string | null = null
  ) => ({
    id,
    title,
    description,
    state,
    dueOn,
    closedAt,
    openIssues: open,
    closedIssues: closed,
    url: `https://github.com/orienteerfeed/ofeed/milestone/${id}`,
  });
  return {
    milestones: empty
      ? []
      : [
          milestone(
            4,
            'Rebranding OFeed',
            'open',
            8,
            17,
            iso(12),
            null,
            'New client design and domain.'
          ),
          milestone(5, 'Živý přehled', 'open', 10, 4, iso(40), null),
          milestone(6, 'Přihlášky a platby', 'open', 11, 0, null, null),
          milestone(7, 'Board 2', 'open', 8, 0, null, null),
          milestone(3, 'Rádiové kontroly', 'closed', 0, 19, iso(-20), iso(-14)),
        ],
    fetchedAt: new Date(now - 12 * 60 * 1000).toISOString(),
    stale,
  };
}

export const TURNSTILE_STUB_TOKEN = 'e2e-turnstile-token';

/**
 * Makes the Turnstile widget deterministic: the runtime config carries a site
 * key and the Cloudflare script is replaced by a stub that "verifies" at once.
 * No request ever reaches challenges.cloudflare.com.
 *
 * `mode: 'blocked'` aborts the script request instead (extension/CSP case).
 */
export async function stubTurnstile(
  page: Page,
  mode: 'ok' | 'blocked' | 'unconfigured' = 'ok'
) {
  await page.route(/\/runtime-config\.js$/, route =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.__OFEED_RUNTIME_CONFIG__ = ${JSON.stringify(
        mode === 'unconfigured'
          ? {}
          : { VITE_TURNSTILE_SITE_KEY: 'e2e-site-key' }
      )};`,
    })
  );
  await page.route(/^https:\/\/challenges\.cloudflare\.com\//, route => {
    if (mode === 'blocked') return route.abort('blockedbyclient');
    return route.fulfill({
      contentType: 'application/javascript',
      body: `
        (function () {
          var count = 0;
          var callbacks = {};
          window.turnstile = {
            render: function (el, options) {
              var id = 'stub-' + (++count);
              callbacks[id] = options.callback;
              el.innerHTML = '<span data-testid="turnstile-stub">Turnstile stub</span>';
              setTimeout(function () { options.callback('${TURNSTILE_STUB_TOKEN}'); }, 0);
              return id;
            },
            reset: function (id) {
              setTimeout(function () { callbacks[id]('${TURNSTILE_STUB_TOKEN}'); }, 0);
            },
            remove: function () {}
          };
        })();
      `,
    });
  });
}
