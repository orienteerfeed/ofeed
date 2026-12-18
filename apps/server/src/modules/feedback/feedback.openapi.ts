import { FEEDBACK_ATTACHMENT_TYPES, FEEDBACK_LIMITS, FEEDBACK_TYPES } from '@repo/shared';

import { multipartBody, okJson } from '../../config/openapi.helpers.js';
import type { OpenApiPathItem } from '../../config/openapi.types.js';
import { API_DEFAULTS } from '../../constants/index.js';

export const FEEDBACK_OPENAPI = {
  tag: 'Feedback',
  basePath: `${API_DEFAULTS.BASE_PATH}/feedback`,
} as const;

export const ROADMAP_OPENAPI = {
  tag: 'Feedback',
  basePath: `${API_DEFAULTS.BASE_PATH}/roadmap`,
} as const;

export const FEEDBACK_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [FEEDBACK_OPENAPI.basePath]: {
    post: {
      tags: [FEEDBACK_OPENAPI.tag],
      operationId: 'submitFeedback',
      summary: 'Send feedback to the team',
      description:
        `Public. Order: rate limit, Turnstile, field validation, file sniffing, Discord delivery. ` +
        `At most ${FEEDBACK_LIMITS.maxFiles} files, ${FEEDBACK_LIMITS.maxFileBytes} bytes each, ` +
        `${FEEDBACK_LIMITS.maxTotalBytes} bytes in total. File types are detected by magic bytes ` +
        `(${FEEDBACK_ATTACHMENT_TYPES.join(', ')}); client MIME type and extension are ignored. ` +
        `Nothing is stored. 503 while Discord or Turnstile is not configured.`,
      security: [],
      requestBody: multipartBody({
        type: 'object',
        required: ['type', 'title', 'message', 'email', 'consent', 'turnstileToken'],
        properties: {
          type: { type: 'string', enum: [...FEEDBACK_TYPES] },
          title: {
            type: 'string',
            minLength: FEEDBACK_LIMITS.titleMin,
            maxLength: FEEDBACK_LIMITS.titleMax,
          },
          message: {
            type: 'string',
            minLength: FEEDBACK_LIMITS.messageMin,
            maxLength: FEEDBACK_LIMITS.messageMax,
          },
          email: { type: 'string', format: 'email', maxLength: FEEDBACK_LIMITS.emailMax },
          consent: { type: 'string', enum: ['true'] },
          technicalData: { type: 'string', description: 'JSON object, optional (opt-in)' },
          turnstileToken: {
            type: 'string',
            maxLength: 2048,
            description: 'Turnstile token; `cf-turnstile-response` is also accepted',
          },
          files: {
            type: 'array',
            maxItems: FEEDBACK_LIMITS.maxFiles,
            items: { type: 'string', format: 'binary' },
          },
        },
      }),
      responses: {
        201: okJson('Delivered'),
        400: okJson('Validation failed (field errors)'),
        403: okJson('Turnstile verification failed'),
        413: okJson('File or body too large'),
        415: okJson('Disallowed file type'),
        429: okJson('Rate limit exceeded; see Retry-After'),
        502: okJson('Discord delivery failed; retry'),
        503: okJson('Not configured, or Turnstile unreachable'),
      },
    },
  },
  [ROADMAP_OPENAPI.basePath]: {
    get: {
      tags: [ROADMAP_OPENAPI.tag],
      operationId: 'getRoadmap',
      summary: 'Public roadmap (GitHub milestones)',
      description:
        'Cached 15 minutes in memory. On upstream failure serves the last copy with `stale: true`, or an empty list with `stale: true`. Payload is results.data (roadmapResponseSchema).',
      security: [],
      responses: { 200: okJson('Roadmap'), 500: okJson('Unexpected error') },
    },
  },
};
