import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../iof-export/iof-export.service.js', () => ({ loadIofExportSnapshot: vi.fn() }));
vi.mock('../live-results.documents.js', () => ({
  publicSnapshot: vi.fn((value: unknown) => value),
  hasStartList: vi.fn(() => true),
  hasResults: vi.fn(() => true),
  documentHash: vi.fn((document: string) => `${document}-hash`),
  documentChunks: vi.fn((document: string) => [document]),
}));

import type { AppPrismaClient } from '../../../db/prisma-client.js';
import { encryptStoredSecret } from '../../../lib/crypto/encryption.js';
import { loadIofExportSnapshot } from '../../iof-export/iof-export.service.js';
import { apiKeyContext } from '../event-integration.service.js';
import {
  nextRunAfterFailure,
  nextRunAfterSuccess,
  runDueEventIntegrations,
} from '../event-integration.worker.js';
import { hasResults, hasStartList } from '../live-results.documents.js';
import { LiveResultsUploadError, type LiveResultsUploader } from '../oresults.client.js';

const now = new Date('2026-05-17T10:00:00Z');
type Row = Record<string, unknown>;

function database(overrides: Row = {}) {
  const row: Row = {
    id: 'i1',
    eventId: 'e1',
    provider: 'ORESULTS',
    revision: 3,
    failures: 0,
    startListHash: null,
    resultsHash: null,
    claimedUntil: null,
    apiKeyEncrypted: encryptStoredSecret('test-api-key', apiKeyContext('e1', 'ORESULTS')),
    ...overrides,
  };
  return {
    row,
    eventIntegration: {
      findMany: vi.fn(async () => [{ id: 'i1' }]),
      findUnique: vi.fn(async () => ({ ...row })),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        if ('revision' in where && where.revision !== row.revision) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
    },
  };
}

const report = vi.fn();
const uploader = (run: LiveResultsUploader = async () => {}) => vi.fn<LiveResultsUploader>(run);
const run = (db: ReturnType<typeof database>, upload: LiveResultsUploader) =>
  runDueEventIntegrations(db as unknown as AppPrismaClient, upload, report, now);
const sent = (upload: ReturnType<typeof uploader>) =>
  upload.mock.calls.map(([value]) => value.document);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(hasStartList).mockReturnValue(true);
  vi.mocked(hasResults).mockReturnValue(true);
  vi.mocked(loadIofExportSnapshot).mockResolvedValue({ event: { date: now } } as never);
});

describe('event integration worker', () => {
  it('uploads the start list, then the results, with the decrypted key', async () => {
    const db = database({ failures: 2, lastErrorCode: 'UNAVAILABLE' });
    const upload = uploader();
    await run(db, upload);
    expect(sent(upload)).toEqual(['start-list', 'result-list']);
    expect(upload.mock.calls[0][0].apiKey).toBe('test-api-key');
    expect(db.row).toMatchObject({
      startListHash: 'start-list-hash',
      resultsHash: 'result-list-hash',
      failures: 0,
      lastErrorCode: null,
      claimedUntil: null,
      nextRunAt: new Date(now.getTime() + 15_000),
    });
  });

  it('sends nothing when nothing changed', async () => {
    const upload = uploader();
    await run(
      database({ startListHash: 'start-list-hash', resultsHash: 'result-list-hash' }),
      upload,
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it('repeats the results after a changed start list', async () => {
    const upload = uploader();
    await run(database({ startListHash: 'old', resultsHash: 'result-list-hash' }), upload);
    expect(sent(upload)).toEqual(['start-list', 'result-list']);
  });

  it('sends nothing before the draw and keeps withdrawn results up to date', async () => {
    vi.mocked(hasStartList).mockReturnValue(false);
    vi.mocked(hasResults).mockReturnValue(false);
    const upload = uploader();
    await run(database(), upload);
    expect(upload).not.toHaveBeenCalled();
    await run(database({ resultsHash: 'old' }), upload);
    expect(sent(upload)).toEqual(['result-list']);
  });

  it('records a refused upload and tries again later', async () => {
    const db = database({ failures: 1 });
    await run(db, async () => {
      throw new LiveResultsUploadError('REJECTED', 'HTTP 400: Invalid API token');
    });
    expect(db.row).toMatchObject({
      failures: 2,
      lastErrorCode: 'REJECTED',
      lastErrorDetail: 'HTTP 400: Invalid API token',
      resultsHash: null,
      claimedUntil: null,
      nextRunAt: new Date(now.getTime() + 30_000),
    });
    expect(report).not.toHaveBeenCalled();
  });

  it('stops until a new key is entered when the stored one cannot be read', async () => {
    const db = database({ apiKeyEncrypted: 'v1.00000000.a.b.c' });
    const upload = uploader();
    await run(db, upload);
    expect(upload).not.toHaveBeenCalled();
    expect(db.row).toMatchObject({ lastErrorCode: 'KEY_UNREADABLE', nextRunAt: null });
  });

  it('stops and records nothing when the settings change during the upload', async () => {
    const db = database();
    const upload = uploader(async () => {
      db.row.revision = 4;
    });
    await run(db, upload);
    expect(sent(upload)).toEqual(['start-list']);
    expect(db.row).toMatchObject({ startListHash: null, resultsHash: null });
    expect(db.row.lastCheckedAt).toBeUndefined();
  });

  it('leaves a run another replica claimed', async () => {
    const db = database();
    db.eventIntegration.updateMany.mockResolvedValueOnce({ count: 0 });
    const upload = uploader();
    await run(db, upload);
    expect(upload).not.toHaveBeenCalled();
  });

  it('reports unexpected errors', async () => {
    const failure = new Error('database');
    vi.mocked(loadIofExportSnapshot).mockRejectedValue(failure);
    const db = database();
    await run(db, uploader());
    expect(report).toHaveBeenCalledExactlyOnceWith(failure);
    expect(db.row).toMatchObject({ lastErrorCode: 'INTERNAL', lastErrorDetail: null });
  });

  it('checks often around the event and ends a month later', () => {
    const inDays = (days: number) => new Date(now.getTime() + days * 86_400_000);
    const minutes = (date: Date) => {
      const next = nextRunAfterSuccess(date, now);
      return next === null ? null : (next.getTime() - now.getTime()) / 60_000;
    };
    expect(minutes(now)).toBe(0.25);
    expect(minutes(inDays(5))).toBe(10);
    expect(minutes(inDays(-5))).toBe(10);
    expect(minutes(inDays(-31))).toBeNull();
    expect(nextRunAfterFailure(50, now).getTime() - now.getTime()).toBe(900_000);
  });
});
