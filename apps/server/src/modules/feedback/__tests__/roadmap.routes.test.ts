import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { roadmapResponseSchema } from '@repo/shared';

import { roadmapService } from '../feedback.handlers.js';
import { roadmapRouter } from '../feedback.routes.js';

describe('GET /rest/v1/roadmap', () => {
  const app = new Hono();
  app.route('/rest/v1/roadmap', roadmapRouter as never);

  beforeEach(() => roadmapService.reset());
  afterEach(() => vi.unstubAllGlobals());

  it('returns the mapped roadmap in the REST envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json([
          {
            id: 1,
            title: 'Now',
            description: 'd',
            state: 'closed',
            due_on: null,
            closed_at: '2026-11-01T00:00:00Z',
            open_issues: 0,
            closed_issues: 4,
            html_url: 'https://github.com/orienteerfeed/ofeed/milestone/1',
          },
        ]),
      ),
    );
    const res = await app.request('http://localhost/rest/v1/roadmap');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { error: boolean; results: { data: unknown } };
    expect(body.error).toBe(false);
    expect(roadmapResponseSchema.parse(body.results.data).milestones[0]?.closedIssues).toBe(4);
  });

  it('200 with an empty stale list when GitHub is down and nothing is cached', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new Error('down'))),
    );
    const res = await app.request('http://localhost/rest/v1/roadmap');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      results: { data: { milestones: unknown[]; stale: boolean } };
    };
    expect(body.results.data).toMatchObject({ milestones: [], stale: true });
  });
});
