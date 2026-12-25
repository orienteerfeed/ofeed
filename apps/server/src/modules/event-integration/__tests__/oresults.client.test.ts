import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';

import { LiveResultsUploadError, uploadToOResults } from '../oresults.client.js';

const upload = (document: 'start-list' | 'result-list' = 'result-list') => ({
  document,
  apiKey: 'test-api-key',
  chunks: ['<ResultList>', 'Žluťoučký', '</ResultList>'],
});
const respond = (status: number, body = '') =>
  vi.fn<typeof fetch>(async () => new Response(body, { status }));

describe('OResults client', () => {
  it.each([
    ['start-list', 'https://api.oresults.eu/start-lists'],
    ['result-list', 'https://api.oresults.eu/results'],
  ] as const)('sends the %s as a compressed multipart file', async (document, url) => {
    const request = respond(200);
    await uploadToOResults(upload(document), request);
    expect(request).toHaveBeenCalledOnce();
    const [target, init] = request.mock.calls[0];
    expect(target).toBe(url);
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    const form = init?.body as FormData;
    expect([...form.keys()]).toEqual(['apiKey', 'file']);
    expect(form.get('apiKey')).toBe('test-api-key');
    const file = Buffer.from(await (form.get('file') as File).arrayBuffer());
    expect(inflateSync(file).toString('utf8')).toBe('<ResultList>Žluťoučký</ResultList>');
  });

  it.each([
    [400, 'REJECTED'],
    [401, 'REJECTED'],
    [429, 'UNAVAILABLE'],
    [503, 'UNAVAILABLE'],
  ] as const)('reports status %i as %s', async (status, code) => {
    await expect(uploadToOResults(upload(), respond(status, 'why'))).rejects.toMatchObject({
      code,
      detail: `HTTP ${status}: why`,
    });
  });

  it('keeps the API key and markup out of the error', async () => {
    const error = await uploadToOResults(
      upload(),
      respond(400, `<p>Invalid\nkey test-api-key</p>${'x'.repeat(1000)}`),
    ).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(LiveResultsUploadError);
    const { detail, message } = error as LiveResultsUploadError;
    expect(detail.startsWith('HTTP 400: Invalid key ***')).toBe(true);
    expect(message).not.toContain('test-api-key');
    expect(detail.length).toBeLessThan(255);
  });

  it('reports an unreachable service', async () => {
    const request = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(uploadToOResults(upload(), request)).rejects.toMatchObject({
      code: 'UNAVAILABLE',
      detail: 'Network error',
    });
  });
});
