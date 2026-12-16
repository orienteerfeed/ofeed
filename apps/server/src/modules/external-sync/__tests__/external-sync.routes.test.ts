import { Hono } from 'hono';
import { SyncPlanError } from '@repo/event-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../external-sync.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../external-sync.service.js')>()),
  previewExternalSync: vi.fn(),
  applyExternalSync: vi.fn(),
  listExternalSyncRuns: vi.fn(),
}));
vi.mock('../../competitor/competitor-change.service.js', () => ({
  publishUpdatedCompetitorsById: vi.fn().mockResolvedValue(undefined),
}));

import { ValidationError } from '../../../exceptions/index.js';
import type { AppBindings } from '../../../types/index.js';
import { AuthzError } from '../../../utils/authz.js';
import { publishUpdatedCompetitorsById } from '../../competitor/competitor-change.service.js';
import { ExternalImportError } from '../../event/event.import.service.js';
import router from '../external-sync.routes.js';
import {
  applyExternalSync,
  listExternalSyncRuns,
  previewExternalSync,
  SyncPlanChangedError,
} from '../external-sync.service.js';
import { OrisResponseError } from '../oris.provider.js';

function app(authenticated = true) {
  const instance = new Hono<AppBindings>();
  instance.use('*', async (c, next) => {
    c.set('prisma', {} as never);
    if (authenticated) c.set('authContext', { isAuthenticated: true, type: 'jwt', userId: 7 });
    await next();
  });
  return instance.route('/external-sync', router);
}
const post = (path: string, body: unknown) =>
  app().request(`/external-sync/events/e1/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

beforeEach(() => vi.clearAllMocks());

describe('external sync routes', () => {
  it('requires a user JWT and JSON', async () => {
    const anonymous = await app(false).request('/external-sync/events/e1/runs');
    expect(anonymous.status).toBe(401);
    expect((await post('preview', '{')).status).toBe(400);
  });

  it('maps domain and provider failures without writing', async () => {
    const preview = { planHash: 'b'.repeat(64) };
    vi.mocked(previewExternalSync)
      .mockRejectedValueOnce(new ValidationError('not linked'))
      .mockRejectedValueOnce(new OrisResponseError('Invalid ORIS entries response'))
      .mockRejectedValueOnce(new ExternalImportError('timeout', 504))
      .mockRejectedValueOnce(new SyncPlanError('UNKNOWN_RESOLUTION', '1', 'no conflict'))
      .mockRejectedValueOnce(new SyncPlanError('DUPLICATE_INCOMING_ID', '1', 'twice'))
      .mockRejectedValueOnce(new AuthzError('Not authorized', 403));
    expect((await post('preview', {})).status).toBe(422);
    const invalid = await post('preview', {});
    expect(invalid.status).toBe(502);
    expect((await invalid.json()).message).toContain('Nothing was changed');
    expect((await post('preview', {})).status).toBe(504);
    expect((await post('preview', {})).status).toBe(422);
    expect((await post('preview', {})).status).toBe(502);
    expect((await post('preview', {})).status).toBe(403);

    vi.mocked(applyExternalSync).mockRejectedValueOnce(new SyncPlanChangedError(preview as never));
    const changed = await post('apply', {});
    expect(changed.status).toBe(409);
    expect(await changed.json()).toMatchObject({
      errorCode: 'PLAN_CHANGED',
      results: { data: preview },
    });
  });

  it('publishes touched competitors after a successful apply', async () => {
    vi.mocked(applyExternalSync).mockResolvedValue({
      runId: 'run-1',
      summary: {} as never,
      touchedCompetitorIds: [100, 101],
    });
    const response = await post('apply', { mode: 'FULL' });
    expect(response.status).toBe(200);
    expect(publishUpdatedCompetitorsById).toHaveBeenCalledWith(
      'e1',
      [100, 101],
      expect.any(Function),
    );
    vi.mocked(listExternalSyncRuns).mockResolvedValue([]);
    expect((await app().request('/external-sync/events/e1/runs')).status).toBe(200);
  });
});
