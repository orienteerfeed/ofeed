import { roadmapMilestoneSchema, roadmapResponseSchema } from '@repo/shared';
import type { RoadmapMilestone, RoadmapResponse } from '@repo/shared';
import { z } from 'zod';

export const ROADMAP_CACHE_TTL_MS = 15 * 60 * 1000;
export const GITHUB_API_VERSION = '2022-11-28'; // supported until 2028-03-10 per GitHub docs
const GITHUB_TIMEOUT_MS = 8000;

const githubMilestoneSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  description: z.string().nullable().optional(),
  state: z.enum(['open', 'closed']),
  due_on: z.string().nullable().optional(),
  closed_at: z.string().nullable().optional(),
  open_issues: z.number().int().min(0),
  closed_issues: z.number().int().min(0),
  html_url: z.string().url(),
});

function toIso(value: string | null | undefined): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

export function mapMilestones(payload: unknown): RoadmapMilestone[] {
  const parsed = z.array(githubMilestoneSchema).parse(payload);
  return parsed.map((m) =>
    roadmapMilestoneSchema.parse({
      id: m.id,
      title: m.title,
      description: m.description ?? null,
      state: m.state,
      dueOn: toIso(m.due_on),
      closedAt: toIso(m.closed_at),
      openIssues: m.open_issues,
      closedIssues: m.closed_issues,
      url: m.html_url,
    }),
  );
}

export type RoadmapServiceOptions = {
  owner: () => string;
  repo: () => string;
  token: () => string | undefined;
  fetchImpl?: () => typeof fetch;
  now?: () => number;
  onEvent?: (event: {
    outcome: 'fresh' | 'cache' | 'stale' | 'empty';
    upstreamStatus?: number;
  }) => void;
};

/** In-memory cache with stale-on-error and respect for GitHub rate-limit headers. */
export function createRoadmapService(options: RoadmapServiceOptions) {
  const now = options.now ?? Date.now;
  let cache: { milestones: RoadmapMilestone[]; fetchedAt: number } | null = null;
  let blockedUntil = 0;
  let inflight: Promise<RoadmapResponse> | null = null;

  const respond = (milestones: RoadmapMilestone[], fetchedAt: number, stale: boolean) =>
    roadmapResponseSchema.parse({
      milestones,
      fetchedAt: new Date(fetchedAt).toISOString(),
      stale,
    });

  function fallback(upstreamStatus?: number): RoadmapResponse {
    if (cache) {
      options.onEvent?.({ outcome: 'stale', upstreamStatus });
      return respond(cache.milestones, cache.fetchedAt, true);
    }
    options.onEvent?.({ outcome: 'empty', upstreamStatus });
    return respond([], now(), true);
  }

  function noteRateLimit(headers: Headers): void {
    const remaining = headers.get('x-ratelimit-remaining');
    const reset = Number(headers.get('x-ratelimit-reset'));
    if (remaining === '0' && Number.isFinite(reset) && reset > 0) {
      blockedUntil = Math.max(blockedUntil, reset * 1000);
    }
    const retryAfter = Number(headers.get('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) {
      blockedUntil = Math.max(blockedUntil, now() + retryAfter * 1000);
    }
  }

  async function refresh(): Promise<RoadmapResponse> {
    if (now() < blockedUntil) return fallback(429);
    const url = new URL(
      `https://api.github.com/repos/${encodeURIComponent(options.owner())}/${encodeURIComponent(
        options.repo(),
      )}/milestones`,
    );
    url.search = new URLSearchParams({
      state: 'all',
      per_page: '100',
      sort: 'due_on',
      direction: 'asc',
    }).toString();
    const headers: Record<string, string> = {
      accept: 'application/vnd.github+json',
      'x-github-api-version': GITHUB_API_VERSION,
      'user-agent': 'OFeed',
    };
    const token = options.token();
    if (token) headers.authorization = `Bearer ${token}`;

    let response: Response;
    try {
      response = await (options.fetchImpl?.() ?? fetch)(url, {
        headers,
        signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
      });
    } catch {
      // Back off briefly so an outage is not hammered on every request.
      blockedUntil = Math.max(blockedUntil, now() + 30_000);
      return fallback();
    }
    noteRateLimit(response.headers);
    if (!response.ok) {
      if (blockedUntil <= now()) blockedUntil = now() + 30_000;
      return fallback(response.status);
    }
    try {
      const milestones = mapMilestones(await response.json());
      cache = { milestones, fetchedAt: now() };
      options.onEvent?.({ outcome: 'fresh' });
      return respond(milestones, cache.fetchedAt, false);
    } catch {
      blockedUntil = Math.max(blockedUntil, now() + 30_000);
      return fallback(response.status);
    }
  }

  return {
    async getRoadmap(): Promise<RoadmapResponse> {
      if (cache && now() - cache.fetchedAt < ROADMAP_CACHE_TTL_MS) {
        options.onEvent?.({ outcome: 'cache' });
        return respond(cache.milestones, cache.fetchedAt, false);
      }
      inflight ??= refresh().finally(() => {
        inflight = null;
      });
      return inflight;
    },
    reset(): void {
      cache = null;
      blockedUntil = 0;
      inflight = null;
    },
  };
}
