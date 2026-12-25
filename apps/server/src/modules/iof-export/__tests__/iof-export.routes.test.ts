import { Hono } from 'hono';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppBindings } from '../../../types/index.js';
import { AuthzError } from '../../../utils/authz.js';
import { NotFoundError } from '../../../exceptions/index.js';

vi.mock('../iof-export.service.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../iof-export.service.js')>();
  return { ...original, exportIofDocument: vi.fn() };
});
import { exportIofDocument } from '../iof-export.service.js';
import router from '../iof-export.routes.js';

beforeEach(() => vi.resetAllMocks());

describe('IOF XML export route', () => {
  const app = () => new Hono<AppBindings>().route('/', router);

  it('streams a private XML attachment', async () => {
    vi.mocked(exportIofDocument).mockResolvedValue({
      filename: 'chc-2026-result-list.xml',
      chunks: ['<?xml version="1.0" encoding="UTF-8"?>\n', '<ResultList/>\n'],
    });
    const response = await app().request('/race/exports/iof/result-list.xml');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/xml; charset=utf-8');
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="chc-2026-result-list.xml"',
    );
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await response.text()).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<ResultList/>\n');
    expect(exportIofDocument).toHaveBeenCalledWith(undefined, undefined, 'race', 'result-list');
  });

  it('accepts the document name without the .xml suffix', async () => {
    vi.mocked(exportIofDocument).mockResolvedValue({
      filename: 'x-course-data.xml',
      chunks: ['<a/>'],
    });
    const response = await app().request('/race/exports/iof/course-data');
    expect(response.status).toBe(200);
    expect(exportIofDocument).toHaveBeenCalledWith(undefined, undefined, 'race', 'course-data');
  });

  it('refuses unknown documents without loading data', async () => {
    const response = await app().request('/race/exports/iof/competitors.xml');
    expect(response.status).toBe(404);
    expect(exportIofDocument).not.toHaveBeenCalled();
  });

  it.each([
    [new AuthzError('Unauthorized', 401), 401],
    [new AuthzError('Forbidden', 403), 403],
    [new NotFoundError('Event not found'), 404],
  ] as const)('preserves API errors for %s', async (cause, status) => {
    vi.mocked(exportIofDocument).mockRejectedValue(cause);
    const response = await app().request('/race/exports/iof/start-list.xml');
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ error: true, code: status });
  });
});
