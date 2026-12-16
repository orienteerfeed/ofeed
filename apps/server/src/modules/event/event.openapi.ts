import { z } from '@hono/zod-openapi';
import {
  entryOrderItemInputSchema,
  eventEntryAvailabilitySchema,
  entryAvailabilityClassSchema,
  entryAvailabilitySlotSchema,
  entryOrderSchema,
  entryOrderItemSchema,
} from '@repo/shared';
import { API_DEFAULTS } from '../../constants/index.js';
import {
  jsonBody,
  okJson,
  multipartBody,
  zodToOpenApiSchema,
} from '../../config/openapi.helpers.js';
import type { OpenApiOperation, OpenApiPathItem } from '../../config/openapi.types.js';
import {
  eventConnectionCheckBodySchema,
  eventImportPreviewBodySchema,
  eventImportSearchBodySchema,
  eventOfficialResultsSyncBodySchema,
  externalCompetitorUpdateBodySchema,
  generatePasswordBodySchema,
  markProtocolProcessedBodySchema,
  stateChangeBodySchema,
  updateEventRentalCardReturnedBodySchema,
} from './event.schema.js';
import { protocolProcessedByTypeSchema } from '../changelog/changelog.schema.js';
import {
  createEntryOrderBodySchema,
  updateEntryOrderStatusBodySchema,
} from '../entry/entry.schema.js';
import { createCompetitorSchema, updateCompetitorSchema } from '../../utils/validateCompetitor.js';
import eventWriteSchema from '../../utils/validateEvent.js';

export const EVENT_OPENAPI = {
  tag: 'Events',
  basePath: `${API_DEFAULTS.BASE_PATH}/events`,
} as const;

const idempotencyKeyParam = {
  name: 'Idempotency-Key',
  in: 'header',
  required: false,
  description:
    'Optional case-sensitive retry key, scoped to caller and endpoint. Successful responses are replayed for 24 hours. Reusing a key with a different body returns 409. Failures can be retried. Anonymous callers must use unpredictable keys.',
  schema: { type: 'string', minLength: 1, maxLength: 255, pattern: '^[!-~]+$' },
} as const;

const eventIdParam = {
  name: 'eventId',
  in: 'path',
  required: true,
  schema: { type: 'string' },
} as const;

const competitorIdParam = {
  name: 'competitorId',
  in: 'path',
  required: true,
  schema: { type: 'integer' },
} as const;

const competitorExternalIdParam = {
  name: 'competitorExternalId',
  in: 'path',
  required: true,
  schema: { type: 'string' },
} as const;

const bearerOrBasicSecurity: NonNullable<OpenApiOperation['security']> = [
  { BearerAuth: [] },
  { BasicAuth: [] },
];

const eventWriteBodySchema = zodToOpenApiSchema(eventWriteSchema);
const generatePasswordRequestBodySchema = zodToOpenApiSchema(generatePasswordBodySchema);
const connectionCheckRequestBodySchema = zodToOpenApiSchema(eventConnectionCheckBodySchema);
const competitorStatusChangeBodySchema = zodToOpenApiSchema(stateChangeBodySchema);
const eventImportSearchRequestBodySchema = zodToOpenApiSchema(eventImportSearchBodySchema);
const eventImportPreviewRequestBodySchema = zodToOpenApiSchema(eventImportPreviewBodySchema);
const eventOfficialResultsSyncRequestBodySchema = zodToOpenApiSchema(
  eventOfficialResultsSyncBodySchema,
);
const competitorUpdateBodySchema = zodToOpenApiSchema(updateCompetitorSchema);
const baseEntryOrderRequestBodySchema = zodToOpenApiSchema(createEntryOrderBodySchema);
const createEntryOrderRequestBodySchema = {
  ...baseEntryOrderRequestBodySchema,
  properties: {
    ...(baseEntryOrderRequestBodySchema.properties as Record<string, unknown>),
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 50,
      items: {
        ...zodToOpenApiSchema(entryOrderItemInputSchema),
        description:
          'A resolved birth year from birthYear or registration is required only for age-restricted classes. ' +
          'Both card and cardRental may be omitted. When cardRental is true, card rental must be enabled for the event.',
      },
    },
  },
};

