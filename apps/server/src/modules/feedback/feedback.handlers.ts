import type { Context } from 'hono';

import env from '../../config/env.js';
import { getErrorDetails, logEndpoint } from '../../lib/http/endpoint-logger.js';
import type { AppBindings } from '../../types/index.js';
import { error, success, validation } from '../../utils/responseApi.js';
import type { createRouter } from '../../lib/create-app.js';

import { deliverToDiscord } from './feedback.discord.js';
import { createFeedbackRateLimiter } from './feedback.ratelimit.js';
import { createRoadmapService } from './feedback.roadmap.js';
import {
  checkAttachments,
  collectFiles,
  parseSubmissionFields,
  readTurnstileToken,
} from './feedback.service.js';
import { verifyTurnstile } from './feedback.turnstile.js';

export const feedbackRateLimiter = createFeedbackRateLimiter({
  hourly: () => env.FEEDBACK_RATE_LIMIT_HOURLY,
  daily: () => env.FEEDBACK_RATE_LIMIT_DAILY,
});

export const roadmapService = createRoadmapService({
  owner: () => env.GITHUB_ROADMAP_OWNER,
  repo: () => env.GITHUB_ROADMAP_REPO,
  token: () => env.GITHUB_ROADMAP_TOKEN,
});

type Router = ReturnType<typeof createRouter>;

/** Same client-IP precedence as the global rate limiter in lib/create-app.ts. */
export function clientIp(c: Context<AppBindings>): string | null {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;
  const direct = c.req.header('cf-connecting-ip') ?? c.req.header('x-real-ip');
  return direct?.trim() || null;
}

export async function submitFeedback(c: Context<AppBindings>) {
  const webhookUrl = env.DISCORD_FEEDBACK_WEBHOOK_URL;
  const turnstileSecret = env.TURNSTILE_SECRET_KEY;
  if (!webhookUrl || !turnstileSecret) {
    logEndpoint(c, 'warn', 'Feedback endpoint is not configured', { outcome: 'unconfigured' });
    return c.json(error('Feedback is not available', 503, 'feedback_unavailable'), 503);
  }

  const ip = clientIp(c);

  // 1. Rate limit
  const decision = feedbackRateLimiter.consume(ip ?? 'unknown');
  if (decision.allowed === false) {
    c.header('Retry-After', String(decision.retryAfterSeconds));
    logEndpoint(c, 'warn', 'Feedback rate limited', { outcome: 'rate_limited' });
    return c.json(error('Too many submissions, try again later', 429, 'rate_limited'), 429);
  }

  let form: FormData;
  try {
    form = await c.req.raw.formData();
  } catch {
    return c.json(error('Malformed multipart/form-data body', 400, 'malformed_body'), 400);
  }

  // 2. Turnstile
  const turnstile = await verifyTurnstile({
    secret: turnstileSecret,
    token: readTurnstileToken(form),
    remoteIp: ip,
  });
  if (turnstile.ok === false) {
    logEndpoint(c, 'warn', 'Feedback Turnstile check failed', {
      outcome: `turnstile_${turnstile.reason}`,
      errorCodes: turnstile.errorCodes,
    });
    if (turnstile.reason === 'unavailable') {
      return c.json(error('Verification service unavailable', 503, 'turnstile_unavailable'), 503);
    }
    return c.json(error('Verification failed', 403, 'turnstile_failed'), 403);
  }

  // 3. Schema validation
  const parsed = parseSubmissionFields(form);
  if (parsed.ok === false) {
    return c.json(validation(parsed.errors, 400), 400);
  }
  const files = collectFiles(form);
  if (files === null) {
    return c.json(
      validation([{ msg: 'Must be a file', param: 'files', location: 'all' }], 400),
      400,
    );
  }

  // 4. File sniffing
  const checked = await checkAttachments(files);
  if (checked.ok === false) {
    logEndpoint(c, 'warn', 'Feedback attachments rejected', {
      outcome: 'attachments_rejected',
      status: checked.status,
      fileCount: files.length,
    });
    return c.json(
      error(checked.message, checked.status, checked.status === 413 ? 'too_large' : 'bad_type'),
      checked.status,
    );
  }

  // 5. Discord delivery
  const delivery = await deliverToDiscord({
    webhookUrl,
    submission: parsed.submission,
    attachments: checked.attachments,
  });
  const fileSizes = checked.attachments.map((a) => a.bytes.length);
  if (delivery.ok === false) {
    logEndpoint(c, 'error', 'Feedback delivery failed', {
      outcome: `discord_${delivery.reason}`,
      discordStatus: delivery.status,
      fileCount: fileSizes.length,
      fileSizes,
    });
    return c.json(
      error('Could not deliver your message, please retry', 502, 'delivery_failed'),
      502,
    );
  }

  logEndpoint(c, 'info', 'Feedback delivered', {
    outcome: 'delivered',
    type: parsed.submission.type,
    fileCount: fileSizes.length,
    fileSizes,
  });
  return c.json(success('Feedback delivered', {}, 201), 201);
}

export async function getRoadmap(c: Context<AppBindings>) {
  try {
    const roadmap = await roadmapService.getRoadmap();
    return c.json(success('OK', { data: roadmap }, 200), 200);
  } catch (err) {
    logEndpoint(c, 'error', 'Roadmap failed unexpectedly', getErrorDetails(err));
    return c.json(error('Failed to load roadmap', 500), 500);
  }
}

export function registerFeedbackRoutes(router: Router) {
  router.post('/', submitFeedback);
}

export function registerRoadmapRoutes(router: Router) {
  router.get('/', getRoadmap);
}
