import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../operations.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../operations.service.js')>()),
  ingestCommands: vi.fn(),
  listChanges: vi.fn(),
  issueOfflineGrant: vi.fn(),
  revokeOfflineGrant: vi.fn(),
}));
vi.mock('../readouts.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../readouts.service.js')>()),
  listReadouts: vi.fn(),
  getReadoutReceipt: vi.fn(),
}));
vi.mock('../office.service.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../office.service.js')>()),
  searchOffice: vi.fn(),
}));
vi.mock('../../competitor/competitor-change.service.js', () => ({
  publishCompetitorResultChanges: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../event/event.winner-cache.service.js', () => ({
  notifyWinnerChanges: vi.fn().mockResolvedValue(undefined),
}));

import type { AppBindings } from '../../../types/index.js';
import { AuthzError } from '../../../utils/authz.js';
import { publishCompetitorResultChanges } from '../../competitor/competitor-change.service.js';
import { notifyWinnerChanges } from '../../event/event.winner-cache.service.js';
import router from '../operations.routes.js';
import { ingestCommands, issueOfflineGrant, listChanges } from '../operations.service.js';
import { searchOffice } from '../office.service.js';
import { getReadoutReceipt, listReadouts } from '../readouts.service.js';

function app(type: 'jwt' | 'eventBasic' | null = 'jwt') {
  const instance = new Hono<AppBindings>();
  instance.use('*', async (c, next) => {
    c.set('prisma', {} as never);
    if (type) c.set('authContext', { isAuthenticated: true, type, userId: 7, eventId: 'e1' });
    await next();
  });
  return instance.route('/operations', router);
}

const post = (value: unknown) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: typeof value === 'string' ? value : JSON.stringify(value),
});

beforeEach(() => vi.clearAllMocks());

describe('operations routes', () => {
  it('requires a user JWT', async () => {
    const response = await app(null).request(
      '/operations/events/e1/commands',
      post({ commands: [{}] }),
    );
    expect(response.status).toBe(401);
    expect(ingestCommands).not.toHaveBeenCalled();
  });

  it('validates the batch body', async () => {
    expect((await app().request('/operations/events/e1/commands', post('{'))).status).toBe(400);
    expect(
      (await app().request('/operations/events/e1/commands', post({ commands: [] }))).status,
    ).toBe(422);
    const tooMany = { commands: Array.from({ length: 101 }, () => ({})) };
    expect((await app().request('/operations/events/e1/commands', post(tooMany))).status).toBe(422);
  });

  it('returns outcomes and publishes touched competitors', async () => {
    vi.mocked(ingestCommands).mockResolvedValue({
      outcomes: [{ status: 'APPLIED', commandId: 'c', aggregateVersion: 1, serverSequence: 5 }],
      serverSequence: 5,
      touchedCompetitorIds: [3],
      authorityEpoch: 1,
      dataEpoch: 1,
    });
    const response = await app().request(
      '/operations/events/e1/commands',
      post({ commands: [{}] }),
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as { results: { data: { serverSequence: number } } };
    expect(body.results.data.serverSequence).toBe(5);
    expect(publishCompetitorResultChanges).toHaveBeenCalledWith('e1', [3], expect.any(Function));
    await vi.waitFor(() => expect(notifyWinnerChanges).toHaveBeenCalledWith('e1'));
  });

  it('maps authorization errors to their status', async () => {
    vi.mocked(ingestCommands).mockRejectedValue(new AuthzError('Event not found', 404));
    const response = await app().request(
      '/operations/events/e1/commands',
      post({ commands: [{}] }),
    );
    expect(response.status).toBe(404);
  });

  it('validates cursor parameters and grant input', async () => {
    expect((await app().request('/operations/events/e1/changes?after=-1')).status).toBe(422);
    vi.mocked(listChanges).mockResolvedValue({
      changes: [],
      nextCursor: 0,
      hasMore: false,
      authorityEpoch: 1,
      dataEpoch: 1,
      resetRequired: false,
    });
    expect((await app().request('/operations/events/e1/changes?limit=10000')).status).toBe(200);
    expect(listChanges).toHaveBeenCalledWith({}, expect.anything(), 'e1', 0, 500, undefined);
    expect(
      (
        await app().request(
          '/operations/events/e1/offline-grants',
          post({ deviceId: 'x', hours: 100 }),
        )
      ).status,
    ).toBe(422);
    expect(issueOfflineGrant).not.toHaveBeenCalled();
  });

  it('lists readouts with validated filters', async () => {
    vi.mocked(listReadouts).mockResolvedValue([]);
    const ok = await app().request('/operations/events/e1/readouts?status=UNKNOWN_CARD&limit=20');
    expect(ok.status).toBe(200);
    expect(listReadouts).toHaveBeenCalledWith({}, expect.anything(), 'e1', {
      limit: 20,
      status: 'UNKNOWN_CARD',
    });
    expect((await app().request('/operations/events/e1/readouts?status=LOST')).status).toBe(422);
    expect((await app().request('/operations/events/e1/readouts?limit=0')).status).toBe(422);
    vi.mocked(listReadouts).mockRejectedValueOnce(new AuthzError('Forbidden', 403));
    expect((await app().request('/operations/events/e1/readouts')).status).toBe(403);
  });

  it('returns the receipt of a readout', async () => {
    vi.mocked(getReadoutReceipt).mockResolvedValue({ readoutId: 'r1' } as never);
    const ok = await app().request('/operations/events/e1/readouts/r1/receipt');
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ results: { data: { readoutId: 'r1' } } });
    expect(getReadoutReceipt).toHaveBeenCalledWith({}, expect.anything(), 'e1', 'r1');
    vi.mocked(getReadoutReceipt).mockRejectedValueOnce(new AuthzError('Readout not found', 404));
    expect((await app().request('/operations/events/e1/readouts/x/receipt')).status).toBe(404);
  });

  it('validates the race office search', async () => {
    vi.mocked(searchOffice).mockResolvedValue({ competitors: [], entries: null });
    const ok = await app().request('/operations/events/e1/office/search?q=%20Nov%20&limit=10');
    expect(ok.status).toBe(200);
    expect(searchOffice).toHaveBeenCalledWith({}, expect.anything(), 'e1', { q: 'Nov', limit: 10 });
    expect((await app().request('/operations/events/e1/office/search?q=N')).status).toBe(422);
    expect((await app().request('/operations/events/e1/office/search')).status).toBe(422);
    expect((await app().request('/operations/events/e1/office/search?q=No&limit=51')).status).toBe(
      422,
    );
    vi.mocked(searchOffice).mockRejectedValueOnce(new AuthzError('Not found', 404));
    expect((await app().request('/operations/events/e1/office/search?q=No')).status).toBe(404);
  });
});
