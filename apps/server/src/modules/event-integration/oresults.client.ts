import { pipeline } from 'node:stream/promises';
import { createDeflate } from 'node:zlib';
import { Readable } from 'node:stream';

import type { EventIntegrationErrorCode } from '@repo/shared';

/**
 * OResults upload API: `POST /start-lists` and `POST /results` with the
 * multipart fields `apiKey` and `file` (IOF XML 3.0, zlib compressed).
 * https://docs.oresults.eu/developers/public-api/ and the official client
 * https://github.com/oresults/oresults-connector. The address is fixed: the
 * API key must never go anywhere else.
 */
const ORESULTS_API_URL = 'https://api.oresults.eu';
const PATHS = { 'start-list': '/start-lists', 'result-list': '/results' } as const;
const TIMEOUT_MS = 30_000;
const DETAIL_MAX = 200;

export type LiveResultsDocument = keyof typeof PATHS;

export interface LiveResultsUpload {
  document: LiveResultsDocument;
  apiKey: string;
  /** UTF-8 XML. */
  chunks: Iterable<string>;
}

export type LiveResultsUploader = (upload: LiveResultsUpload) => Promise<void>;

export class LiveResultsUploadError extends Error {
  constructor(
    readonly code: EventIntegrationErrorCode,
    /** Safe to show to the organizer: no API key, no markup, shortened. */
    readonly detail: string,
  ) {
    super(`Live results upload failed (${code}): ${detail}`);
    this.name = 'LiveResultsUploadError';
  }
}

async function compress(chunks: Iterable<string>): Promise<Uint8Array<ArrayBuffer>> {
  const parts: Buffer[] = [];
  await pipeline(Readable.from(chunks), createDeflate(), async (source: AsyncIterable<Buffer>) => {
    for await (const part of source) parts.push(part);
  });
  return new Uint8Array(Buffer.concat(parts));
}

function errorDetail(status: number, body: string, apiKey: string): string {
  const text = body
    .split(apiKey)
    .join('***')
    .replace(/<[^>]*>/g, ' ')
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim()
    .slice(0, DETAIL_MAX);
  return text ? `HTTP ${status}: ${text}` : `HTTP ${status}`;
}

export async function uploadToOResults(
  { document, apiKey, chunks }: LiveResultsUpload,
  request: typeof fetch = fetch,
): Promise<void> {
  const form = new FormData();
  form.set('apiKey', apiKey);
  form.set('file', new Blob([await compress(chunks)]), `${document}.xml`);

  let response: Response;
  let body: string;
  try {
    response = await request(`${ORESULTS_API_URL}${PATHS[document]}`, {
      method: 'POST',
      body: form,
      // A redirect would repeat the API key at another address.
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    body = await response.text();
  } catch (error) {
    throw new LiveResultsUploadError(
      'UNAVAILABLE',
      error instanceof Error && error.name === 'TimeoutError' ? 'Timeout' : 'Network error',
    );
  }
  if (response.ok) return;
  const temporary = response.status >= 500 || response.status === 408 || response.status === 429;
  throw new LiveResultsUploadError(
    temporary ? 'UNAVAILABLE' : 'REJECTED',
    errorDetail(response.status, body, apiKey),
  );
}