const dateTimeSchema = z.string().datetime({ offset: true });
const availabilityResponseSchema = zodToOpenApiSchema(
  eventEntryAvailabilitySchema.extend({
    entriesOpenAt: dateTimeSchema.nullable(),
    entriesCloseAt: dateTimeSchema.nullable(),
    classes: z.array(
      entryAvailabilityClassSchema.extend({
        slots: z.array(entryAvailabilitySlotSchema.extend({ startTime: dateTimeSchema })),
      }),
    ),
  }),
);
const createdEntryResponseSchema = zodToOpenApiSchema(
  entryOrderSchema.extend({
    createdAt: dateTimeSchema,
    items: z.array(entryOrderItemSchema.extend({ startTime: dateTimeSchema.nullable() })),
  }),
);

const changelogProcessingRequestBody: NonNullable<OpenApiOperation['requestBody']> = {
  required: false,
  content: {
    'application/json': {
      schema: {
        ...zodToOpenApiSchema(markProtocolProcessedBodySchema),
        // OpenAPI 3.0 cannot express a Zod refinement directly.
        anyOf: [
          { required: ['processedBySource'] },
          { required: ['processed'], properties: { processed: { enum: [false] } } },
          { properties: { processedByType: { enum: ['USER'] } } },
        ],
      },
      examples: {
        integration: {
          summary: 'Acknowledge an entry from an integration',
          value: { processedByType: 'INTEGRATION', processedBySource: 'quickevent' },
        },
        revertUi: {
          summary: 'Undo an OFeed UI acknowledgement',
          value: { processed: false },
        },
      },
    },
  },
};
const changelogValidationError = okJson(
  'Invalid protocol ID, malformed JSON, or invalid processing fields',
);
const changelogValidationErrorSchema = changelogValidationError.content['application/json'].schema;

const changelogProcessingResponseSchema = zodToOpenApiSchema(
  z.object({
    id: z.number().int().positive(),
    processed: z.boolean(),
    processedAt: dateTimeSchema.nullable(),
    processedByType: protocolProcessedByTypeSchema.nullable(),
    processedBySource: z.string().nullable(),
    processedByUser: z
      .object({
        id: z.number().int().positive(),
        firstname: z.string(),
        lastname: z.string(),
      })
      .nullable(),
  }),
);

function dataResponse(description: string, dataSchema: Record<string, unknown>) {
  const response = okJson(description);
  const schema = response.content['application/json'].schema;
  return {
    ...response,
    content: {
      'application/json': {
        schema: {
          ...schema,
          properties: {
            ...schema.properties,
            results: {
              type: 'object' as const,
              required: ['data'],
              properties: { data: dataSchema },
            },
          },
        },
      },
    },
  };
}
const updateEntryOrderStatusRequestBodySchema = zodToOpenApiSchema(
  updateEntryOrderStatusBodySchema,
);
const updateEventRentalCardReturnedRequestBodySchema = zodToOpenApiSchema(
  updateEventRentalCardReturnedBodySchema,
);
const entryIdParam = {
  name: 'entryId',
  in: 'path',
  required: true,
  schema: { type: 'string' },
} as const;
const cardNumberParam = {
  name: 'cardNumber',
  in: 'path',
  required: true,
  schema: { type: 'integer', minimum: 1 },
} as const;
const competitorExternalUpdateRequestBodySchema = zodToOpenApiSchema(
  externalCompetitorUpdateBodySchema,
);
const createCompetitorBodySchema = {
  ...zodToOpenApiSchema(createCompetitorSchema),
  oneOf: [{ required: ['classId'] }, { required: ['classExternalId'] }],
};

const connectionStatusEnum = {
  type: 'string',
  enum: ['matched', 'remapped', 'missing', 'mismatch', 'wrong_class'],
  description:
    'matched: id/externalId resolved to the same record; ' +
    'remapped: stale reference resolved via the other identifier; ' +
    'missing: no record found; ' +
    'mismatch: id and externalId resolve to different records; ' +
    'wrong_class: competitor found but enrolled in a different class',
} as const;

const resolvedClassSchema = {
  type: 'object',
  nullable: true,
  required: ['id', 'externalId', 'name'],
  properties: {
    id: { type: 'integer' },
    externalId: { type: 'string', nullable: true },
    name: { type: 'string' },
  },
} as const;

const classCheckSchema = {
  type: 'object',
  required: ['valid', 'status', 'reason', 'resolved'],
  properties: {
    valid: { type: 'boolean' },
    status: connectionStatusEnum,
    reason: {
      type: 'string',
      nullable: true,
      description: 'Machine-readable reason code when not valid',
    },
    resolved: resolvedClassSchema,
  },
} as const;

