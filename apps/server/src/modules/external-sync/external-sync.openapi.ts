import { externalSyncApplyBodySchema, externalSyncPreviewBodySchema } from '@repo/shared';

import { jsonBody, okJson, zodToOpenApiSchema } from '../../config/openapi.helpers.js';
import type { OpenApiPathItem } from '../../config/openapi.types.js';
import { API_DEFAULTS } from '../../constants/index.js';

export const EXTERNAL_SYNC_OPENAPI = {
  tag: 'External synchronization',
  basePath: `${API_DEFAULTS.BASE_PATH}/external-sync`,
} as const;

const tags = [EXTERNAL_SYNC_OPENAPI.tag];
const security = [{ BearerAuth: [] }];
const base = EXTERNAL_SYNC_OPENAPI.basePath;
const eventIdParam = {
  name: 'eventId',
  in: 'path',
  required: true,
  schema: { type: 'string' },
  description: 'Event id (linked to an ORIS event)',
} as const;

export const EXTERNAL_SYNC_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [`${base}/events/{eventId}/preview`]: {
    post: {
      tags,
      operationId: 'previewExternalSync',
      summary: 'Dry run of an ORIS synchronization (ADR 0021)',
      description:
        'Fetches the ORIS event, its classes and entries (ORIS is the source of truth) and ' +
        'returns separate plans for event details (eventPlan), classes (classPlan, created ' +
        'and updated, never archived) and competitors (plan: creates, updates, conflicts, ' +
        'archives, blocked archives, mode-skipped records), class matches, club names and a ' +
        'planHash to confirm. Unlinked ORIS entries that match an existing OFeed competitor ' +
        '(registration number, else name within the class) are listed in matched and linked ' +
        'instead of created; entries matching several competitors are blocked ' +
        '(AMBIGUOUS_MATCH). Resolutions name their entity (EVENT, CLASS, COMPETITOR). ' +
        'Writes nothing. Requires event.integrations.manage.',
      security,
      parameters: [eventIdParam],
      requestBody: jsonBody(zodToOpenApiSchema(externalSyncPreviewBodySchema)),
      responses: {
        200: okJson('Synchronization preview'),
        400: okJson('Invalid JSON'),
        401: okJson('User JWT required'),
        403: okJson('Missing event.integrations.manage'),
        404: okJson('Event not found or not accessible'),
        409: okJson('DATA_SOURCE_MISMATCH: ORIS is not the event data source (ADR 0022)'),
        422: okJson('Invalid body, event not linked to ORIS or unknown conflict resolution'),
        502: okJson('ORIS unavailable or returned an invalid response'),
      },
    },
  },
  [`${base}/events/{eventId}/apply`]: {
    post: {
      tags,
      operationId: 'applyExternalSync',
      summary: 'Apply a confirmed ORIS synchronization preview',
      description:
        'Re-fetches ORIS and re-plans in one transaction. Applies only when the plan equals ' +
        'the confirmed planHash; otherwise 409 PLAN_CHANGED with the new preview. Each applied ' +
        'run is stored in the import history.',
      security,
      parameters: [eventIdParam],
      requestBody: jsonBody(zodToOpenApiSchema(externalSyncApplyBodySchema)),
      responses: {
        200: okJson('Run id and summary'),
        400: okJson('Invalid JSON'),
        401: okJson('User JWT required'),
        403: okJson('Missing event.integrations.manage'),
        404: okJson('Event not found or not accessible'),
        409: okJson(
          'PLAN_CHANGED: provider or local data changed since the preview; ' +
            'DATA_SOURCE_MISMATCH: ORIS is not the event data source',
        ),
        422: okJson('Invalid body or event not linked to ORIS'),
        502: okJson('ORIS unavailable or returned an invalid response'),
      },
    },
  },
  [`${base}/events/{eventId}/runs`]: {
    get: {
      tags,
      operationId: 'listExternalSyncRuns',
      summary: 'Import history of an event',
      description: 'Applied synchronizations, newest first (up to 50).',
      security,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Synchronization runs'),
        401: okJson('User JWT required'),
        403: okJson('Missing event.integrations.manage'),
        404: okJson('Event not found or not accessible'),
      },
    },
  },
};
