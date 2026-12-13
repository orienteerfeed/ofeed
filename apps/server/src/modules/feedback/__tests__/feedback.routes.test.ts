import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_LIMITS } from '@repo/shared';

const logEndpoint = vi.hoisted(() => vi.fn());
vi.mock('../../../lib/http/endpoint-logger.js', () => ({
  logEndpoint,
  getErrorDetails: () => ({}),
}));

import env from '../../../config/env.js';
import { feedbackRateLimiter } from '../feedback.handlers.js';
import { feedbackRouter, FEEDBACK_BODY_LIMIT_BYTES } from '../feedback.routes.js';

const WEBHOOK = 'https://discord.com/api/webhooks/123456/WEBHOOK-TOKEN-SHOULD-NOT-LEAK';
const SECRET = 'turnstile-secret-should-not-leak';
const TOKEN = 'turnstile-token-should-not-leak';
const EMAIL = 'reporter.private@example.org';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]);

type FetchCall = { url: string; init: RequestInit };

describe('POST /rest/v1/feedback', () => {
  const calls: FetchCall[] = [];
  let turnstileHandler: () => Response | Promise<Response>;
  let discordHandler: () => Response | Promise<Response>;
  const original = {
    webhook: env.DISCORD_FEEDBACK_WEBHOOK_URL,
    secret: env.TURNSTILE_SECRET_KEY,
  };
  const app = new Hono();
  app.route('/rest/v1/feedback', feedbackRouter as never);

  beforeEach(() => {
    calls.length = 0;
    logEndpoint.mockClear();
    feedbackRateLimiter.reset();
    env.DISCORD_FEEDBACK_WEBHOOK_URL = WEBHOOK;
    env.TURNSTILE_SECRET_KEY = SECRET;
    turnstileHandler = () => Response.json({ success: true });
    discordHandler = () => new Response(null, { status: 204 });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init: RequestInit) => {
        const href = String(url);
        calls.push({ url: href, init });
        if (href.includes('challenges.cloudflare.com')) return turnstileHandler();
        if (href.startsWith('https://discord.com/')) return discordHandler();
        throw new Error(`unexpected fetch ${href}`);
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    env.DISCORD_FEEDBACK_WEBHOOK_URL = original.webhook;
    env.TURNSTILE_SECRET_KEY = original.secret;
  });

  function form(
    overrides: Record<string, string | null> = {},
    files: { name: string; type?: string; bytes: Uint8Array }[] = [],
  ) {
    const fd = new FormData();
    const fields: Record<string, string | null> = {
      type: 'bug',
      title: 'Results page broken',
      message: 'The results page shows an empty table after refresh.',
      email: EMAIL,
      consent: 'true',
      turnstileToken: TOKEN,
      ...overrides,
    };
    for (const [key, value] of Object.entries(fields)) if (value !== null) fd.append(key, value);
    for (const f of files) {
      fd.append('files', new Blob([f.bytes as BlobPart], { type: f.type ?? 'image/png' }), f.name);
    }
    return fd;
  }

  const post = (body: FormData | string, headers: Record<string, string> = {}) =>
    app.request('http://localhost/rest/v1/feedback', { method: 'POST', body, headers });

  const discordCall = () => calls.find((c) => c.url.startsWith('https://discord.com/'));

  it('delivers to Discord with payload_json + files[n] and returns 201', async () => {
    const res = await post(form({}, [{ name: 'shot.png', bytes: PNG }]));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { error: boolean; code: number };
    expect(body).toMatchObject({ error: false, code: 201 });

    const call = discordCall();
    expect(call).toBeDefined();
    const sent = call?.init.body as FormData;
    const payload = JSON.parse(sent.get('payload_json') as string);
    expect(sent.get('files[0]')).toBeInstanceOf(File);
    expect((sent.get('files[0]') as File).name).toBe('shot.png');
    expect(payload.embeds).toHaveLength(1);
    expect(payload.embeds[0].title).toContain('Results page broken');
    expect((call?.init.headers as Record<string, string>)['user-agent']).toBe(
      'OFeedFeedback (https://ofeed.live)',
    );
  });

  it('calls Turnstile siteverify with secret, response and remoteip', async () => {
    await post(form(), { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' });
    const ts = calls[0];
    expect(ts?.url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    const params = ts?.init.body as URLSearchParams;
    expect(params.get('secret')).toBe(SECRET);
    expect(params.get('response')).toBe(TOKEN);
    expect(params.get('remoteip')).toBe('203.0.113.9');
  });

  it('neutralises mentions: allowed_mentions.parse is empty and content is never set', async () => {
    await post(
      form({
        title: '@everyone look <@&123> @here',
        message: '@everyone <@123456789012345678> please read this message',
      }),
    );
    const payload = JSON.parse(
      (discordCall()?.init.body as FormData).get('payload_json') as string,
    );
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload).not.toHaveProperty('content');
    expect(payload.embeds[0].description).toContain('@everyone');
  });

  it('truncates to Discord limits with "(truncated)"', async () => {
    const technicalData = JSON.stringify({ userAgent: 'u'.repeat(300), route: 'report' });
    await post(
      form({
        title: 'T'.repeat(FEEDBACK_LIMITS.titleMax),
        message: 'M'.repeat(FEEDBACK_LIMITS.messageMax),
        technicalData,
      }),
    );
    const payload = JSON.parse(
      (discordCall()?.init.body as FormData).get('payload_json') as string,
    );
    const embed = payload.embeds[0];
    const total =
      embed.title.length +
      embed.description.length +
      embed.fields.reduce(
        (n: number, f: { name: string; value: string }) => n + f.name.length + f.value.length,
        0,
      );
    expect(total).toBeLessThanOrEqual(6000);
    expect(embed.title.length).toBeLessThanOrEqual(256);
    for (const f of embed.fields) expect(f.value.length).toBeLessThanOrEqual(1024);
  });

  it('answers 503 and calls nothing when Discord or Turnstile is not configured', async () => {
    env.DISCORD_FEEDBACK_WEBHOOK_URL = undefined;
    expect((await post(form())).status).toBe(503);
    env.DISCORD_FEEDBACK_WEBHOOK_URL = WEBHOOK;
    env.TURNSTILE_SECRET_KEY = undefined;
    expect((await post(form())).status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  describe('Turnstile', () => {
    it('403 when siteverify rejects, and Discord is not called', async () => {
      turnstileHandler = () =>
        Response.json({ success: false, 'error-codes': ['invalid-input-response'] });
      const res = await post(form());
      expect(res.status).toBe(403);
      expect(discordCall()).toBeUndefined();
    });

    it('403 for a missing or over-long token without calling siteverify', async () => {
      expect((await post(form({ turnstileToken: null }))).status).toBe(403);
      expect((await post(form({ turnstileToken: 'x'.repeat(2049) }))).status).toBe(403);
      expect(calls).toHaveLength(0);
    });

    it('503 when siteverify is unreachable', async () => {
      turnstileHandler = () => {
        throw new Error('network down');
      };
      const res = await post(form());
      expect(res.status).toBe(503);
      expect(discordCall()).toBeUndefined();
    });

    it('accepts the widget default field name', async () => {
      const res = await post(form({ turnstileToken: null, 'cf-turnstile-response': TOKEN }));
      expect(res.status).toBe(201);
    });
  });

  describe('validation', () => {
    it('400 with field errors and no Discord call', async () => {
      const res = await post(form({ title: 'x', email: 'nope', consent: 'false' }));
      expect(res.status).toBe(400);
      const body = (await res.json()) as { errors: { param: string }[] };
      expect(body.errors.map((e) => e.param).sort()).toEqual(['consent', 'email', 'title']);
      expect(discordCall()).toBeUndefined();
    });

    it('rejects malformed technicalData and raw paths before Discord delivery', async () => {
      expect((await post(form({ technicalData: '{nope' }))).status).toBe(400);
      expect(
        (await post(form({ technicalData: JSON.stringify({ route: '/auth/reset-password/synthetic-value' }) }))).status,
      ).toBe(400);
      expect(discordCall()).toBeUndefined();
    });

    it('400 for a non-multipart body', async () => {
      const res = await post('plain', { 'content-type': 'text/plain' });
      expect(res.status).toBe(400);
    });
  });

  describe('attachments', () => {
    it.each([
      ['renamed exe', { name: 'shot.png', type: 'image/png', bytes: EXE }],
      ['svg', { name: 'a.png', bytes: new TextEncoder().encode('<svg xmlns="x"></svg>') }],
      [
        'html',
        { name: 'a.txt', type: 'text/plain', bytes: new TextEncoder().encode('<html></html>') },
      ],
      [
        'zip',
        { name: 'a.pdf', type: 'application/pdf', bytes: new Uint8Array([0x50, 0x4b, 3, 4]) },
      ],
    ])('415 for %s, client MIME and extension ignored, nothing sent', async (_label, file) => {
      const res = await post(form({}, [{ name: 'ok.png', bytes: PNG }, file]));
      expect(res.status).toBe(415);
      expect(discordCall()).toBeUndefined();
    });

    it('413 for more than the maximum number of files', async () => {
      const files = Array.from({ length: FEEDBACK_LIMITS.maxFiles + 1 }, (_, i) => ({
        name: `f${i}.png`,
        bytes: PNG,
      }));
      expect((await post(form({}, files))).status).toBe(413);
      expect(discordCall()).toBeUndefined();
    });

    it('413 for a file over the per-file limit', async () => {
      const big = new Uint8Array(FEEDBACK_LIMITS.maxFileBytes + 1);
      big.set(PNG);
      expect((await post(form({}, [{ name: 'big.png', bytes: big }]))).status).toBe(413);
    });

    it('413 when the total exceeds the limit although each file is allowed', async () => {
      const make = () => {
        const b = new Uint8Array(FEEDBACK_LIMITS.maxFileBytes);
        b.set(PNG);
        return b;
      };
      const files = [0, 1, 2].map((i) => ({ name: `f${i}.png`, bytes: make() }));
      expect(FEEDBACK_LIMITS.maxFileBytes * 3).toBeGreaterThan(FEEDBACK_LIMITS.maxTotalBytes);
      expect((await post(form({}, files))).status).toBe(413);
    });

    it('413 when Content-Length exceeds the per-route body limit', async () => {
      const res = await post(form(), {
        'content-length': String(FEEDBACK_BODY_LIMIT_BYTES + 1),
      });
      expect(res.status).toBe(413);
    });

    it('sanitizes filenames before forwarding', async () => {
      await post(form({}, [{ name: '../../evil\u0000.svg', bytes: PNG }]));
      const sent = discordCall()?.init.body as FormData;
      expect((sent.get('files[0]') as File).name).toBe('evil.png');
    });

    it('ignores the empty file part browsers send when nothing is selected', async () => {
      const fd = form();
      fd.append('files', new File([], ''));
      expect((await post(fd)).status).toBe(201);
    });
  });

  describe('rate limit', () => {
    it('429 with Retry-After after the hourly budget, before Turnstile is called', async () => {
      env.FEEDBACK_RATE_LIMIT_HOURLY = 5;
      for (let i = 0; i < 5; i++) {
        expect((await post(form(), { 'x-forwarded-for': '198.51.100.1' })).status).toBe(201);
      }
      calls.length = 0;
      const res = await post(form(), { 'x-forwarded-for': '198.51.100.1' });
      expect(res.status).toBe(429);
      expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(calls).toHaveLength(0);
      const other = await post(form(), { 'x-forwarded-for': '198.51.100.2' });
      expect(other.status).toBe(201);
    });
  });

  describe('Discord failure', () => {
    it('502 when Discord answers with an error', async () => {
      discordHandler = () => new Response('{"message":"nope"}', { status: 400 });
      const res = await post(form());
      expect(res.status).toBe(502);
    });

    it('502 when Discord is unreachable', async () => {
      discordHandler = () => {
        throw new Error('ECONNRESET');
      };
      expect((await post(form())).status).toBe(502);
    });
  });

  describe('secrets and personal data', () => {
    const forbidden = [
      WEBHOOK,
      'WEBHOOK-TOKEN-SHOULD-NOT-LEAK',
      SECRET,
      TOKEN,
      EMAIL,
      'empty table',
    ];

    it('never appear in logs or responses on success and failure paths', async () => {
      const responses: string[] = [];
      responses.push(await (await post(form({}, [{ name: 'a.png', bytes: PNG }]))).text());
      discordHandler = () => new Response('boom', { status: 500 });
      responses.push(await (await post(form())).text());
      turnstileHandler = () => Response.json({ success: false, 'error-codes': ['bad'] });
      responses.push(await (await post(form())).text());
      responses.push(await (await post(form({}, [{ name: 'x.png', bytes: EXE }]))).text());
      responses.push(await (await post(form({ title: 'x' }))).text());
      env.DISCORD_FEEDBACK_WEBHOOK_URL = undefined;
      responses.push(await (await post(form())).text());

      const haystack = JSON.stringify([responses, logEndpoint.mock.calls]);
      for (const secret of forbidden) expect(haystack).not.toContain(secret);
      expect(logEndpoint.mock.calls.length).toBeGreaterThan(0);
    });

    it('logs only outcome, status and file count/sizes for a failed delivery', async () => {
      discordHandler = () => new Response('x', { status: 500 });
      await post(form({}, [{ name: 'a.png', bytes: PNG }]));
      const entry = logEndpoint.mock.calls.find((c) => c[2] === 'Feedback delivery failed');
      expect(entry?.[3]).toEqual({
        outcome: 'discord_rejected',
        discordStatus: 500,
        fileCount: 1,
        fileSizes: [PNG.length],
      });
    });
  });
});