const connectionCheck200Schema = {
  type: 'object',
  required: ['message', 'error', 'code', 'results'],
  properties: {
    message: { type: 'string', example: 'OK' },
    error: { type: 'boolean', example: false },
    code: { type: 'integer', example: 200 },
    results: {
      type: 'object',
      required: ['data'],
      properties: {
        data: {
          type: 'object',
          required: ['valid', 'event', 'credentials', 'classes', 'competitors'],
          properties: {
            valid: {
              type: 'boolean',
              description:
                'true only when event exists, credentials are valid, and all requested classes and competitors resolved without errors',
            },
            event: {
              type: 'object',
              nullable: true,
              description: 'Event details; null when eventId does not match any event',
              required: ['id', 'name', 'organizer', 'date', 'timezone'],
              properties: {
                id: { type: 'string' },
                name: { type: 'string', nullable: true },
                organizer: { type: 'string', nullable: true },
                date: { type: 'string', format: 'date-time' },
                timezone: { type: 'string' },
              },
            },
            credentials: {
              type: 'object',
              required: ['valid', 'reason', 'authType', 'expiresAt'],
              properties: {
                valid: { type: 'boolean' },
                reason: {
                  type: 'string',
                  nullable: true,
                  description:
                    'Machine-readable failure code; null when credentials are valid. Possible values: ' +
                    'missing_authorization_header (no Authorization header), ' +
                    'unsupported_authorization_scheme (scheme is neither Bearer nor Basic), ' +
                    'invalid_bearer_token (Bearer token absent, malformed, or expired), ' +
                    'oauth_access_token_not_found (OAuth client token not found), ' +
                    'basic_malformed_credentials (Base64 payload empty or missing colon separator), ' +
                    'basic_missing_event_id (event ID part of credentials is empty), ' +
                    'basic_missing_password (password part of credentials is empty), ' +
                    'basic_event_not_found (no event with the supplied ID), ' +
                    'basic_password_not_found (event has no password record), ' +
                    'basic_password_expired (event password has expired), ' +
                    'basic_password_decrypt_failed (stored password could not be decrypted), ' +
                    'basic_password_mismatch (supplied password does not match), ' +
                    'basic_unexpected_error (unexpected error during Basic auth), ' +
                    'basic_event_id_mismatch (authenticated event ID differs from the requested event), ' +
                    'basic_auth_required (request is authenticated with JWT but Basic auth is required for this endpoint)',
                },
                authType: {
                  type: 'string',
                  nullable: true,
                  enum: ['eventBasic', 'jwt', null],
                  description: 'Authentication method that was evaluated',
                },
                expiresAt: {
                  type: 'string',
                  format: 'date-time',
                  nullable: true,
                  description:
                    'Credential expiry in ISO 8601; null when no expiry is set or credentials are invalid',
                },
              },
            },
            classes: {
              type: 'object',
              required: ['valid', 'items'],
              properties: {
                valid: {
                  type: 'boolean',
                  description: 'true when every class item resolved successfully',
                },
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: ['ref', 'requested', 'valid', 'status', 'reason', 'resolved'],
                    properties: {
                      ref: {
                        type: 'string',
                        nullable: true,
                        description: 'Caller-provided reference label echoed back',
                      },
                      requested: {
                        type: 'object',
                        description: 'Identifiers as submitted by the caller',
                        properties: {
                          id: { type: 'integer' },
                          externalId: { type: 'string' },
                        },
                      },
                      valid: { type: 'boolean' },
                      status: connectionStatusEnum,
                      reason: { type: 'string', nullable: true },
                      resolved: resolvedClassSchema,
                    },
                  },
                },
              },
            },
            competitors: {
              type: 'object',
              required: ['valid', 'items'],
              properties: {
                valid: {
                  type: 'boolean',
                  description: 'true when every competitor item resolved successfully',
                },
                items: {
                  type: 'array',
                  items: {
                    type: 'object',
                    required: [
                      'ref',
                      'requested',
                      'valid',
                      'status',
                      'reason',
                      'resolved',
                      'class',
                    ],
                    properties: {
                      ref: {
                        type: 'string',
                        nullable: true,
                        description: 'Caller-provided reference label echoed back',
                      },
                      requested: {
                        type: 'object',
                        description: 'Identifiers as submitted by the caller',
                        properties: {
                          id: { type: 'integer' },
                          externalId: { type: 'string' },
                          classId: { type: 'integer' },
                          classExternalId: { type: 'string' },
                        },
                      },
                      valid: { type: 'boolean' },
                      status: connectionStatusEnum,
                      reason: { type: 'string', nullable: true },
                      resolved: {
                        type: 'object',
                        nullable: true,
                        required: [
                          'id',
                          'externalId',
                          'firstname',
                          'lastname',
                          'classId',
                          'classExternalId',
                          'className',
                        ],
                        properties: {
                          id: { type: 'integer' },
                          externalId: { type: 'string', nullable: true },
                          firstname: { type: 'string', nullable: true },
                          lastname: { type: 'string', nullable: true },
                          classId: { type: 'integer' },
                          classExternalId: { type: 'string', nullable: true },
                          className: { type: 'string', nullable: true },
                        },
                      },
                      class: {
                        ...classCheckSchema,
                        nullable: true,
                        description:
                          'Class check result; null when no class identifier was included in the request',
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  },
} as const;

const connectionCheck422Schema = {
  type: 'object',
  required: ['message', 'error', 'code', 'errors'],
  properties: {
    message: { type: 'string', example: 'Validation errors' },
    error: { type: 'boolean', example: true },
    code: { type: 'integer', example: 422 },
    errors: {
      type: 'array',
      items: {
        type: 'object',
        required: ['msg', 'param', 'location'],
        properties: {
          msg: { type: 'string', description: 'Human-readable validation message' },
          param: {
            type: 'string',
            description: 'Dot-separated path to the invalid field, or "body" for top-level errors',
          },
          location: { type: 'string', enum: ['all'] },
        },
      },
    },
  },
} as const;

const connectionCheck500Schema = {
  type: 'object',
  required: ['message', 'error', 'code'],
  properties: {
    message: { type: 'string', example: 'Failed to validate event connection' },
    error: { type: 'boolean', example: true },
    code: { type: 'integer', example: 500 },
  },
} as const;

const eventsBase = EVENT_OPENAPI.basePath;

export const EVENT_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [eventsBase]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventListPublic',
      summary: 'List public events',
      security: [],
      responses: {
        200: okJson('Published events'),
      },
    },
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventCreate',
      summary: 'Create event',
      security: bearerOrBasicSecurity,
      requestBody: jsonBody(eventWriteBodySchema),
      responses: {
        200: okJson('Event created'),
        401: okJson('Unauthorized'),
        422: okJson('Validation error'),
        500: okJson('Internal server error'),
      },
    },
  },
  [`${eventsBase}/import/search`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventImportSearch',
      summary: 'Search events in external systems',
      security: bearerOrBasicSecurity,
      requestBody: jsonBody(eventImportSearchRequestBodySchema),
      responses: {
        200: okJson('External event search results', 'legacy-no-meta'),
        401: okJson('Unauthorized', 'legacy-no-meta'),
        422: okJson('Validation error', 'legacy-no-meta'),
        502: okJson('External provider error', 'legacy-no-meta'),
      },
    },
  },
  [`${eventsBase}/import/preview`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventImportPreview',
      summary: 'Load external event and map it to OFeed draft',
      security: bearerOrBasicSecurity,
      requestBody: jsonBody(eventImportPreviewRequestBodySchema),
      responses: {
        200: okJson('External event mapped to event draft', 'legacy-no-meta'),
        401: okJson('Unauthorized', 'legacy-no-meta'),
        404: okJson('External event not found', 'legacy-no-meta'),
        422: okJson('Validation error', 'legacy-no-meta'),
        502: okJson('External provider error', 'legacy-no-meta'),
      },
    },
  },
  [`${eventsBase}/{eventId}/import/sync-official-results`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventSyncOfficialResults',
      summary: 'Check linked external system for official results',
      security: [{ BearerAuth: [] }],
      parameters: [eventIdParam],
      requestBody: {
        required: false,
        content: {
          'application/json': {
            schema: eventOfficialResultsSyncRequestBodySchema as never,
          },
        },
      },
      responses: {
        200: okJson('Official results sync completed', 'legacy-no-meta'),
        401: okJson('Unauthorized', 'legacy-no-meta'),
        403: okJson('Forbidden', 'legacy-no-meta'),
        404: okJson('Event not found', 'legacy-no-meta'),
        422: okJson('Validation error', 'legacy-no-meta'),
        502: okJson('External provider error', 'legacy-no-meta'),
      },
    },
  },
  [`${eventsBase}/{eventId}`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventDetailPublic',
      summary: 'Get event detail',
      security: [],
      parameters: [eventIdParam],
      responses: {
        200: okJson('Event detail'),
        422: okJson('Validation error'),
      },
    },
    put: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventUpdate',
      summary: 'Update event',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      requestBody: jsonBody(eventWriteBodySchema),
      responses: {
        200: okJson('Event updated'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
        422: okJson('Validation error'),
      },
    },
    delete: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventDelete',
      summary: 'Delete event',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Event deleted'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
        409: okJson('Event contains payment receipts and cannot be deleted or reset'),
      },
    },
  },
  [`${eventsBase}/{eventId}/image`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventImagePublic',
      summary: 'Get event featured image',
      security: [],
      parameters: [eventIdParam],
      responses: {
        200: {
          description: 'Image stream',
          content: {
            'image/jpeg': { schema: { type: 'string', format: 'binary' } },
            'image/png': { schema: { type: 'string', format: 'binary' } },
            'image/webp': { schema: { type: 'string', format: 'binary' } },
          },
        },
        404: okJson('Image not found'),
      },
    },
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventImageUpload',
      summary: 'Upload event featured image',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      requestBody: multipartBody({
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string', format: 'binary' },
        },
      }),
      responses: {
        200: okJson('Image uploaded'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/rental-cards/import`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventRentalCardsImport',
      summary: 'Bulk import event rental SI chip inventory from CSV',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      requestBody: multipartBody({
        type: 'object',
        required: ['file'],
        properties: {
          file: { type: 'string', format: 'binary' },
        },
      }),
      responses: {
        200: okJson('Rental cards imported'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/rental-cards/{cardNumber}/returned`]: {
    patch: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventUpdateRentalCardReturned',
      summary: 'Update a rental SI chip returned status',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, cardNumberParam],
      requestBody: jsonBody(updateEventRentalCardReturnedRequestBodySchema),
      responses: {
        200: okJson('Rental card returned status updated'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Rental card not found'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/connection-check`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventConnectionCheck',
      summary: 'Check event integration credentials and references',
      description:
        'Validates Basic Auth credentials for the given event and optionally checks that ' +
        'a list of class and competitor identifiers resolve to known records. ' +
        'Credential failures and unresolved references are reported in the response body ' +
        'with per-item `status` and `reason` codes rather than HTTP error codes — ' +
        'the HTTP status is always 200 when the request itself is well-formed. ' +
        'A 422 is returned only when the `eventId` path parameter or the request body ' +
        'fail schema validation.',
      security: [{ BasicAuth: [] }],
      parameters: [eventIdParam],
      requestBody: {
        required: false,
        content: {
          'application/json': {
            schema: connectionCheckRequestBodySchema as never,
          },
        },
      },
      responses: {
        200: {
          description:
            'Connection check completed. Inspect `results.data.valid` and the per-section ' +
            '`valid` flags — a `false` value indicates a credential or reference problem ' +
            'described by the accompanying `reason` / `status` fields.',
          content: {
            'application/json': {
              schema: connectionCheck200Schema as never,
            },
          },
        },
        422: {
          description:
            'Request validation failed. The `errors` array contains one entry per ' +
            'invalid field with a dot-separated `param` path and a human-readable `msg`.',
          content: {
            'application/json': {
              schema: connectionCheck422Schema as never,
            },
          },
        },
        500: {
          description: 'Unexpected server error while running the connection check.',
          content: {
            'application/json': {
              schema: connectionCheck500Schema as never,
            },
          },
        },
      },
    },
  },
  [`${eventsBase}/{eventId}/czech-ranking`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventCzechRankingRecalculate',
      summary: 'Recalculate Czech ranking for event',
      security: [],
      parameters: [eventIdParam],
      responses: {
        200: okJson('Czech ranking recalculated'),
      },
    },
  },
  [`${eventsBase}/generate-password`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventGeneratePassword',
      summary: 'Generate event password',
      security: bearerOrBasicSecurity,
      requestBody: jsonBody(generatePasswordRequestBodySchema),
      responses: {
        200: okJson('Event password generated'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
      },
    },
  },
  [`${eventsBase}/revoke-password`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventRevokePassword',
      summary: 'Revoke event password',
      security: bearerOrBasicSecurity,
      requestBody: jsonBody(generatePasswordRequestBodySchema),
      responses: {
        200: okJson('Event password revoked'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
      },
    },
  },
  [`${eventsBase}/{eventId}/password`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventGetPassword',
      summary: 'Get event password',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Event password'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
      },
    },
  },
  [`${eventsBase}/{eventId}/entry-availability`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventEntryAvailability',
      summary: 'Entry availability — capacity and fee per class',
      description:
        'Returns all classes for the event with their available start slots, capacity, ' +
        'and computed entry fee. Covers new entries, late entries, and competitor slot-change scenarios. ' +
        'fee is null or {amount, net, vat}: amount is the current gross fee including the late-entry surcharge, ' +
        'net excludes VAT and vat is the VAT component. The surcharge uses event.lateEntryFeePercent ' +
        'after entriesCloseAt unless class.lateEntryFeeDisabled is true (base 100 plus 50% = amount 150). ' +
        'GraphQL eventClasses.fee is the base amount as Float; currentFee, feeNet and feeVat are separate Float fields. ' +
        'Slots contain each unoccupied, unreserved class/time once. ' +
        'registrationFeeDiscounts lists the event registration discount rules ' +
        '({pattern, discountPercent, allowPromoCode?}; pattern is a case-insensitive whole-string ' +
        'wildcard with * and ?). The highest matching discountPercent applies to the entry fee and ' +
        'card rental; the server reprices every order, so the list is informational for previews. ' +
        'No authentication required.',
      security: [],
      parameters: [eventIdParam],
      responses: {
        200: dataResponse('Entry availability', availabilityResponseSchema),
        422: okJson('Event not found'),
        500: okJson('Internal server error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/entry-stats`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventEntryStats',
      summary: 'Public entry statistics',
      description:
        'Number of entered competitors and changes recorded through OFeed. Shown on the ' +
        'event page once entries are closed. No authentication required.',
      security: [],
      parameters: [eventIdParam],
      responses: {
        200: okJson('Entry statistics'),
        422: okJson('Validation error'),
        500: okJson('Internal server error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/entry-payment-methods`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventEntryPaymentMethods',
      summary: 'Payment methods available for event entry checkout',
      description:
        'Returns only enabled and fully configured payment methods in the organizer-defined order. ' +
        'No authentication required.',
      security: [],
      parameters: [eventIdParam],
      responses: {
        200: okJson('Available payment methods'),
        404: okJson('Event not found'),
        500: okJson('Internal server error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/entries`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventCreateEntryOrder',
      summary: 'Create entry order',
      description:
        'Creates an entry order (Entry + EntryItems) for a non-relay event. Prices are ' +
        'computed server-side from current class fees; competitors are propagated into the ' +
        'start list only after the order is approved and processed. Authentication is optional — ' +
        'a valid bearer token links the order to the user account. When QR Payment is selected, ' +
        'the immediate response includes a SPAYD/QR Platba payload for the generated order. When ' +
        'Cash is selected, it includes a time-limited signed token for the order detail link. ' +
        'qrPayment.payload contains personal data: its SPAYD MSG field includes contactLastname and contactFirstname; ' +
        'displaying or printing the payload discloses the contact name. ' +
        'The public event statusSummary.entriesConfigured is true when at least one of entriesOpenAt or entriesCloseAt is set. ' +
        'When both are unset, creation returns 409 with "Entries are not configured for this event." ' +
        'An unavailable payment method returns 422 during payment-method validation. Null class fees are treated as zero. ' +
        'Optional priceAdjustment (signed, two decimals, |value| <= 99999999.99; negative = discount, ' +
        'positive = extra charge) is added to the total after promo discounts; a non-zero value requires ' +
        'priceAdjustmentReason (1-191 chars, 422 otherwise). Sending priceAdjustment (including 0) requires ' +
        'a bearer token of the event owner or an admin, otherwise 403. A resulting negative total returns ' +
        '422 PRICE_ADJUSTMENT_NEGATIVE_TOTAL. Zero is stored as no adjustment (null).',
      security: [],
      parameters: [eventIdParam, idempotencyKeyParam],
      requestBody: jsonBody(createEntryOrderRequestBodySchema),
      responses: {
        201: dataResponse('Entry order created', createdEntryResponseSchema),
        403: okJson('priceAdjustment sent without event owner/admin authentication'),
        404: okJson('Event not found'),
        409: okJson(
          'Entries not configured, entries closed, class full, start slot unavailable (errorCode SLOT_TAKEN), or Idempotency-Key body mismatch',
        ),
        422: okJson('Validation error'),
        500: okJson('Internal server error'),
      },
    },
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventListEntryOrders',
      summary: 'List entry orders',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Entry orders'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/entries/{entryId}/status`]: {
    patch: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventUpdateEntryOrderStatus',
      summary: 'Update entry order status',
      description:
        'Moves an entry order between RECEIVED, APPROVED, REJECTED, and CANCELLED. ' +
        'PROCESSED is set only by the process endpoint. REJECTED and CANCELLED are terminal, ' +
        'same as PROCESSED.',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, entryIdParam],
      requestBody: jsonBody(updateEntryOrderStatusRequestBodySchema),
      responses: {
        200: okJson('Entry order status updated'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Entry order not found'),
        409: okJson('Entry order already in a terminal status'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/entries/{entryId}/process`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventProcessEntryOrder',
      summary: 'Process entry order into competitors',
      description:
        'Propagates an APPROVED entry order into Competitor rows (capacity re-check, start ' +
        'slot consumption, organisation upsert, protocol records) and marks it PROCESSED.',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, entryIdParam],
      responses: {
        200: okJson('Entry order processed'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Entry order not found'),
        409: okJson('Entry order not approved or already processed'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/competitors`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventListCompetitors',
      summary: 'List event competitors',
      security: [],
      parameters: [
        eventIdParam,
        {
          name: 'class',
          in: 'query',
          required: false,
          schema: { type: 'integer' },
        },
        {
          name: 'lastUpdate',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
        },
      ],
      responses: {
        200: okJson('Event competitors'),
        422: okJson('Validation error'),
      },
    },
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventCreateCompetitor',
      summary: 'Create competitor',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, idempotencyKeyParam],
      requestBody: jsonBody(createCompetitorBodySchema),
      responses: {
        200: okJson('Competitor created'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event or class not found'),
        409: okJson(
          'Conflict or Idempotency-Key body mismatch; or externalId refused by the event data source (errorCode EXTERNAL_ID_NOT_ALLOWED for OFeed/ORIS events, EXTERNAL_ID_TAKEN when another competitor of the event has it)',
        ),
        422: okJson('Validation error'),
      },
    },
    delete: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventDeleteCompetitors',
      summary: 'Delete all competitors in event',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Competitors deleted'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
      },
    },
  },
  [`${eventsBase}/{eventId}/competitors/{competitorId}`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventGetCompetitorById',
      summary: 'Get competitor detail by id',
      security: [],
      parameters: [eventIdParam, competitorIdParam],
      responses: {
        200: okJson('Competitor detail'),
        404: okJson('Competitor not found'),
      },
    },
    put: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventUpdateCompetitorById',
      summary: 'Update competitor by id',
      description:
        'An empty or whitespace-only note clears it to null. For effective StartList, a changed class/time must match a listed free slot; occupied, reserved or unlisted times return 409 with errorCode SLOT_TAKEN. An unchanged own time is allowed. The old slot is released atomically. A class-only update preserves the existing time and never auto-selects a slot. Other start modes permit shared times without exclusive slot selection.',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, competitorIdParam],
      requestBody: jsonBody(competitorUpdateBodySchema),
      responses: {
        200: okJson('Competitor updated'),
        409: okJson(
          'Start slot unavailable or bib number already assigned; or the start list is locked and the start time would change (errorCode START_LIST_LOCKED, not for origin START); or externalId refused by the event data source (errorCode EXTERNAL_ID_NOT_ALLOWED for OFeed/ORIS events, EXTERNAL_ID_TAKEN when another competitor of the event has it)',
        ),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        422: okJson('Validation error'),
      },
    },
    delete: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventDeleteCompetitorById',
      summary: 'Delete competitor by id',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, competitorIdParam],
      responses: {
        200: okJson('Competitor deleted'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Competitor not found'),
      },
    },
  },
  [`${eventsBase}/{eventId}/competitors/{competitorId}/status-change`]: {
    post: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventCompetitorStatusChange',
      summary: 'Change competitor status',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, competitorIdParam, idempotencyKeyParam],
      requestBody: jsonBody(competitorStatusChangeBodySchema),
      responses: {
        200: okJson('Competitor status changed'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        409: okJson('Conflict or Idempotency-Key body mismatch'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/competitors/{competitorExternalId}/external-id`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventGetCompetitorByExternalId',
      summary: 'Get competitor detail by external id',
      security: [],
      parameters: [eventIdParam, competitorExternalIdParam],
      responses: {
        200: okJson('Competitor detail'),
        404: okJson('Competitor not found'),
      },
    },
    put: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventUpdateCompetitorByExternalId',
      summary: 'Update competitor by external id',
      description: 'Uses the same note-clearing and start-slot rules as update by id.',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, competitorExternalIdParam],
      requestBody: jsonBody(competitorExternalUpdateRequestBodySchema),
      responses: {
        200: okJson('Competitor updated'),
        409: okJson(
          'Start slot unavailable or bib number already assigned; or the start list is locked and the start time would change (errorCode START_LIST_LOCKED, not for origin START); or externalId refused by the event data source (errorCode EXTERNAL_ID_NOT_ALLOWED for OFeed/ORIS events, EXTERNAL_ID_TAKEN when another competitor of the event has it)',
        ),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Competitor not found'),
        422: okJson('Validation error'),
      },
    },
    delete: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventDeleteCompetitorByExternalId',
      summary: 'Delete competitor by external id',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam, competitorExternalIdParam],
      responses: {
        200: okJson('Competitor deleted'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Competitor not found'),
      },
    },
  },
  [`${eventsBase}/{eventId}/changelog`]: {
    get: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventChangelog',
      summary: 'Get event changelog',
      security: bearerOrBasicSecurity,
      parameters: [
        eventIdParam,
        {
          name: 'since',
          in: 'query',
          required: false,
          schema: { type: 'string', format: 'date-time' },
        },
        {
          name: 'origin',
          in: 'query',
          required: false,
          schema: {
            type: 'string',
            enum: ['START', 'FINISH', 'IT', 'OFFICE'],
          },
        },
        {
          name: 'group',
          in: 'query',
          required: false,
          schema: { type: 'boolean' },
        },
        {
          name: 'classId',
          in: 'query',
          required: false,
          schema: { type: 'integer' },
        },
      ],
      responses: {
        200: okJson('Event changelog'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        422: okJson('Validation error'),
      },
    },
  },
  [`${eventsBase}/{eventId}/changelog/{protocolId}/processed`]: {
    patch: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'markChangelogProcessed',
      summary: 'Set the processed state of an event changelog entry',
      description:
        'The REST counterpart of GraphQL markChangelogProcessed. For an integration acknowledgement, ' +
        'send processedByType INTEGRATION (or SYSTEM) and a non-blank processedBySource. ' +
        'processed defaults to true. Repeating an acknowledgement preserves the recorded time and attribution. ' +
        'For the event report, omitted attribution defaults to USER and ofeed-ui. ' +
        'Only entries processed by a user in the OFeed UI can be reverted with processed: false. ' +
        'Requires event owner access, an admin bearer, or Basic credentials for this event.',
      security: bearerOrBasicSecurity,
      parameters: [
        eventIdParam,
        {
          name: 'protocolId',
          in: 'path',
          required: true,
          description: 'ID of the entry returned by the event changelog.',
          schema: { type: 'integer', minimum: 1, maximum: 4_294_967_295 },
        },
      ],
      requestBody: changelogProcessingRequestBody,
      responses: {
        200: dataResponse('Current processing state', changelogProcessingResponseSchema),
        401: okJson('Missing, invalid or mismatched credentials'),
        403: okJson('Insufficient event permissions'),
        404: okJson('Event or protocol entry not found'),
        409: okJson('Entry was not processed by a user in the OFeed UI'),
        422: {
          ...changelogValidationError,
          content: {
            'application/json': {
              schema: {
                ...changelogValidationErrorSchema,
                required: ['message', 'error', 'code', 'meta', 'errors'],
                properties: {
                  ...changelogValidationErrorSchema.properties,
                  error: { type: 'boolean', enum: [true] },
                  code: { type: 'integer', enum: [422] },
                  errors: { type: 'string' },
                },
              },
            },
          },
        },
        500: okJson('Could not update the processing state'),
      },
    },
  },
  [`${eventsBase}/{eventId}/delete-data`]: {
    delete: {
      tags: [EVENT_OPENAPI.tag],
      operationId: 'eventDeleteData',
      summary: 'Delete all event-related data',
      security: bearerOrBasicSecurity,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Event related data deleted'),
        401: okJson('Unauthorized'),
        403: okJson('Forbidden'),
        404: okJson('Event not found'),
        409: okJson('Event contains payment receipts and cannot be deleted or reset'),
      },
    },
  },
};
