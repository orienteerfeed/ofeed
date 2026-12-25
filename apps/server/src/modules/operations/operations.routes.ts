import type { Context } from 'hono';
import { issueOfflineGrantBodySchema, submitOperationCommandsBodySchema } from '@repo/shared';
import { createRouter } from '../../lib/create-app.js';
import { requireJwtAuth } from '../../middlewares/require-jwt.js';
import type { AppBindings } from '../../types/index.js';
import { isAuthzError } from '../../utils/authz.js';
import logger from '../../utils/logger.js';
import { error, success, validation } from '../../utils/responseApi.js';
import { publishCompetitorResultChanges } from '../competitor/competitor-change.service.js';
import { notifyWinnerChanges } from '../event/event.winner-cache.service.js';
import {
  ingestCommands,
  issueOfflineGrant,
  listChanges,
  MAX_CHANGES_PER_PAGE,
  revokeOfflineGrant,
} from './operations.service.js';
import { listCashdeskSessions } from './cashdesk.service.js';
import {
  OFFICE_SEARCH_MAX_LIMIT,
  OFFICE_SEARCH_MIN_QUERY,
  searchOffice,
} from './office.service.js';
import {
  getReadoutReceipt,
  listReadouts,
  READOUT_STATUSES,
  type ReadoutStatusFilter,
} from './readouts.service.js';

type Status = 401 | 403 | 404 | 410 | 413;

function authzResponse(c: Context<AppBindings>, cause: unknown) {
  if (isAuthzError(cause)) {
    const allowed: Status[] = [401, 403, 404, 410, 413];
    const status = (
      allowed.includes(cause.statusCode as Status) ? cause.statusCode : 403
    ) as Status;
    return c.json(error(cause.message, status), status);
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

router.post('/events/:eventId/commands', async (c) => {
  const json = await readJson(c);
  if (!json) return c.json(error('Invalid JSON body', 400), 400);
  const parsed = submitOperationCommandsBodySchema.safeParse(json.body);
  if (!parsed.success) return c.json(validation(parsed.error.flatten()), 422);
  const eventId = c.req.param('eventId');
  try {
    const result = await ingestCommands(
      c.get('prisma'),
      c.get('authContext'),
      eventId,
      parsed.data.commands,
    );
    // Live projections (QuickEvent/MeOS protocol, subscriptions) are refreshed after commit.
    if (result.touchedCompetitorIds.length > 0) {
      // Competitors and their class result lists; readouts change statuses and splits.
      void publishCompetitorResultChanges(eventId, result.touchedCompetitorIds, (id, cause) =>
        logger.warn('Publishing competitor update after offline command failed', {
          eventId,
          id,
          error: cause instanceof Error ? cause.message : String(cause),
        }),
      )
        .then(() => notifyWinnerChanges(eventId))
        .catch((cause: unknown) =>
          logger.warn('Winner notification after offline command failed', {
            eventId,
            error: cause instanceof Error ? cause.message : String(cause),
          }),
        );
    }
    return c.json(
      success('Commands processed', {
        data: {
          outcomes: result.outcomes,
          serverSequence: result.serverSequence,
          authorityEpoch: result.authorityEpoch,
          dataEpoch: result.dataEpoch,
        },
      }),
      200,
    );
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.get('/events/:eventId/changes', async (c) => {
  const after = Number(c.req.query('after') ?? '0');
  const limit = Number(c.req.query('limit') ?? '200');
  const rawEpoch = c.req.query('dataEpoch');
  const dataEpoch = rawEpoch === undefined ? undefined : Number(rawEpoch);
  if (
    !Number.isSafeInteger(after) ||
    after < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    (dataEpoch !== undefined && (!Number.isSafeInteger(dataEpoch) || dataEpoch < 1))
  ) {
    return c.json(error('after must be ≥ 0, limit ≥ 1 and dataEpoch ≥ 1', 422), 422);
  }
  try {
    const data = await listChanges(
      c.get('prisma'),
      c.get('authContext'),
      c.req.param('eventId'),
      after,
      Math.min(limit, MAX_CHANGES_PER_PAGE),
      dataEpoch,
    );
    return c.json(success('Changes', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.get('/events/:eventId/readouts', async (c) => {
  const limit = Number(c.req.query('limit') ?? '50');
  const status = c.req.query('status');
  if (!Number.isSafeInteger(limit) || limit < 1) {
    return c.json(error('limit must be ≥ 1', 422), 422);
  }
  if (status !== undefined && !READOUT_STATUSES.includes(status as ReadoutStatusFilter)) {
    return c.json(error(`status must be one of ${READOUT_STATUSES.join(', ')}`, 422), 422);
  }
  try {
    const data = await listReadouts(c.get('prisma'), c.get('authContext'), c.req.param('eventId'), {
      limit,
      status: status as ReadoutStatusFilter | undefined,
    });
    return c.json(success('Readouts', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.get('/events/:eventId/readouts/:readoutId/receipt', async (c) => {
  try {
    const data = await getReadoutReceipt(
      c.get('prisma'),
      c.get('authContext'),
      c.req.param('eventId'),
      c.req.param('readoutId'),
    );
    return c.json(success('Readout receipt', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.get('/events/:eventId/cashdesk-sessions', async (c) => {
  try {
    const data = await listCashdeskSessions(
      c.get('prisma'),
      c.get('authContext'),
      c.req.param('eventId'),
    );
    return c.json(success('Cashdesk sessions', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.get('/events/:eventId/office/search', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const limit = Number(c.req.query('limit') ?? '20');
  if (q.length < OFFICE_SEARCH_MIN_QUERY || q.length > 100) {
    return c.json(error(`q must have ${OFFICE_SEARCH_MIN_QUERY}–100 characters`, 422), 422);
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > OFFICE_SEARCH_MAX_LIMIT) {
    return c.json(error(`limit must be 1–${OFFICE_SEARCH_MAX_LIMIT}`, 422), 422);
  }
  try {
    const data = await searchOffice(c.get('prisma'), c.get('authContext'), c.req.param('eventId'), {
      q,
      limit,
    });
    return c.json(success('Race office search', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.post('/events/:eventId/offline-grants', async (c) => {
  const json = await readJson(c);
  if (!json) return c.json(error('Invalid JSON body', 400), 400);
  const parsed = issueOfflineGrantBodySchema.safeParse(json.body);
  if (!parsed.success) return c.json(validation(parsed.error.flatten()), 422);
  try {
    const data = await issueOfflineGrant(
      c.get('prisma'),
      c.get('authContext'),
      c.req.param('eventId'),
      parsed.data,
    );
    return c.json(success('Offline grant issued', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

router.delete('/events/:eventId/offline-grants/:grantId', async (c) => {
  try {
    const data = await revokeOfflineGrant(
      c.get('prisma'),
      c.get('authContext'),
      c.req.param('eventId'),
      c.req.param('grantId'),
    );
    return c.json(success('Offline grant revoked', { data }), 200);
  } catch (cause) {
    return authzResponse(c, cause);
  }
});

export default router;
