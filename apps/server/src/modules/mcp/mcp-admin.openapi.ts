import {
  mcpAdminClientUpdateSchema,
  mcpAdminSettingsUpdateSchema,
  mcpAdminToolUpdateSchema,
  mcpAdminUserUpdateSchema,
} from '@repo/shared';
import { jsonBody, okJson, zodToOpenApiSchema } from '../../config/openapi.helpers.js';
import type { OpenApiOperation, OpenApiPathItem } from '../../config/openapi.types.js';
import { ADMIN_OPENAPI } from '../admin/admin.openapi.js';

const base = `${ADMIN_OPENAPI.basePath}/mcp`;

type ParameterSchema = {
  type: 'integer' | 'string';
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  default?: number;
};

type Parameter = {
  name: string;
  in: 'path' | 'query';
  required: boolean;
  schema: ParameterSchema;
  description?: string;
};

const pathParam = (name: string, type: ParameterSchema['type']): Parameter => ({
  name,
  in: 'path',
  required: true,
  schema: { type },
});

const queryParam = (name: string, schema: ParameterSchema, description: string): Parameter => ({
  name,
  in: 'query',
  required: false,
  schema,
  description,
});

function operation(
  operationId: string,
  summary: string,
  extra: { parameters?: Parameter[]; requestBody?: OpenApiOperation['requestBody'] } = {},
): OpenApiOperation {
  return {
    tags: [ADMIN_OPENAPI.tag],
    operationId,
    summary,
    security: [{ BearerAuth: [] }],
    ...extra,
    responses: {
      200: okJson(summary),
      401: okJson('Unauthorized'),
      403: okJson('Forbidden'),
      ...(extra.parameters?.some((parameter) => parameter.in === 'path')
        ? { 404: okJson('Not found') }
        : {}),
      ...(extra.parameters || extra.requestBody ? { 422: okJson('Invalid request') } : {}),
    },
  };
}

export const MCP_ADMIN_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [`${base}/overview`]: {
    get: operation('adminMcpOverview', 'MCP usage overview and settings', {
      parameters: [
        queryParam(
          'days',
          { type: 'integer', minimum: 1, maximum: 365, default: 30 },
          'Usage window in days',
        ),
      ],
    }),
  },
  [`${base}/users`]: {
    get: operation('adminMcpUsers', 'Users with connector access', {
      parameters: [
        queryParam('query', { type: 'string', maxLength: 100 }, 'Name or e-mail filter'),
        queryParam(
          'limit',
          { type: 'integer', minimum: 1, maximum: 100, default: 25 },
          'Page size',
        ),
        queryParam(
          'offset',
          { type: 'integer', minimum: 0, maximum: 100000, default: 0 },
          'Rows to skip',
        ),
      ],
    }),
  },
  [`${base}/users/{userId}/quota`]: {
    get: operation('adminMcpUserQuota', 'Current quota usage of a user', {
      parameters: [pathParam('userId', 'integer')],
    }),
  },
  [`${base}/users/{userId}`]: {
    patch: operation('adminMcpUpdateUser', 'Suspend a user or override limits', {
      parameters: [pathParam('userId', 'integer')],
      requestBody: jsonBody(zodToOpenApiSchema(mcpAdminUserUpdateSchema)),
    }),
  },
  [`${base}/users/{userId}/revoke-grants`]: {
    post: operation('adminMcpRevokeUserGrants', 'Revoke all connections of a user', {
      parameters: [pathParam('userId', 'integer')],
    }),
  },
  [`${base}/grants/{grantId}/revoke`]: {
    post: operation('adminMcpRevokeGrant', 'Revoke one connection', {
      parameters: [pathParam('grantId', 'string')],
    }),
  },
  [`${base}/clients`]: {
    get: operation('adminMcpClients', 'Registered connector applications'),
  },
  [`${base}/clients/{clientRowId}`]: {
    patch: operation('adminMcpUpdateClient', 'Disable an application or override its limit', {
      parameters: [pathParam('clientRowId', 'string')],
      requestBody: jsonBody(zodToOpenApiSchema(mcpAdminClientUpdateSchema)),
    }),
  },
  [`${base}/tools`]: {
    get: operation('adminMcpTools', 'Connector tool catalog and policies'),
  },
  [`${base}/tools/{toolName}`]: {
    patch: operation('adminMcpUpdateTool', 'Change the policy of a tool', {
      parameters: [pathParam('toolName', 'string')],
      requestBody: jsonBody(zodToOpenApiSchema(mcpAdminToolUpdateSchema)),
    }),
  },
  [`${base}/settings`]: {
    patch: operation('adminMcpUpdateSettings', 'Change switches, limits and retention', {
      requestBody: jsonBody(zodToOpenApiSchema(mcpAdminSettingsUpdateSchema)),
    }),
  },
};
