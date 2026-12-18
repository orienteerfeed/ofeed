import { bodyLimit } from 'hono/body-limit';
import { FEEDBACK_LIMITS } from '@repo/shared';

import { createRouter } from '../../lib/create-app.js';
import { error } from '../../utils/responseApi.js';

import { registerFeedbackRoutes, registerRoadmapRoutes } from './feedback.handlers.js';

/** Per-route cap: files + room for text fields and multipart framing. */
export const FEEDBACK_BODY_LIMIT_BYTES = FEEDBACK_LIMITS.maxTotalBytes + 256 * 1024;

export const feedbackRouter = createRouter();
feedbackRouter.use(
  '*',
  bodyLimit({
    maxSize: FEEDBACK_BODY_LIMIT_BYTES,
    onError: (c) => c.json(error('Payload too large', 413, 'too_large'), 413),
  }),
);
registerFeedbackRoutes(feedbackRouter);

export const roadmapRouter = createRouter();
registerRoadmapRoutes(roadmapRouter);
