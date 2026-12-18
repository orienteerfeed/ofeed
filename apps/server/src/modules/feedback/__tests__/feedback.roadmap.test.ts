import { roadmapResponseSchema } from '@repo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  GITHUB_API_VERSION,
  ROADMAP_CACHE_TTL_MS,
  createRoadmapService,
  mapMilestones,
} from '../feedback.roadmap.js';

const milestone = {
  id: 7,
  title: 'Faster results',
  description: null,
  state: 'open',
  due_on: '2026-12-31T08:00:00Z',
  closed_at: null,
  open_issues: 3,
  closed_issues: 1,
  html_url: 'https://github.com/orienteerfeed/ofeed/milestone/7',
  number: 7,
  creator: { login: 'ignored' },
};

function jsonResponse(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });
}

describe('roadmap service', () => {
  let clock: number;
  const fetchMock = vi.fn<typeof fetch>();
  const service = () =>
    createRoadmapService({
      owner: () => 'orienteerfeed',
      repo: () => 'ofeed',
      token: () => undefined,
      fetchImpl: () => fetchMock,
      now: () => clock,
    });

  beforeEach(() => {
    clock = Date.parse('2026-12-05T10:00:00Z');
    fetchMock.mockReset();
  });

  it('maps GitHub fields and validates against the shared schema', async () => {
    fetchMock.mockResolvedValue(jsonResponse([milestone]));
    const result = await service().getRoadmap();
    expect(roadmapResponseSchema.safeParse(result).success).toBe(true);
    expect(result.stale).toBe(false);
    expect(result.milestones[0]).toEqual({
      id: 7,
      title: 'Faster results',
      description: null,
      state: 'open',
      dueOn: '2026-12-31T08:00:00.000Z',
      closedAt: null,
      openIssues: 3,
      closedIssues: 1,
      url: 'https://github.com/orienteerfeed/ofeed/milestone/7',
    });
  });

  it('calls the documented endpoint with the documented headers', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));
    await service().getRoadmap();
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.origin + url.pathname).toBe(
      'https://api.github.com/repos/orienteerfeed/ofeed/milestones',
    );
    expect(Object.fromEntries(url.searchParams)).toEqual({
      state: 'all',
      per_page: '100',
      sort: 'due_on',
      direction: 'asc',
    });
    expect(init.headers).toMatchObject({
      accept: 'application/vnd.github+json',
      'x-github-api-version': GITHUB_API_VERSION,
      'user-agent': 'OFeed',
    });
    expect(init.headers).not.toHaveProperty('authorization');
  });

  it('serves from cache within the TTL and refetches after it', async () => {
    fetchMock.mockResolvedValue(jsonResponse([milestone]));
    const svc = service();
    await svc.getRoadmap();
    clock += ROADMAP_CACHE_TTL_MS - 1;
    const cached = await svc.getRoadmap();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(cached.stale).toBe(false);
    clock += 2;
    await svc.getRoadmap();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('serves the last copy as stale when upstream fails', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([milestone]));
    const svc = service();
    await svc.getRoadmap();
    clock += ROADMAP_CACHE_TTL_MS + 1;
    fetchMock.mockRejectedValueOnce(new Error('boom'));
    const result = await svc.getRoadmap();
    expect(result.stale).toBe(true);
    expect(result.milestones).toHaveLength(1);
  });

  it('returns an empty stale list on error with no cache', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'nope' }, { status: 500 }));
    const result = await service().getRoadmap();
    expect(result).toMatchObject({ milestones: [], stale: true });
    expect(roadmapResponseSchema.safeParse(result).success).toBe(true);
  });

  it('treats a malformed payload as an upstream failure', async () => {
    fetchMock.mockResolvedValue(jsonResponse([{ id: 'x' }]));
    const result = await service().getRoadmap();
    expect(result).toMatchObject({ milestones: [], stale: true });
  });

  it('does not call GitHub again before the rate-limit reset', async () => {
    const reset = Math.floor(clock / 1000) + 600;
    fetchMock.mockResolvedValue(
      jsonResponse(
        { message: 'rate limited' },
        {
          status: 403,
          headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) },
        },
      ),
    );
    const svc = service();
    await svc.getRoadmap();
    clock += 120_000;
    await svc.getRoadmap();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    clock += 600_000;
    fetchMock.mockResolvedValue(jsonResponse([milestone]));
    const result = await svc.getRoadmap();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.stale).toBe(false);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    fetchMock.mockResolvedValue(jsonResponse([milestone]));
    const svc = service();
    await Promise.all([svc.getRoadmap(), svc.getRoadmap(), svc.getRoadmap()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('sends the optional token only as an Authorization header', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));
    await createRoadmapService({
      owner: () => 'orienteerfeed',
      repo: () => 'ofeed',
      token: () => 'tok',
      fetchImpl: () => fetchMock,
      now: () => clock,
    }).getRoadmap();
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).not.toContain('tok');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });

  it('mapMilestones rejects non-array payloads', () => {
    expect(() => mapMilestones({})).toThrow();
  });
});
