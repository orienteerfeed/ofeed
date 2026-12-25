import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../organizer/access.service.js', () => ({ requireEventPermission: vi.fn() }));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { decryptStoredSecret } from '../../../lib/crypto/encryption.js';
import { AuthzError } from '../../../utils/authz.js';
import { requireEventPermission } from '../../organizer/access.service.js';
import {
  apiKeyContext,
  listEventIntegrations,
  removeEventIntegration,
  requestEventIntegrationUpload,
  saveEventIntegration,
} from '../event-integration.service.js';

const auth = { isAuthenticated: true as const, type: 'jwt' as const, userId: 1 };
const KEY = 'test-api-key-0123456789';
const target = { eventId: 'e1', provider: 'ORESULTS' };
const input = { ...target, enabled: true };

type Row = Record<string, unknown>;

function database(dataSource: string | null = 'OFEED', stored: Row | null = null) {
  const state = { row: stored };
  const db = {
    state,
    $transaction: vi.fn(),
    $queryRaw: vi.fn(async () => []),
    auditLog: { create: vi.fn() },
    event: { findUniqueOrThrow: vi.fn(async () => ({ dataSource })) },
    eventIntegration: {
      findMany: vi.fn(async () => (state.row ? [state.row] : [])),
      findUnique: vi.fn(async () => state.row),
      create: vi.fn(async ({ data }: { data: Row }) => (state.row = { id: 'i1', ...data })),
      update: vi.fn(async ({ data }: { data: Row }) => (state.row = { ...state.row, ...data })),
      updateMany: vi.fn(async () => ({ count: state.row?.enabled ? 1 : 0 })),
      deleteMany: vi.fn(async () => {
        const count = state.row ? 1 : 0;
        state.row = null;
        return { count };
      }),
    },
  };
  db.$transaction.mockImplementation(async (run: (tx: typeof db) => unknown) => run(db));
  return db;
}
const asDb = (db: ReturnType<typeof database>) => db as unknown as AppPrismaClient;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requireEventPermission).mockResolvedValue({ userId: 1, organizationId: null } as never);
});

describe('event integrations', () => {
  it('stores the API key encrypted and never returns or audits it', async () => {
    const db = database();
    const saved = await saveEventIntegration(asDb(db), auth, { ...input, apiKey: ` ${KEY} ` });
    const stored = db.state.row?.apiKeyEncrypted as string;
    expect(stored).not.toContain(KEY);
    expect(decryptStoredSecret(stored, apiKeyContext('e1', 'ORESULTS'))).toBe(KEY);
    expect(saved).toMatchObject({ enabled: true, hasApiKey: true, apiKeyHint: '6789' });
    expect(JSON.stringify(saved)).not.toContain(KEY);
    expect(JSON.stringify(saved)).not.toContain(stored);
    expect(db.auditLog.create).toHaveBeenCalledOnce();
    expect(JSON.stringify(db.auditLog.create.mock.calls)).not.toContain(KEY);
  });

  it('gives no hint of a short key', async () => {
    await expect(
      saveEventIntegration(asDb(database()), auth, { ...input, apiKey: 'abc123' }),
    ).resolves.toMatchObject({ hasApiKey: true, apiKeyHint: null });
  });

  it('needs a key to start and keeps it when none is sent', async () => {
    await expect(saveEventIntegration(asDb(database()), auth, input)).rejects.toThrow(/API key/);
    const db = database('ORIS', { id: 'i1', apiKeyEncrypted: 'stored', resultsHash: 'h' });
    await saveEventIntegration(asDb(db), auth, { ...input, enabled: false });
    expect(db.state.row).toMatchObject({
      apiKeyEncrypted: 'stored',
      resultsHash: 'h',
      enabled: false,
      nextRunAt: null,
    });
  });

  it('sends everything again after a new key', async () => {
    const db = database('OFEED', { id: 'i1', apiKeyEncrypted: 'stored', resultsHash: 'h' });
    await saveEventIntegration(asDb(db), auth, { ...input, apiKey: KEY });
    expect(db.state.row).toMatchObject({ resultsHash: null, startListHash: null });
    expect(db.state.row?.nextRunAt).toBeInstanceOf(Date);
  });

  it.each(['QUICKEVENT', 'MEOS', 'IOF_XML', null])('refuses data source %s', async (source) => {
    const db = database(source);
    await expect(
      saveEventIntegration(asDb(db), auth, { ...input, apiKey: KEY }),
    ).rejects.toMatchObject({ errorCode: 'DATA_SOURCE_MISMATCH' });
    expect(db.state.row).toBeNull();
    await expect(listEventIntegrations(asDb(db), auth, 'e1')).resolves.toMatchObject([
      { provider: 'ORESULTS', available: false, hasApiKey: false },
    ]);
  });

  it('does not repeat an invalid key in the error', async () => {
    const error = await saveEventIntegration(asDb(database()), auth, {
      ...input,
      apiKey: 'secret with spaces',
    }).catch((cause: unknown) => cause);
    expect(String(error)).toMatch(/apiKey/);
    expect(String(error)).not.toContain('secret with');
  });

  it('sends again only when turned on and removes the key', async () => {
    const db = database('OFEED', { id: 'i1', enabled: true });
    await requestEventIntegrationUpload(asDb(db), auth, target);
    expect(db.eventIntegration.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ resultsHash: null, startListHash: null }),
      }),
    );
    await expect(removeEventIntegration(asDb(db), auth, target)).resolves.toMatchObject({
      hasApiKey: false,
      enabled: false,
    });
    await expect(requestEventIntegrationUpload(asDb(db), auth, target)).rejects.toThrow(
      /not turned on/,
    );
  });

  it('checks the permission before anything else', async () => {
    vi.mocked(requireEventPermission).mockRejectedValue(new AuthzError('Forbidden', 403));
    const db = database('OFEED', { id: 'i1', enabled: true });
    for (const attempt of [
      () => listEventIntegrations(asDb(db), auth, 'e1'),
      () => saveEventIntegration(asDb(db), auth, { ...input, apiKey: KEY }),
      () => removeEventIntegration(asDb(db), auth, target),
      () => requestEventIntegrationUpload(asDb(db), auth, target),
    ]) {
      await expect(attempt()).rejects.toThrow('Forbidden');
    }
    for (const method of Object.values(db.eventIntegration)) expect(method).not.toHaveBeenCalled();
    expect(requireEventPermission).toHaveBeenCalledWith(
      expect.anything(),
      auth,
      'e1',
      'event.integrations.manage',
    );
  });
});
