import { ENTRY_SETTLEMENT_OPENAPI_PATHS } from '../modules/entry/entry-settlement.openapi.js';
import { IOF_EXPORT_OPENAPI_PATHS } from '../modules/iof-export/iof-export.openapi.js';
import { LIVE_STATUS_OPENAPI_PATHS } from '../modules/live-status/live-status.openapi.js';
import { PUNCH_OPENAPI_PATHS } from '../modules/punch/punch.openapi.js';
import { ENTRY_PAYMENT_OPENAPI_PATHS } from '../modules/entry/entry-payment.openapi.js';
import { BANK_CONNECTION_OPENAPI, BANK_OPENAPI_PATHS } from '../modules/bank/bank.openapi.js';
import { DEVICES_OPENAPI, DEVICES_OPENAPI_PATHS } from '../modules/devices/devices.openapi.js';
import { ADMIN_OPENAPI, ADMIN_OPENAPI_PATHS } from '../modules/admin/admin.openapi.js';
import { MCP_ADMIN_OPENAPI_PATHS } from '../modules/mcp/mcp-admin.openapi.js';
import { AUTH_OPENAPI, AUTH_OPENAPI_PATHS } from '../modules/auth/auth.openapi.js';
import { EVENT_OPENAPI, EVENT_OPENAPI_PATHS } from '../modules/event/event.openapi.js';
import { FEEDBACK_OPENAPI, FEEDBACK_OPENAPI_PATHS } from '../modules/feedback/feedback.openapi.js';
import { MAP_OPENAPI, MAP_OPENAPI_PATHS } from '../modules/map/map.openapi.js';
import { GRAPHQL_OPENAPI, GRAPHQL_OPENAPI_PATHS } from '../modules/graphql/graphql.openapi.js';
import { UPLOAD_OPENAPI, UPLOAD_OPENAPI_PATHS } from '../modules/upload/upload.openapi.js';
import { COURSE_DEFINITION_OPENAPI_PATHS } from '../modules/course/course-definition.openapi.js';
import { MEOS_OPENAPI, MEOS_OPENAPI_PATHS } from '../modules/meos/meos.openapi.js';
import {
  OPERATIONS_OPENAPI,
  OPERATIONS_OPENAPI_PATHS,
} from '../modules/operations/operations.openapi.js';
import {
  EXTERNAL_SYNC_OPENAPI,
  EXTERNAL_SYNC_OPENAPI_PATHS,
} from '../modules/external-sync/external-sync.openapi.js';
import {
  REGISTRATION_OPENAPI,
  REGISTRATION_OPENAPI_PATHS,
} from '../modules/registration/registration.openapi.js';
import { USER_OPENAPI, USER_OPENAPI_PATHS } from '../modules/user/user.openapi.js';
import { okJson, okText } from './openapi.helpers.js';
import type { OpenApiPathItem } from './openapi.types.js';

export const OPENAPI_TAGS = [
  { name: 'Index', description: 'Service meta endpoints' },
  { name: 'Health', description: 'Health and readiness endpoints' },
  { name: 'Monitoring', description: 'Monitoring and metrics endpoints' },
  { name: GRAPHQL_OPENAPI.tag, description: 'GraphQL HTTP endpoint' },
  { name: ADMIN_OPENAPI.tag, description: 'Admin zone endpoints' },
  { name: AUTH_OPENAPI.tag, description: 'Authentication and OAuth2 endpoints' },
  {
    name: BANK_CONNECTION_OPENAPI.tag,
    description: 'Bank connections and client-reported bank payments',
  },
  {
    name: EVENT_OPENAPI.tag,
    description: 'Events and competitor management endpoints',
  },
  { name: FEEDBACK_OPENAPI.tag, description: 'Public feedback form and roadmap' },
  { name: DEVICES_OPENAPI.tag, description: 'Push notification devices and settings' },
  { name: MAP_OPENAPI.tag, description: 'Map tile proxy endpoints' },
  { name: MEOS_OPENAPI.tag, description: 'MeOS MOP and MIP protocol endpoints' },
  {
    name: EXTERNAL_SYNC_OPENAPI.tag,
    description: 'ORIS synchronization: dry-run preview, confirmed apply and import history',
  },
  {
    name: OPERATIONS_OPENAPI.tag,
    description: 'Offline operation journal: command ingestion, change feed and offline grants',
  },
  {
    name: REGISTRATION_OPENAPI.tag,
    description: 'Public registration and club directory lookup endpoints',
  },
  { name: UPLOAD_OPENAPI.tag, description: 'Upload and import endpoints' },
  { name: USER_OPENAPI.tag, description: 'User scoped endpoints' },
] as const;

export const OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  ...LIVE_STATUS_OPENAPI_PATHS,
  ...ENTRY_SETTLEMENT_OPENAPI_PATHS,
  ...IOF_EXPORT_OPENAPI_PATHS,
  '/doc': {
    get: {
      tags: ['Index'],
      operationId: 'openapiDoc',
      summary: 'OpenAPI JSON document',
      security: [],
      responses: {
        200: okJson('OpenAPI document', 'object'),
      },
    },
  },
  '/reference': {
    get: {
      tags: ['Index'],
      operationId: 'openapiReference',
      summary: 'API reference UI',
      security: [],
      responses: {
        200: okText('Scalar API reference'),
      },
    },
  },
  ...GRAPHQL_OPENAPI_PATHS,
  ...ADMIN_OPENAPI_PATHS,
  ...MCP_ADMIN_OPENAPI_PATHS,
  ...AUTH_OPENAPI_PATHS,
  ...EVENT_OPENAPI_PATHS,
  ...PUNCH_OPENAPI_PATHS,
  ...ENTRY_PAYMENT_OPENAPI_PATHS,
  ...BANK_OPENAPI_PATHS,
  ...DEVICES_OPENAPI_PATHS,
  ...FEEDBACK_OPENAPI_PATHS,
  ...MAP_OPENAPI_PATHS,
  ...UPLOAD_OPENAPI_PATHS,
  ...COURSE_DEFINITION_OPENAPI_PATHS,
  ...MEOS_OPENAPI_PATHS,
  ...OPERATIONS_OPENAPI_PATHS,
  ...EXTERNAL_SYNC_OPENAPI_PATHS,
  ...REGISTRATION_OPENAPI_PATHS,
  ...USER_OPENAPI_PATHS,
};
