import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FeedbackSubmitError,
  buildFeedbackFormData,
  fetchRoadmap,
  parseFieldErrors,
  submitFeedback,
} from '@/lib/feedback/api';
import {
  TURNSTILE_SCRIPT_URL,
  loadTurnstile,
  resetTurnstileLoader,
} from '@/lib/feedback/turnstile';

const submission = {
  type: 'bug' as const,
  title: 'A title',
  message: 'A long enough message',
  email: 'a@b.cz',
  consent: true as const,
  technicalData: { route: 'events' as const, locale: 'cs' },
};

const fetchMock = vi.fn();
beforeEach(() => vi.stubGlobal('fetch', fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe('buildFeedbackFormData', () => {
  it('uses the multipart field contract', () => {
    const files = [
      new File(['a'], 'a.png', { type: 'image/png' }),
      new File(['b'], 'b.txt', { type: 'text/plain' }),
    ];
    const body = buildFeedbackFormData({
      submission,
      files,
      turnstileToken: 'tok',
    });
    expect(body.get('type')).toBe('bug');
    expect(body.get('title')).toBe('A title');
    expect(body.get('consent')).toBe('true');
    expect(body.get('cf-turnstile-response')).toBe('tok');
    expect(JSON.parse(String(body.get('technicalData')))).toEqual({
      route: 'events' as const,
      locale: 'cs',
    });
    expect(body.getAll('files')).toHaveLength(2);
  });

  it('omits technicalData when not opted in', () => {
    const body = buildFeedbackFormData({
      submission: { ...submission, technicalData: undefined },
      files: [],
      turnstileToken: 't',
    });
    expect(body.has('technicalData')).toBe(false);
  });
});

describe('submitFeedback', () => {
  const payload = { submission, files: [], turnstileToken: 't' };

  it('posts multipart without an Authorization header', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 201 }));
    await submitFeedback(payload);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/rest\/v1\/feedback$/);
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect(init.headers).toBeUndefined();
    expect(init.referrerPolicy).toBe('no-referrer');
  });

  it.each([
    [400, 'validation'],
    [422, 'validation'],
    [403, 'turnstile'],
    [413, 'tooLarge'],
    [415, 'unsupportedType'],
    [429, 'rateLimited'],
    [502, 'unavailable'],
    [503, 'unavailable'],
    [500, 'unknown'],
  ])('maps status %i to %s', async (status, kind) => {
    fetchMock.mockResolvedValue(new Response('{}', { status }));
    await expect(submitFeedback(payload)).rejects.toMatchObject({
      name: 'FeedbackSubmitError',
      kind,
      status,
    });
  });

  it('parses field errors of a 400', async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ errors: [{ param: 'title', msg: 'Too short' }] }),
        { status: 400 }
      )
    );
    await expect(submitFeedback(payload)).rejects.toMatchObject({
      fieldErrors: { title: 'Too short' },
    });
  });

  it('survives an unparsable error body', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 400 }));
    await expect(submitFeedback(payload)).rejects.toMatchObject({
      kind: 'validation',
      fieldErrors: {},
    });
  });

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('offline'));
    const error = await submitFeedback(payload).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FeedbackSubmitError);
    expect(error).toMatchObject({ kind: 'network', status: null });
  });
});

describe('parseFieldErrors', () => {
  it('accepts arrays, maps and nested results', () => {
    expect(
      parseFieldErrors({ errors: [{ path: 'email', message: 'bad' }] })
    ).toEqual({ email: 'bad' });
    expect(parseFieldErrors({ errors: { consent: 'required' } })).toEqual({
      consent: 'required',
    });
    expect(
      parseFieldErrors({ results: { errors: [{ field: 'files', msg: 'x' }] } })
    ).toEqual({ files: 'x' });
    expect(
      parseFieldErrors({ errors: [{ param: 'nope', msg: 'x' }, 7] })
    ).toEqual({});
    expect(parseFieldErrors(null)).toEqual({});
  });
});

describe('fetchRoadmap', () => {
  const data = {
    milestones: [],
    fetchedAt: '2026-12-05T10:00:00.000Z',
    stale: false,
  };

  it('unwraps results.data and validates the contract', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ results: { data } }), { status: 200 })
    );
    await expect(fetchRoadmap(new AbortController().signal)).resolves.toEqual(
      data
    );
  });

  it('rejects an HTTP error and a malformed body', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(fetchRoadmap()).rejects.toThrow('status 500');
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ results: { data: { nope: 1 } } }), {
        status: 200,
      })
    );
    await expect(fetchRoadmap()).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(new Response('x', { status: 200 }));
    await expect(fetchRoadmap()).rejects.toThrow();
  });
});

describe('loadTurnstile', () => {
  afterEach(() => {
    delete window.turnstile;
    resetTurnstileLoader();
    document.head.querySelectorAll('script').forEach(s => s.remove());
    vi.useRealTimers();
  });

  const api = { render: vi.fn(), reset: vi.fn(), remove: vi.fn() };

  it('returns an already loaded API', async () => {
    window.turnstile = api;
    await expect(loadTurnstile()).resolves.toBe(api);
  });

  it('injects the explicit-render script once and resolves on load', async () => {
    const first = loadTurnstile();
    const second = loadTurnstile();
    const scripts = document.head.querySelectorAll('script');
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.src).toBe(TURNSTILE_SCRIPT_URL);
    window.turnstile = api;
    scripts[0]?.dispatchEvent(new Event('load'));
    await expect(first).resolves.toBe(api);
    await expect(second).resolves.toBe(api);
  });

  it('rejects on script error and allows a retry', async () => {
    const attempt = loadTurnstile();
    document.head.querySelector('script')?.dispatchEvent(new Event('error'));
    await expect(attempt).rejects.toThrow('failed to load');
    expect(document.head.querySelectorAll('script')).toHaveLength(0);
    const retry = loadTurnstile();
    expect(document.head.querySelectorAll('script')).toHaveLength(1);
    document.head.querySelector('script')?.dispatchEvent(new Event('error'));
    await expect(retry).rejects.toThrow();
  });

  it('rejects when the API is missing after load', async () => {
    const attempt = loadTurnstile();
    document.head.querySelector('script')?.dispatchEvent(new Event('load'));
    await expect(attempt).rejects.toThrow('missing');
  });

  it('times out', async () => {
    vi.useFakeTimers();
    const attempt = loadTurnstile(50);
    const assertion = expect(attempt).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(60);
    await assertion;
  });
});
