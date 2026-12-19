import {
  mcpAdminClientUpdateSchema,
  mcpAdminSettingsUpdateSchema,
  mcpAdminToolUpdateSchema,
  mcpAdminUserUpdateSchema,
} from '@repo/shared';
import type { Context } from 'hono';
import { z } from 'zod';
import { HTTP_STATUS } from '../../constants/index.js';
import { NotFoundError, ValidationError } from '../../exceptions/index.js';
import { createRouter } from '../../lib/create-app.js';
import { logger } from '../../lib/logging.js';
import { getAdminUserId } from '../../middlewares/require-admin.js';
import prisma from '../../utils/context.js';
import { error as errorResponse, success as successResponse } from '../../utils/responseApi.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import {
  mcpAdminClients,
  mcpAdminOverview,
  mcpAdminTools,
  mcpAdminUserQuota,
  mcpAdminUsers,
  revokeMcpGrant,
  revokeMcpUserGrants,
  updateMcpClient,
  updateMcpSettings,
  updateMcpTool,
  updateMcpUser,
} from './mcp-admin.service.js';

/**
 * Platform-admin endpoints under /rest/v1/admin/mcp. Mounted inside the admin
 * router, so `requireAdminAccess` runs first. Connector tokens never reach
 * here: their audience is the MCP resource, which the REST auth rejects.
 */
const db = prisma as unknown as AppPrismaClient;

const userIdParam = z.coerce.number().int().positive().max(2_147_483_647);
const idParam = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/);
const toolParam = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9_]+$/);
const listQuery = z.object({
  query: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});
const overviewQuery = z.object({ days: z.coerce.number().int().min(1).max(365).default(30) });

type Handler = (c: Context, actorId: number) => Promise<unknown>;

function handle(message: string, run: Handler) {
  return async (c: Context) => {
    const actorId = getAdminUserId(c as never);
    if (!actorId) return c.json(errorResponse('Unauthorized', 401), 401);
    try {
      const data = await run(c, actorId);
      return c.json(successResponse(message, data, HTTP_STATUS.OK), HTTP_STATUS.OK);
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof ValidationError) {
        return c.json(
          errorResponse('Invalid request', HTTP_STATUS.UNPROCESSABLE_CONTENT),
          HTTP_STATUS.UNPROCESSABLE_CONTENT,
        );
      }
      if (error instanceof NotFoundError) {
        return c.json(errorResponse(error.message, HTTP_STATUS.NOT_FOUND), HTTP_STATUS.NOT_FOUND);
      }
      logger.error('MCP admin request failed', {
        requestId: c.get('requestId'),
        request: { method: c.req.method, path: c.req.path },
        error: { message: error instanceof Error ? error.message : 'unknown' },
      });
      return c.json(
        errorResponse('Internal Server Error', HTTP_STATUS.INTERNAL_SERVER_ERROR),
        HTTP_STATUS.INTERNAL_SERVER_ERROR,
      );
    }
  };
}

const body = async (c: Context) => {
  try {
    return (await c.req.json()) as unknown;
  } catch {
    throw new ValidationError('Invalid JSON');
  }
};

const router = createRouter();

router.get(
  '/overview',
  handle('MCP overview loaded', (c) =>
    mcpAdminOverview(db, overviewQuery.parse(c.req.query()).days),
  ),
);
router.get(
  '/users',
  handle('MCP users loaded', (c) => mcpAdminUsers(db, listQuery.parse(c.req.query()))),
);
router.get(
  '/users/:userId/quota',
  handle('MCP user quota loaded', (c) =>
    mcpAdminUserQuota(userIdParam.parse(c.req.param('userId'))),
  ),
);
router.patch(
  '/users/:userId',
  handle('MCP user updated', async (c, actorId) =>
    updateMcpUser(
      db,
      actorId,
      userIdParam.parse(c.req.param('userId')),
      mcpAdminUserUpdateSchema.parse(await body(c)),
    ),
  ),
);
router.post(
  '/users/:userId/revoke-grants',
  handle('MCP user grants revoked', (c, actorId) =>
    revokeMcpUserGrants(db, actorId, userIdParam.parse(c.req.param('userId'))),
  ),
);
router.post(
  '/grants/:grantId/revoke',
  handle('MCP grant revoked', (c, actorId) =>
    revokeMcpGrant(db, actorId, idParam.parse(c.req.param('grantId'))),
  ),
);
router.get(
  '/clients',
  handle('MCP clients loaded', () => mcpAdminClients(db)),
);
router.patch(
  '/clients/:clientRowId',
  handle('MCP client updated', async (c, actorId) =>
    updateMcpClient(
      db,
      actorId,
      idParam.parse(c.req.param('clientRowId')),
      mcpAdminClientUpdateSchema.parse(await body(c)),
    ),
  ),
);
router.get(
  '/tools',
  handle('MCP tools loaded', () => mcpAdminTools(db)),
);
router.patch(
  '/tools/:toolName',
  handle('MCP tool updated', async (c, actorId) =>
    updateMcpTool(
      db,
      actorId,
      toolParam.parse(c.req.param('toolName')),
      mcpAdminToolUpdateSchema.parse(await body(c)),
    ),
  ),
);
router.patch(
  '/settings',
  handle('MCP settings updated', async (c, actorId) =>
    updateMcpSettings(db, actorId, mcpAdminSettingsUpdateSchema.parse(await body(c))),
  ),
);

export default router;
