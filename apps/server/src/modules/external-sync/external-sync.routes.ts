import type { Context } from 'hono';
import { SyncPlanError } from '@repo/event-core';

import { ConflictError, ValidationError } from '../../exceptions/index.js';
import { createRouter } from '../../lib/create-app.js';
import { requireJwtAuth } from '../../middlewares/require-jwt.js';
import type { AppBindings } from '../../types/index.js';
import { isAuthzError } from '../../utils/authz.js';
import logger from '../../utils/logger.js';
import { error, success } from '../../utils/responseApi.js';
import { publishUpdatedCompetitorsById } from '../competitor/competitor-change.service.js';
import { ExternalImportError } from '../event/event.import.service.js';
import {
  applyExternalSync,
  listExternalSyncRuns,
  previewExternalSync,
  SyncPlanChangedError,
} from './external-sync.service.js';
import { OrisResponseError } from './oris.provider.js';

type Status = 401 | 403 | 404 | 409 | 422 | 502 | 504;

function failure(c: Context<AppBindings>, cause: unknown, eventId: string) {
  if (isAuthzError(cause)) {
    const status = ([401, 403, 404] as Status[]).includes(cause.statusCode as Status)
      ? (cause.statusCode as Status)
      : 403;
    return c.json(error(cause.message, status), status);
  }
  if (cause instanceof SyncPlanChangedError) {
    return c.json(
      { ...error(cause.message, 409, 'PLAN_CHANGED'), results: { data: cause.preview } },
      409,
    );
  }
  if (cause instanceof ValidationError) return c.json(error(cause.message, 422), 422);
  // DATA_SOURCE_MISMATCH: ORIS is not the event's data source (ADR 0022).
  if (cause instanceof ConflictError) {
    return c.json(error(cause.message, 409, cause.errorCode), 409);
  }
  if (cause instanceof SyncPlanError) {
    if (cause.code === 'UNKNOWN_RESOLUTION') {
      return c.json(error(cause.message, 422, cause.code), 422);
    }
    if (cause.code === 'DUPLICATE_LOCAL_ID') {
      return c.json(error(cause.message, 409, cause.code), 409);
    }
    // Invalid provider data (duplicate or empty ids): nothing is planned.
    return c.json(error(cause.message, 502, cause.code), 502);
  }
  if (cause instanceof OrisResponseError || cause instanceof ExternalImportError) {
    const timeout = cause instanceof ExternalImportError && cause.statusCode === 504;
    logger.warn('ORIS synchronization could not read the provider', {
      eventId,
      error: cause.message,
    });
    return c.json(
      error(
        'ORIS is unavailable or returned an invalid response. Nothing was changed.',
        timeout ? 504 : 502,
      ),
      timeout ? 504 : 502,
    );
  }
  throw cause;
}

async function readJson(c: Context<AppBindings>): Promise<{ body: unknown } | null> {
  try {
    return { body: await c.req.json() };
  } catch {
    return null;
  }
}

const router = createRouter();
router.use('*', requireJwtAuth);

router.post('/events/:eventId/preview', async (c) => {
  const json = await readJson(c);
  if (!json) return c.json(error('Invalid JSON body', 400), 400);
  const eventId = c.req.param('eventId');
  try {
    const data = await previewExternalSync(
      c.get('prisma'),
      c.get('authContext'),
      eventId,
      json.body,
    );
    return c.json(success('Synchronization preview', { data }), 200);
  } catch (cause) {
    return failure(c, cause, eventId);
  }
});

router.post('/events/:eventId/apply', async (c) => {
  const json = await readJson(c);
  if (!json) return c.json(error('Invalid JSON body', 400), 400);
  const eventId = c.req.param('eventId');
  try {
    const data = await applyExternalSync(c.get('prisma'), c.get('authContext'), eventId, json.body);
    if (data.touchedCompetitorIds.length > 0) {
      void publishUpdatedCompetitorsById(
        eventId,
        data.touchedCompetitorIds,
        (competitorId, cause) =>
          logger.warn('Publishing competitor update after ORIS synchronization failed', {
            eventId,
            competitorId,
            error: cause instanceof Error ? cause.message : String(cause),
          }),
      );
    }
    logger.info('ORIS synchronization applied', {
      eventId,
      runId: data.runId,
      summary: data.summary,
    });
    return c.json(success('Synchronization applied', { data }), 200);
  } catch (cause) {
    return failure(c, cause, eventId);
  }
});

router.get('/events/:eventId/runs', async (c) => {
  const eventId = c.req.param('eventId');
  try {
    const data = await listExternalSyncRuns(c.get('prisma'), c.get('authContext'), eventId);
    return c.json(success('Synchronization runs', { data }), 200);
  } catch (cause) {
    return failure(c, cause, eventId);
  }
});

export default router;
