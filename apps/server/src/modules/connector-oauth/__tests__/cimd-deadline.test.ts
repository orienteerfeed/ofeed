import { EventEmitter } from 'node:events';
import type { LookupAddress } from 'node:dns';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A hostile metadata host that drips one byte just before every socket idle
 * timeout must still be cut off by the total deadline.
 */
const fakeRequests: Array<{ destroyed: boolean }> = [];

vi.mock('node:https', () => ({
  request: (_options: unknown, onResponse: (res: EventEmitter) => void) => {
    const req = Object.assign(new EventEmitter(), {
      destroyed: false,
      end: () => {
        const res = Object.assign(new EventEmitter(), {
          statusCode: 200,
          headers: { 'content-type': 'application/json' },
          resume: () => undefined,
        });
        onResponse(res);
        const drip = setInterval(() => {
          if (req.destroyed) clearInterval(drip);
          else res.emit('data', Buffer.from(' '));
        }, 500);
      },
      destroy: () => {
        req.destroyed = true;
      },
    });
    fakeRequests.push(req);
    return req;
  },
}));

const { fetchClientMetadataDocument } = await import('../cimd.fetcher.js');

const publicLookup = (
  _host: string,
  _options: unknown,
  callback: (error: Error | null, result: LookupAddress[]) => void,
) => callback(null, [{ address: '93.184.216.34', family: 4 }]);

describe('CIMD fetch deadline', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fakeRequests.length = 0;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('aborts a slow-drip response at the total deadline', async () => {
    const pending = fetchClientMetadataDocument('https://client.example/meta.json', {
      lookup: publicLookup as never,
      timeoutMs: 3000,
    });
    const assertion = expect(pending).rejects.toMatchObject({ code: 'timeout' });
    await vi.advanceTimersByTimeAsync(3100);
    await assertion;
    expect(fakeRequests[0]?.destroyed).toBe(true);
  });
});
