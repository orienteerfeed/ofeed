import { grantEventOwnership } from '../organizer/ownership.js';
import { idempotentCreate, idempotentEventCreate } from '../idempotency/create-idempotency.js';
import { applyEventDataSource } from '../organizer/event-data-source.service.js';
import path from 'path';
import { z } from '@hono/zod-openapi';
import type { Context, Handler } from 'hono';
import sharp from 'sharp';

import {
  AuthenticationError,
  ConflictError,
  DatabaseError,
  NotFoundError,
  ValidationError,
} from '../../exceptions/index.js';
import { isRelayDiscipline } from '../../utils/relay.js';
import {
  parseJsonObjectSafe,
  parseMultipartPayload,
  type MultipartFile,
} from '../../lib/http/body-parser.js';
import { getErrorDetails, logEndpoint } from '../../lib/http/endpoint-logger.js';
import { toLowerCaseHeaderRecord } from '../../lib/http/headers.js';
import { toValidationIssues, type ValidationIssue } from '../../lib/validation/zod.js';
import {
  error as errorResponse,
  success as successResponse,
  validation as validationResponse,
} from '../../utils/responseApi.js';

import prisma from '../../utils/context.js';
import {
  ensureEventOwnerOrAdmin,
  isAuthzError,
  requireEventOwnerOrAdmin,
  type EventOwnerOptions,
} from '../../utils/authz.js';
import { createCompetitorSchema, updateCompetitorSchema } from '../../utils/validateCompetitor.js';
import eventWriteSchema from '../../utils/validateEvent.js';
import {
  combineEventDateWithZeroTime,
  formatUtcDateTimeRfc3339,
  normalizeUtcTimeString,
} from '../../utils/time.js';
import { encodeBase64, encrypt } from '../../lib/crypto/encryption.js';
import { formatErrors } from '../../utils/errors.js';
import {
  deletePublicObject,
  deletePublicObjectsByPrefix,
  putPublicObject,
} from '../../lib/storage/s3.js';
import type { AppPrismaClient } from '../../db/prisma-client.js';
import {
  changeCompetitorStatus,
  deleteAllEventData,
  deleteEventCompetitor,
  deleteEventCompetitors,
  getDecryptedEventPassword,
  storeCompetitor,
  updateEventSlug,
  updateCompetitor,
} from './event.service.js';
import {
  ExternalImportError,
  loadExternalEventPreview,
  searchExternalEvents,
} from './event.import.service.js';
import { syncOfficialResultsForEvent } from './event.external-results-sync.service.js';
import {
  importEventRentalCardsFromCsv,
  updateEventRentalCardReturned,
} from './event-rental-cards.service.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AppBindings } from '../../types/index.js';
import {
  changelogQuerySchema,
  eventImportPreviewBodySchema,
  eventImportSearchBodySchema,
  eventOfficialResultsSyncBodySchema,
  externalCompetitorUpdateBodySchema,
  eventCompetitorExternalParamsSchema,
  eventCompetitorParamsSchema,
  eventIdParamsSchema,
  eventRentalCardParamsSchema,
  eventProtocolParamsSchema,
  generatePasswordBodySchema,
  markProtocolProcessedBodySchema,
  stateChangeBodySchema,
  updateEventSlugBodySchema,
  updateEventRentalCardReturnedBodySchema,
} from './event.schema.js';
import {
  OFEED_UI_PROCESSING_SOURCE,
  setChangelogProcessing,
} from '../changelog/changelog.service.js';
import { entryOrderParamsSchema, updateEntryOrderStatusBodySchema } from '../entry/entry.schema.js';
import { assertTimingPrecisionAllowed } from '../organizer/event-timing.service.js';
import {
  listEventEntryOrders,
  processEntryOrder,
  updateEntryOrderStatus,
} from '../entry/entry.service.js';

const appPrisma = prisma as AppPrismaClient;

type BodyMode = 'auto' | 'json' | 'form' | 'none';

type SecureFile = MultipartFile;

type EventRouteRequest = {
  c: Context<AppBindings>;
  params: any;
  query: any;
  body: any;
  headers: Record<string, string>;
  auth?: AppBindings['Variables']['authContext'];
  jwtDecoded?: {
    userId?: string | number;
  };
  eventId?: string;
  file?: SecureFile;
  __validationIssues: ValidationIssue[];
};

type RouteJsonResponder = {
  statusCode: number;
  status: (code: number) => RouteJsonResponder;
  json: (payload: unknown) => Response;
};

function createRouteJsonResponder(c: Context<AppBindings>): RouteJsonResponder {
  const responder: RouteJsonResponder = {
    statusCode: 200,
    status(code: number) {
      responder.statusCode = code;
      return responder;
    },
    json(payload: unknown) {
      return c.json(payload as any, responder.statusCode as any);
    },
  };

  return responder;
}

type EventRouteHandler = (context: {
  c: Context<AppBindings>;
  req: EventRouteRequest;
  res: RouteJsonResponder;
}) => Promise<unknown> | unknown;

type EventRouteOptions = {
  bodyMode?: BodyMode;
  rejectMalformedJson?: boolean;
  paramsSchema?: z.ZodTypeAny;
  querySchema?: z.ZodTypeAny;
  bodySchema?: z.ZodTypeAny;
};

async function buildEventRouteRequest(
  c: Context<AppBindings>,
  bodyMode: BodyMode,
  rejectMalformedJson = false,
): Promise<EventRouteRequest> {
  const params = c.req.param();
  const query = c.req.query();
  const method = c.req.method.toUpperCase();
  const contentType = c.req.header('content-type') ?? '';

  let body: Record<string, unknown> = {};
  let file: SecureFile | undefined;
  const validationIssues: ValidationIssue[] = [];

  if (bodyMode !== 'none' && method !== 'GET' && method !== 'HEAD') {
    const shouldParseForm =
      bodyMode === 'form' ||
      (bodyMode === 'auto' &&
        (contentType.includes('multipart/form-data') ||
          contentType.includes('application/x-www-form-urlencoded')));

    if (shouldParseForm) {
      const parsed = await parseMultipartPayload(c);
      body = parsed.body;
      file = parsed.file as SecureFile | undefined;
    } else if (rejectMalformedJson) {
      const raw = await c.req.text();
      if (raw.length > 0) {
        try {
          const parsed = JSON.parse(raw);
          if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            throw new Error('Expected a JSON object');
          }
          body = parsed;
        } catch {
          validationIssues.push({ msg: 'Expected a JSON object', param: 'body', location: 'all' });
        }
      }
    } else {
      body = await parseJsonObjectSafe(c);
    }
  }

  const auth = c.get('authContext');
  const req: EventRouteRequest = {
    c,
    params,
    query,
    body,
    headers: toLowerCaseHeaderRecord(c.req.raw.headers),
    auth,
    __validationIssues: validationIssues,
  };

  if (auth?.isAuthenticated) {
    req.jwtDecoded = { userId: auth.userId };
    if (auth.type === 'eventBasic') {
      req.eventId = auth.eventId;
    }
  }

  if (file) {
    req.file = file;
  }

  return req;
}

function applySchema<T extends z.ZodTypeAny>(
  req: EventRouteRequest,
  value: unknown,
  schema: T | undefined,
  target: 'params' | 'query' | 'body',
) {
  if (!schema) {
    return;
  }

  const parsed = schema.safeParse(value);

  if (!parsed.success) {
    req.__validationIssues.push(...toValidationIssues(parsed.error));
    return;
  }

  req[target] = parsed.data as any;
}

function getValidationResult(req: EventRouteRequest) {
  return {
    isEmpty: () => req.__validationIssues.length === 0,
    array: () => req.__validationIssues,
  };
}

function getNumericJwtUserId(req: EventRouteRequest) {
  const rawUserId = req.jwtDecoded?.userId;
  if (typeof rawUserId === 'number') {
    return Number.isFinite(rawUserId) ? rawUserId : null;
  }

  if (typeof rawUserId === 'string' && rawUserId.trim() !== '') {
    const parsedUserId = Number(rawUserId);
    return Number.isFinite(parsedUserId) ? parsedUserId : null;
  }

  return null;
}

function normalizeOptionalCoordinate(
  value: unknown,
  fieldName: 'latitude' | 'longitude',
): number | null | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === '' || value === null) {
    return null;
  }

  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    throw new ValidationError(`Invalid ${fieldName}. Expected numeric value.`);
  }

  return numericValue === 0 ? null : numericValue;
}

function normalizeOptionalIntegerField(
  value: unknown,
  fieldName: string,
): number | null | undefined {
  if (value === '' || value === null) {
    return null;
  }

  const numericValue = Number(value);

  if (!Number.isInteger(numericValue)) {
    throw new ValidationError(`Invalid ${fieldName}. Expected integer value.`);
  }

  return numericValue;
}

function normalizeOptionalDateField(value: unknown, fieldName: string): Date | null | undefined {
  if (value === '' || value === null) {
    return null;
  }

  const dateValue = new Date(String(value));

  if (Number.isNaN(dateValue.getTime())) {
    throw new ValidationError(`Invalid ${fieldName}. Expected ISO datetime value.`);
  }

  return dateValue;
}

function parseOptionalIsoDateTime(value: string | null | undefined): Date | null | undefined {
  if (typeof value === 'undefined') {
    return undefined;
  }

  if (value === null) {
    return null;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const parsed = new Date(trimmed);
  if (!Number.isFinite(parsed.getTime())) {
    throw new ValidationError('Invalid datetime value.');
  }

  return parsed;
}

function serializeEventDateForResponse(date: Date) {
  return formatUtcDateTimeRfc3339(date) ?? date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

async function syncExternalResultsStateForEvent(params: {
  eventId: string;
  externalSource: 'ORIS' | 'EVENTOR' | null | undefined;
  externalEventId: string | null | undefined;
  reset: boolean;
}) {
  const normalizedExternalEventId = params.externalEventId?.trim();
  const hasExternalLink = Boolean(params.externalSource && normalizedExternalEventId);

  if (!hasExternalLink || !params.externalSource) {
    await appPrisma.eventExternalResultsSyncState.deleteMany({
      where: {
        eventId: params.eventId,
      },
    });
    return;
  }

  await appPrisma.eventExternalResultsSyncState.upsert({
    where: {
      eventId: params.eventId,
    },
    create: {
      eventId: params.eventId,
      provider: params.externalSource,
    },
    update: params.reset
      ? {
          provider: params.externalSource,
          lastCheckedAt: null,
          lastSuccessfulCheckAt: null,
          lastDetectedOfficialAt: null,
          lastStatus: 'PENDING',
          lastError: null,
        }
      : {
          provider: params.externalSource,
        },
  });
}

function logSecureRouteResult(c: Context<AppBindings>, statusCode: number) {
  const details = {
    method: c.req.method,
    path: c.req.path,
    statusCode,
  };

  if (statusCode >= 500) {
    logEndpoint(c, 'error', 'Secure event endpoint failed', details);
    return;
  }

  if (statusCode >= 400) {
    logEndpoint(c, 'warn', 'Secure event endpoint rejected request', details);
    return;
  }

  const method = c.req.method.toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    logEndpoint(c, 'info', 'Secure event endpoint completed', details);
  }
}

async function authorizeEventOwnerOrAdmin(
  req: EventRouteRequest,
  res: RouteJsonResponder,
  eventId: string,
  options?: EventOwnerOptions,
) {
  try {
    const ownership = await ensureEventOwnerOrAdmin(prisma, req.auth, eventId, options);
    return { ok: true as const, ...ownership };
  } catch (error) {
    if (isAuthzError(error)) {
      return {
        ok: false as const,
        response: res.status(error.statusCode).json(errorResponse(error.message, error.statusCode)),
      };
    }

    throw error;
  }
}

function routeWithValidation(
  options: EventRouteOptions,
  handler: EventRouteHandler,
): Handler<AppBindings>;
function routeWithValidation(handler: EventRouteHandler): Handler<AppBindings>;
function routeWithValidation(
  first: EventRouteOptions | EventRouteHandler,
  second?: EventRouteHandler,
): Handler<AppBindings> {
  const options = typeof first === 'function' ? {} : first;
  const handler = typeof first === 'function' ? first : second;

  if (!handler) {
    throw new Error('routeWithValidation: missing handler');
  }

  return async (c) => {
    const req = await buildEventRouteRequest(
      c,
      options.bodyMode ?? 'auto',
      options.rejectMalformedJson,
    );
    const res = createRouteJsonResponder(c);

    applySchema(req, req.params, options.paramsSchema, 'params');
    applySchema(req, req.query, options.querySchema, 'query');
    applySchema(req, req.body, options.bodySchema, 'body');

    const response = await handler({ c, req, res });

    let finalResponse: Response;
    if (response instanceof Response) {
      finalResponse = response;
    } else if (response === undefined) {
      finalResponse = res.json(null);
    } else if (typeof response === 'string') {
      finalResponse = new Response(response, { status: res.statusCode });
    } else {
      finalResponse = c.json(response as any, res.statusCode as any);
    }

    logSecureRouteResult(c, finalResponse.status);
    return finalResponse;
  };
}

export function registerSecureEventRoutes(router) {
  const eventBodySchema = eventWriteSchema;

  const allowedImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

  const maxImageSizeBytes = 2 * 1024 * 1024;

  function validateImageFile(file?: SecureFile) {
    if (!file) {
      throw new Error('No file uploaded');
    }

    if (!allowedImageTypes.has(file.mimetype)) {
      throw new Error('Invalid image type');
    }

    if (file.size > maxImageSizeBytes) {
      throw new Error('File too large');
    }
  }

  const getImageFormat = (file: SecureFile) => {
    switch (file.mimetype) {
      case 'image/png':
        return 'png';
      case 'image/webp':
        return 'webp';
      case 'image/jpeg':
      default:
        return 'jpeg';
    }
  };

  const getImageExtension = (format: 'png' | 'webp' | 'jpeg') => {
    switch (format) {
      case 'png':
        return '.png';
      case 'webp':
        return '.webp';
      case 'jpeg':
      default:
        return '.jpg';
    }
  };

  const createCompetitorBodySchema = createCompetitorSchema;
  const updateCompetitorBodySchema = updateCompetitorSchema;

  router.post(
    '/import/search',
    routeWithValidation({ bodySchema: eventImportSearchBodySchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(errors.array()));
      }

      try {
        const importedEvents = await searchExternalEvents(req.body);

        return res
          .status(200)
          .json(successResponse('OK', { data: importedEvents }, res.statusCode));
      } catch (error) {
        if (error instanceof ExternalImportError) {
          return res.status(error.statusCode).json(errorResponse(error.message, res.statusCode));
        }

        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  router.post(
    '/import/preview',
    routeWithValidation({ bodySchema: eventImportPreviewBodySchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(errors.array()));
      }

      try {
        const importedEventPreview = await loadExternalEventPreview(req.body);

        return res
          .status(200)
          .json(successResponse('OK', { data: importedEventPreview }, res.statusCode));
      } catch (error) {
        if (error instanceof ExternalImportError) {
          return res.status(error.statusCode).json(errorResponse(error.message, res.statusCode));
        }

        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  router.post(
    '/:eventId/import/sync-official-results',
    routeWithValidation(
      {
        paramsSchema: eventIdParamsSchema,
        bodySchema: eventOfficialResultsSyncBodySchema,
      },
      async ({ req, res }) => {
        const { eventId } = req.params;
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId);

        if (!ownership.ok) {
          return ownership.response;
        }

        try {
          const syncResult = await syncOfficialResultsForEvent(appPrisma, {
            eventId,
            apiKey: req.body.apiKey,
          });

          return res.status(200).json(successResponse('OK', { data: syncResult }, res.statusCode));
        } catch (error) {
          if (error instanceof ExternalImportError) {
            return res.status(error.statusCode).json(errorResponse(error.message, res.statusCode));
          }

          return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
        }
      },
    ),
  );

  // Readable password generator for Node.js backend service
  const generatePassword = (wordCount = 3) => {
    const wordList = [
      'forest',
      'map',
      'rock',
      'boulder',
      'tree',
      'north',
      'east',
      'west',
      'south',
      'start',
      'finish',
      'control',
      'medal',
      'compass',
      'gps',
      'blueberry',
      'hill',
      'knoll',
      'pit',
      'cliff',
      'saddle',
      'cave',
      'lake',
      'waterhole',
      'stream',
      'river',
      'ditch',
      'marsh',
      'spring',
      'clearing',
      'thicket',
      'road',
      'ride',
      'path',
      'fence',
      'canopy',
    ];

    // Ensure wordCount is a positive integer greater than 0
    if (!Number.isInteger(wordCount) || wordCount < 1) {
      throw new Error('wordCount must be a positive integer');
    }

    let password = '';
    for (let i = 0; i < wordCount; i++) {
      const randomIndex = Math.floor(Math.random() * wordList.length);
      password += wordList[randomIndex] + (i < wordCount - 1 ? '-' : '');
    }

    const randomNumber = Math.floor(Math.random() * 100);
    const symbols = '!@#$%^&*';
    const randomSymbol = symbols.charAt(Math.floor(Math.random() * symbols.length));

    return `${password}${randomNumber}${randomSymbol}`;
  };

  /**
   * @swagger
   * /rest/v1/events:
   *  post:
   *    summary: Create a new event
   *    description: This route creates a new event. The event data should be sent in the request body (typically in JSON format).
   *    tags:
   *      - Events
   *    security:
   *      - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *      - in: header
   *        name: Idempotency-Key
   *        required: false
   *        schema:
   *          type: string
   *          minLength: 1
   *          maxLength: 255
   *        description: "1–255 visible ASCII characters, scoped by user. A retry with the same key and body within 24 hours returns the stored response instead of creating a second event; the same key with another body is 409."
   *    requestBody:
   *      required: true
   *      content:
   *        application/json:
   *          schema:
   *            type: object
   *            required:
   *              - name
   *              - date
   *              - timezone
   *              - organizer
   *              - location
   *              - zeroTime
   *              - sportId
   *              - countryCode
   *            properties:
   *              name:
   *                type: string
   *                description: The name of the event.
   *              date:
   *                type: string
   *                format: date-time
   *                description: The date and time of the event (ISO 8601 format).
   *              timezone:
   *                type: string
   *                description: "Time zone identifier based on the IANA database (e.g., 'Europe/Prague'). Used to correctly localize event times."
   *                example: "Europe/Prague"
   *              organizer:
   *                type: string
   *                description: The name of the event organizer.
   *              location:
   *                type: string
   *                description: The location where the event will take place.
   *              latitude:
   *                type: number
   *                format: float
   *                description: "Geographical latitude of the event location, ranging from -90 to 90 degrees."
   *                example: 50.0755
   *              longitude:
   *                type: number
   *                format: float
   *                description: "Geographical longitude of the event location, ranging from -180 to 180 degrees."
   *                example: 14.4378
   *              countryCode:
   *                type: string
   *                description: Optional 2-character country code. Must exist in the table of countries.
   *                minLength: 2
   *                maxLength: 2
   *                example: US
   *              zeroTime:
   *                type: string
   *                pattern: '^([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d)?$'
   *                description: Event start time in UTC (HH:mm or HH:mm:ss).
   *              published:
   *                type: boolean
   *                description: Whether the event is published or not.
   *              sportId:
   *                type: integer
   *                description: The ID of the sport associated with the event.
   *              ranking:
   *                type: boolean
   *                description: Optional boolean flag for ranking status.
   *                example: true
   *              coefRanking:
   *                type: number
   *                format: float
   *                description: Optional ranking coefficient (float number).
   *                example: 1.05
   *              eventFormat:
   *                type: string
   *                enum: [Standard, ScoreO]
   *                description: Optional competition format.
   *                example: Standard
   *              defaultStartMode:
   *                type: string
   *                enum: [StartList, MassStart, PursuitStart, WaveStart, FreeStart]
   *                description: Optional default start mode for the event.
   *                example: StartList
   *              timingPrecision:
   *                type: string
   *                enum: [SECONDS, TENTHS, HUNDREDTHS]
   *                description: "Official time precision. The event ruleset may restrict it (CZ OB: SECONDS only)."
   *                example: SECONDS
   *              dataSource:
   *                type: string
   *                enum: [OFEED, ORIS, QUICKEVENT, MEOS, IOF_XML]
   *                description: "Optional system of record (ADR 0022), set in the same transaction as the event and audited. ORIS needs externalSource ORIS with externalEventId. Omitted: the event stays unconfigured as before. Updates ignore it; use the GraphQL mutation setEventDataSource."
   *                example: QUICKEVENT
   *    responses:
   *      200:
   *        description: Event created successfully
   *      401:
   *        description: Not authenticated (missing or invalid Bearer token)
   *      409:
   *        description: Idempotency-Key reused with a different request body
   *      422:
   *        description: "Validation Error (including an unknown dataSource, ORIS without an ORIS link, or a malformed Idempotency-Key)"
   *      500:
   *        description: Internal Server Error
   *    securitySchemes:
   *      bearerAuth:
   *        type: http
   *        scheme: bearer
   *        bearerFormat: JWT
   */
  router.post(
    '/',
    routeWithValidation({ bodySchema: eventBodySchema }, async ({ c, req, res }) => {
      // Destructure the body object to create variables
      const {
        name,
        date,
        timezone,
        organizer,
        location,
        latitude,
        longitude,
        countryCode,
        zeroTime,
        ranking,
        coefRanking,
        discipline,
        eventFormat,
        defaultStartMode,
        timingPrecision,
        published,
        sportId,
        externalSource,
        externalEventId,
        entriesOpenAt,
        entriesCloseAt,
        currency,
        vatPayer,
        vatRate,
        lateEntryFeePercent,
        splitPublicationMode,
        splitPublicationAt,
        resultsOfficialManuallySetAt,
        dataSource,
      } = req.body;

      const userId = getNumericJwtUserId(req);
      if (!userId) {
        return res.status(401).json(errorResponse('Unauthorized', res.statusCode));
      }

      // The body is parsed against eventWriteSchema; refuse it before any write.
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(errors.array()));
      }

      //TODO: Check user permissions

      // Everything went fine.
      try {
        const parsedEntriesOpenAt = parseOptionalIsoDateTime(entriesOpenAt);
        const parsedEntriesCloseAt = parseOptionalIsoDateTime(entriesCloseAt);
        const parsedSplitPublicationAt = parseOptionalIsoDateTime(splitPublicationAt);
        const parsedResultsOfficialManuallySetAt = parseOptionalIsoDateTime(
          resultsOfficialManuallySetAt,
        );
        const eventDateTime = combineEventDateWithZeroTime(date, zeroTime);
        if (!eventDateTime) {
          throw new ValidationError('Invalid event date or zero time.');
        }

        let resolvedCurrencyId: number | undefined;
        if (currency) {
          const currencyRecord = await appPrisma.currency.findUnique({
            where: { iso4217Alpha3: currency },
          });
          if (!currencyRecord) {
            throw new ValidationError(`Currency '${currency}' not found.`);
          }
          resolvedCurrencyId = currencyRecord.id;
        }

        // The event, its data source (ADR 0022) and the stored response of an
        // Idempotency-Key commit together: a retry never creates a second event.
        const response = await idempotentEventCreate(
          c,
          appPrisma,
          { userId, body: req.body },
          async (tx) => {
            const createdEvent = await tx.event.create({
              data: {
                name,
                date: eventDateTime,
                timezone,
                organizer,
                location,
                latitude,
                longitude,
                countryId: countryCode,
                ranking,
                coefRanking,
                discipline,
                ...(typeof eventFormat !== 'undefined' ? { eventFormat } : {}),
                ...(typeof defaultStartMode !== 'undefined' ? { defaultStartMode } : {}),
                ...(typeof timingPrecision !== 'undefined' ? { timingPrecision } : {}),
                published,
                sportId,
                externalSource,
                externalEventId,
                entriesOpenAt: parsedEntriesOpenAt,
                entriesCloseAt: parsedEntriesCloseAt,
                ...(typeof resolvedCurrencyId !== 'undefined'
                  ? { currencyId: resolvedCurrencyId }
                  : {}),
                ...(typeof vatPayer !== 'undefined' ? { vatPayer } : {}),
                ...(typeof vatRate !== 'undefined' ? { vatRate } : {}),
                ...(typeof lateEntryFeePercent !== 'undefined' ? { lateEntryFeePercent } : {}),
                ...(typeof splitPublicationMode !== 'undefined'
                  ? {
                      splitPublicationMode,
                      splitPublicationAt:
                        splitPublicationMode === 'SCHEDULED' ? parsedSplitPublicationAt : null,
                    }
                  : {}),
                resultsOfficialManuallySetAt: externalSource
                  ? null
                  : parsedResultsOfficialManuallySetAt,
                createdById: userId,
              },
            });
            // The owner membership commits atomically with the event (ADR 0034).
            await grantEventOwnership(tx, { eventId: createdEvent.id, userId });

            if (dataSource !== undefined) {
              // A new event holds no imported data, so only the ORIS link can refuse it.
              await applyEventDataSource(
                tx,
                { userId, organizationId: null },
                createdEvent.id,
                dataSource,
              );
            }
            return {
              eventId: createdEvent.id,
              response: res.status(200).json(
                successResponse(
                  'OK',
                  {
                    data: {
                      ...createdEvent,
                      dataSource: dataSource ?? null,
                      relay: isRelayDiscipline(createdEvent.discipline),
                      date: serializeEventDateForResponse(createdEvent.date),
                      zeroTime: normalizeUtcTimeString(createdEvent.date),
                    },
                  },
                  res.statusCode,
                ),
              ),
            };
          },
        );

        // After the commit; idempotent, so a replay may run it again.
        if (response.ok) {
          const created = (await response.clone().json()) as {
            results?: { data?: { id?: string } };
          };
          const createdId = created.results?.data?.id;
          if (createdId) {
            await syncExternalResultsStateForEvent({
              eventId: createdId,
              externalSource,
              externalEventId,
              reset: false,
            });
          }
        }
        return response;
      } catch (error) {
        if (error instanceof ValidationError) {
          return res.status(422).json(validationResponse(error.message, res.statusCode));
        } else if (error instanceof ConflictError) {
          return res.status(409).json(errorResponse(error.message, 409, error.errorCode));
        } else if (error instanceof AuthenticationError) {
          return res.status(401).json(errorResponse(error.message, res.statusCode));
        }
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/image:
   *  post:
   *    summary: Upload event featured image
   *    description: Upload an image and store its key on the event.
   *    tags:
   *      - Events
   *    security:
   *      - bearerAuth: []
   *    parameters:
   *      - in: path
   *        name: eventId
   *        required: true
   *        description: The ID of the event to update.
   *        schema:
   *          type: string
   *    requestBody:
   *      required: true
   *      content:
   *        multipart/form-data:
   *          schema:
   *            type: object
   *            required:
   *              - file
   *            properties:
   *              file:
   *                type: string
   *                format: binary
   *    responses:
   *      200:
   *        description: Image uploaded successfully
   *      401:
   *        description: Not authenticated
   *      403:
   *        description: Not authorized
   *      404:
   *        description: Event not found
   *      422:
   *        description: Validation Error
   *      500:
   *        description: Internal Server Error
   */
  router.post(
    '/:eventId/image',
    routeWithValidation(
      { paramsSchema: eventIdParamsSchema, bodyMode: 'form' },
      async ({ c, req, res }) => {
        try {
          validateImageFile(req.file);
        } catch (error) {
          return res
            .status(422)
            .json(
              validationResponse(
                error instanceof Error ? error.message : 'Validation error',
                res.statusCode,
              ),
            );
        }

        const { eventId } = req.params;
        const uploadedFile = req.file as SecureFile;

        try {
          await requireEventOwnerOrAdmin(prisma, req.auth, eventId);

          const format = getImageFormat(uploadedFile);
          const prefix = `events/${eventId}/featured-`;

          const existingEvent = await appPrisma.event.findUnique({
            where: { id: eventId },
            select: { featuredImageKey: true },
          });

          const ext = getImageExtension(format);
          const key = `${prefix}${Date.now()}${ext}`;

          const baseImage = sharp(uploadedFile.buffer)
            .rotate()
            .trim()
            .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true });

          const resizedBuffer =
            format === 'png'
              ? await baseImage.png({ compressionLevel: 9 }).toBuffer()
              : await baseImage.toFormat(format, { quality: 80 }).toBuffer();

          const contentType = `image/${format === 'jpeg' ? 'jpeg' : format}`;

          await putPublicObject({
            key,
            body: resizedBuffer,
            contentType,
          });

          await prisma.event.update({
            where: { id: eventId },
            data: { featuredImageKey: key, updatedAt: new Date() },
          });

          if (existingEvent?.featuredImageKey && existingEvent.featuredImageKey !== key) {
            await deletePublicObject(existingEvent.featuredImageKey);
          }

          return res
            .status(200)
            .json(successResponse('OK', { featuredImageKey: key }, res.statusCode));
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Internal Server Error';
          if (message === 'Event not found') {
            return res.status(404).json(errorResponse(message, res.statusCode));
          }
          if (message.startsWith('Unauthorized') || message === 'Not authorized for this event') {
            return res.status(403).json(errorResponse(message, res.statusCode));
          }
          return res.status(500).json(errorResponse(message, res.statusCode));
        }
      },
    ),
  );

  router.post(
    '/:eventId/rental-cards/import',
    routeWithValidation(
      { paramsSchema: eventIdParamsSchema, bodyMode: 'form' },
      async ({ req, res }) => {
        const { eventId } = req.params;
        const uploadedFile = req.file as SecureFile | undefined;

        if (!uploadedFile) {
          return res.status(422).json(validationResponse('No file uploaded', res.statusCode));
        }

        if (uploadedFile.size > 200_000) {
          return res
            .status(422)
            .json(
              validationResponse('File is too large. Allowed size is up to 200KB', res.statusCode),
            );
        }

        try {
          const result = await importEventRentalCardsFromCsv(
            appPrisma,
            req.auth,
            eventId,
            uploadedFile.buffer.toString('utf-8'),
          );

          return res.status(200).json(successResponse('OK', result, res.statusCode));
        } catch (error) {
          if (error instanceof ValidationError) {
            return res.status(422).json(validationResponse(error.message, res.statusCode));
          }
          const message = error instanceof Error ? error.message : 'Internal Server Error';
          if (message === 'Event not found') {
            return res.status(404).json(errorResponse(message, res.statusCode));
          }
          if (message.startsWith('Unauthorized') || message === 'Not authorized for this event') {
            return res.status(403).json(errorResponse(message, res.statusCode));
          }
          return res.status(500).json(errorResponse(message, res.statusCode));
        }
      },
    ),
  );

  router.patch(
    '/:eventId/rental-cards/:cardNumber/returned',
    routeWithValidation(
      {
        paramsSchema: eventRentalCardParamsSchema,
        bodySchema: updateEventRentalCardReturnedBodySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(errors.array(), res.statusCode));
        }

        const { eventId, cardNumber } = req.params;

        try {
          const rentalCard = await updateEventRentalCardReturned(appPrisma, req.auth, {
            eventId,
            cardNumber,
            returned: req.body.returned,
          });
          return res
            .status(200)
            .json(
              successResponse(
                'Rental card returned status updated',
                { data: rentalCard },
                res.statusCode,
              ),
            );
        } catch (error) {
          if (error instanceof NotFoundError) {
            return res.status(404).json(errorResponse(error.message, res.statusCode));
          }
          if (error instanceof ValidationError) {
            return res.status(422).json(validationResponse(error.message, res.statusCode));
          }
          if (isAuthzError(error)) {
            return res.status(error.statusCode).json(errorResponse(error.message, res.statusCode));
          }
          logEndpoint(req.c, 'error', 'Rental card returned status update failed', {
            eventId,
            cardNumber,
            ...getErrorDetails(error),
          });
          return res
            .status(500)
            .json(errorResponse('Failed to update rental card returned status', res.statusCode));
        }
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/image:
   *  delete:
   *    summary: Delete event featured image
   *    description: Remove the event's featured image and delete it from storage.
   *    tags:
   *      - Events
   *    security:
   *      - bearerAuth: []
   *    parameters:
   *      - in: path
   *        name: eventId
   *        required: true
   *        description: The ID of the event to update.
   *        schema:
   *          type: string
   *    responses:
   *      200:
   *        description: Image removed successfully
   *      401:
   *        description: Not authenticated
   *      403:
   *        description: Not authorized
   *      404:
   *        description: Event not found
   *      500:
   *        description: Internal Server Error
   */
  router.delete(
    '/:eventId/image',
    routeWithValidation({ paramsSchema: eventIdParamsSchema }, async ({ req, res }) => {
      const { eventId } = req.params;

      try {
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId);

        if (!ownership.ok) {
          return ownership.response;
        }

        const existingEvent = await appPrisma.event.findUnique({
          where: { id: eventId },
          select: { featuredImageKey: true },
        });

        await prisma.event.update({
          where: { id: eventId },
          data: { featuredImageKey: null, updatedAt: new Date() },
        });

        if (existingEvent?.featuredImageKey) {
          await deletePublicObject(existingEvent.featuredImageKey);
        }

        return res
          .status(200)
          .json(successResponse('OK', { featuredImageKey: null }, res.statusCode));
      } catch (error) {
        logEndpoint(req.c, 'error', 'Delete event featured image failed', {
          eventId,
          ...getErrorDetails(error),
        });
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  router.patch(
    '/:eventId/slug',
    routeWithValidation(
      {
        paramsSchema: eventIdParamsSchema,
        bodySchema: updateEventSlugBodySchema,
      },
      async ({ c, req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(errors.array(), res.statusCode));
        }

        const { eventId } = req.params;

        try {
          const updatedEvent = await updateEventSlug(appPrisma, req.auth, eventId, req.body.slug);

          return res.status(200).json(
            successResponse(
              'OK',
              {
                data: {
                  id: updatedEvent.id,
                  slug: updatedEvent.slug,
                },
              },
              res.statusCode,
            ),
          );
        } catch (error) {
          if (error instanceof ValidationError) {
            return res.status(422).json(validationResponse(error.message, res.statusCode));
          }

          if (error instanceof AuthenticationError) {
            return res.status(401).json(errorResponse(error.message, res.statusCode));
          }

          logEndpoint(c, 'error', 'Event slug update failed', getErrorDetails(error));
          return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
        }
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}:
   *  put:
   *    summary: Edit an existing event
   *    description: This route updates an existing event. The event ID is passed in the URL, and the updated event data should be sent in the request body (typically in JSON format).
   *    tags:
   *      - Events
   *    security:
   *      - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *      - in: path
   *        name: eventId
   *        required: true
   *        description: The ID of the event to update.
   *        schema:
   *          type: integer
   *    requestBody:
   *      required: true
   *      content:
   *        application/json:
   *          schema:
   *            type: object
   *            required:
   *              - name
   *              - date
   *              - timezone
   *              - organizer
   *              - location
   *              - zeroTime
   *              - sportId
   *            properties:
   *              name:
   *                type: string
   *                description: The name of the event.
   *              date:
   *                type: string
   *                format: date-time
   *                description: The date and time of the event (ISO 8601 format).
   *              timezone:
   *                type: string
   *                description: "Time zone identifier based on the IANA database (e.g., 'Europe/Prague'). Used to correctly localize event times."
   *                example: "Europe/Prague"
   *              organizer:
   *                type: string
   *                description: The name of the event organizer.
   *              location:
   *                type: string
   *                description: The location where the event will take place.
   *              latitude:
   *                type: number
   *                format: float
   *                description: "Geographical latitude of the event location, ranging from -90 to 90 degrees."
   *                example: 50.0755
   *              longitude:
   *                type: number
   *                format: float
   *                description: "Geographical longitude of the event location, ranging from -180 to 180 degrees."
   *                example: 14.4378
   *              country:
   *                type: string
   *                description: Optional 2-character country code. Must exist in the table of countries.
   *                minLength: 2
   *                maxLength: 2
   *                example: US
   *              zeroTime:
   *                type: string
   *                pattern: '^([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d)?$'
   *                description: Event start time in UTC (HH:mm or HH:mm:ss).
   *              published:
   *                type: boolean
   *                description: Whether the event is published or not.
   *              sportId:
   *                type: integer
   *                description: The ID of the sport associated with the event.
   *              ranking:
   *                type: boolean
   *                description: Optional boolean flag for ranking status.
   *                example: true
   *              coefRanking:
   *                type: number
   *                format: float
   *                description: Optional ranking coefficient (float number).
   *                example: 1.05
   *              eventFormat:
   *                type: string
   *                enum: [Standard, ScoreO]
   *                description: Optional competition format.
   *                example: Standard
   *              defaultStartMode:
   *                type: string
   *                enum: [StartList, MassStart, PursuitStart, WaveStart, FreeStart]
   *                description: Optional default start mode for the event.
   *                example: StartList
   *              timingPrecision:
   *                type: string
   *                enum: [SECONDS, TENTHS, HUNDREDTHS]
   *                description: "Official time precision. The event ruleset may restrict it (CZ OB: SECONDS only)."
   *                example: SECONDS
   *    responses:
   *      200:
   *        description: Event updated successfully
   *      401:
   *        description: Not authenticated (missing or invalid Bearer token)
   *      422:
   *        description: Validation Error
   *      404:
   *        description: Event not found
   *      500:
   *        description: Internal Server Error
   *    securitySchemes:
   *      bearerAuth:
   *        type: http
   *        scheme: bearer
   *        bearerFormat: JWT
   */
  router.put(
    '/:eventId',
    routeWithValidation(
      { paramsSchema: eventIdParamsSchema, bodySchema: eventBodySchema },
      async ({ c, req, res }) => {
        const { eventId } = req.params;
        const {
          name,
          date,
          timezone,
          organizer,
          location,
          latitude,
          longitude,
          countryCode,
          country,
          zeroTime,
          ranking,
          coefRanking,
          discipline,
          eventFormat,
          defaultStartMode,
          timingPrecision,
          published,
          sportId,
          externalSource,
          externalEventId,
          entriesOpenAt,
          entriesCloseAt,
          currency,
          vatPayer,
          vatRate,
          lateEntryFeePercent,
          splitPublicationMode,
          splitPublicationAt,
          resultsOfficialManuallySetAt,
        } = req.body;

        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          eventNotFoundMessage: 'Event not found',
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        try {
          const parsedEntriesOpenAt = parseOptionalIsoDateTime(entriesOpenAt);
          const parsedEntriesCloseAt = parseOptionalIsoDateTime(entriesCloseAt);
          const parsedSplitPublicationAt = parseOptionalIsoDateTime(splitPublicationAt);
          const parsedResultsOfficialManuallySetAt = parseOptionalIsoDateTime(
            resultsOfficialManuallySetAt,
          );
          const eventDateTime = combineEventDateWithZeroTime(date, zeroTime);
          if (!eventDateTime) {
            throw new ValidationError('Invalid event date or zero time.');
          }

          // TODO: Add permission checks to ensure the user is allowed to edit the event

          // 🔥 Normalize latitude and longitude
          const dbLatitude = normalizeOptionalCoordinate(latitude, 'latitude');
          const dbLongitude = normalizeOptionalCoordinate(longitude, 'longitude');

          let resolvedCurrencyId: number | undefined;
          if (currency) {
            const currencyRecord = await appPrisma.currency.findUnique({
              where: { iso4217Alpha3: currency },
            });
            if (!currencyRecord) {
              throw new ValidationError(`Currency '${currency}' not found.`);
            }
            resolvedCurrencyId = currencyRecord.id;
          }

          const existingEvent = await prisma.event.findUnique({
            where: { id: eventId },
            select: {
              externalSource: true,
              externalEventId: true,
              rulesetId: true,
              rulesetVersion: true,
            },
          });
          if (existingEvent && typeof timingPrecision !== 'undefined') {
            assertTimingPrecisionAllowed(existingEvent, timingPrecision);
          }
          const existingExternalEventId = existingEvent?.externalEventId?.trim() ?? null;
          const normalizedExternalEventId = externalEventId?.trim() ?? null;
          const externalLinkChanged =
            existingEvent?.externalSource !== (externalSource ?? null) ||
            existingExternalEventId !== normalizedExternalEventId;
          const hasExternalLink = Boolean(externalSource && normalizedExternalEventId);

          const updatedEvent = await appPrisma.event.update({
            where: { id: eventId },
            data: {
              name,
              date: eventDateTime,
              timezone,
              organizer,
              location,
              latitude: dbLatitude,
              longitude: dbLongitude,
              countryId: countryCode ?? country,
              ranking,
              coefRanking,
              discipline,
              ...(typeof eventFormat !== 'undefined' ? { eventFormat } : {}),
              ...(typeof defaultStartMode !== 'undefined' ? { defaultStartMode } : {}),
              ...(typeof timingPrecision !== 'undefined' ? { timingPrecision } : {}),
              published,
              sportId,
              externalSource,
              externalEventId,
              entriesOpenAt: parsedEntriesOpenAt,
              entriesCloseAt: parsedEntriesCloseAt,
              ...(typeof resolvedCurrencyId !== 'undefined'
                ? { currencyId: resolvedCurrencyId }
                : {}),
              ...(typeof vatPayer !== 'undefined' ? { vatPayer } : {}),
              ...(typeof vatRate !== 'undefined' ? { vatRate } : {}),
              ...(typeof lateEntryFeePercent !== 'undefined' ? { lateEntryFeePercent } : {}),
              ...(typeof splitPublicationMode !== 'undefined'
                ? {
                    splitPublicationMode,
                    splitPublicationAt:
                      splitPublicationMode === 'SCHEDULED' ? parsedSplitPublicationAt : null,
                  }
                : {}),
              resultsOfficialManuallySetAt: hasExternalLink
                ? null
                : parsedResultsOfficialManuallySetAt,
              ...(externalLinkChanged
                ? {
                    resultsOfficialAt: null,
                  }
                : {}),
            },
          });

          await syncExternalResultsStateForEvent({
            eventId,
            externalSource,
            externalEventId,
            reset: externalLinkChanged,
          });

          return res.status(200).json(
            successResponse(
              'OK',
              {
                data: {
                  ...updatedEvent,
                  relay: isRelayDiscipline(updatedEvent.discipline),
                  date: serializeEventDateForResponse(updatedEvent.date),
                  zeroTime: normalizeUtcTimeString(updatedEvent.date),
                },
              },
              res.statusCode,
            ),
          );
        } catch (error) {
          if (error instanceof ValidationError) {
            return res.status(422).json(validationResponse(error.message, res.statusCode));
          } else if (error instanceof AuthenticationError) {
            return res.status(401).json(errorResponse(error.message, res.statusCode));
          }
          logEndpoint(c, 'error', 'Event update failed', getErrorDetails(error));
          return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
        }
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}:
   *  delete:
   *    summary: Delete an event
   *    description: Deletes the event specified by the event ID.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: The ID of the event to delete.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Event successfully deleted
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Forbidden - Not enough permissions
   *        404:
   *          description: Event not found
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   *    securitySchemes:
   *      bearerAuth:
   *        type: http
   *        scheme: bearer
   *        bearerFormat: JWT
   */
  router.delete(
    '/:eventId',
    routeWithValidation({ paramsSchema: eventIdParamsSchema }, async ({ req, res }) => {
      const { eventId } = req.params;

      // TODO: Add permission check to ensure the user can delete this event

      try {
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          select: { featuredImageKey: true },
          eventNotFoundStatus: 403,
          eventNotFoundMessage: 'Event not found',
          forbiddenStatus: 403,
          forbiddenMessage: 'Event not found',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        await deleteAllEventData(eventId);

        try {
          await deletePublicObjectsByPrefix(`events/${eventId}/`);
        } catch (storageError) {
          logEndpoint(
            req.c,
            'warn',
            'Failed to delete event assets from storage during event deletion',
            {
              eventId,
              ...getErrorDetails(storageError),
            },
          );
        }

        // EventExternalResultsSyncState has no DB-level cascade; delete it before the event row.
        await prisma.eventExternalResultsSyncState.deleteMany({ where: { eventId } });

        await prisma.event.delete({
          where: { id: eventId },
        });

        return res
          .status(200)
          .json(successResponse('Event successfully deleted', {}, res.statusCode));
      } catch (error) {
        if (error instanceof ConflictError) {
          return res.status(409).json(errorResponse(error.message, res.statusCode));
        }
        if (error instanceof ValidationError) {
          return res.status(422).json(validationResponse(error.message, res.statusCode));
        } else if (error instanceof AuthenticationError) {
          return res.status(401).json(errorResponse(error.message, res.statusCode));
        }
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/generate-password:
   *  post:
   *    summary: Set or create an event password
   *    description: Creates and stores an event password for an event.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: body
   *         name: eventId
   *         required: true
   *         description: The ID of the event for which to create the password.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Event password successfully stored
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Forbidden - Not enough permissions
   *        404:
   *          description: Event not found
   *        500:
   *          description: Internal Server Error
   */

  router.post(
    '/generate-password',
    routeWithValidation({ bodySchema: generatePasswordBodySchema }, async ({ req, res }) => {
      const { eventId } = req.body;

      const eventPassword = generatePassword(3);

      // Encrypt the password and passphrase
      const encryptedPassword =
        typeof eventPassword !== 'undefined' ? encodeBase64(encrypt(eventPassword)) : undefined;

      const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
        eventNotFoundStatus: 403,
        eventNotFoundMessage: 'Event not found or you don`t have a permissions',
        forbiddenStatus: 403,
        forbiddenMessage: 'Event not found or you don`t have a permissions',
      });

      if (!ownership.ok) {
        return ownership.response;
      }

      try {
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days from now

        await prisma.eventPassword.upsert({
          where: { eventId }, // eventId must be unique in your schema
          update: {
            password: encryptedPassword, // Update the encrypted password
            expiresAt, // Update the expiration
            updatedAt: new Date(), // Automatically updated
          },
          create: {
            event: { connect: { id: eventId } }, // Connect the existing event by its ID
            password: encryptedPassword, // Store the encrypted password
            expiresAt, // Set the expiration time
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        });

        return res
          .status(200)
          .json(
            successResponse(
              'OK',
              { data: { password: eventPassword, expiresAt: expiresAt } },
              res.statusCode,
            ),
          );
      } catch (error) {
        logEndpoint(req.c, 'error', 'Generate event password failed', {
          eventId,
          ...getErrorDetails(error),
        });
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/revoke-password:
   *  post:
   *    summary: Delete an event password
   *    description: Revoke access to the event via event password.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: body
   *         name: eventId
   *         required: true
   *         description: The ID of the event for which to create the password.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Event password successfully revoked
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Forbidden - Not enough permissions
   *        404:
   *          description: Event not found
   *        500:
   *          description: Internal Server Error
   */

  router.post(
    '/revoke-password',
    routeWithValidation({ bodySchema: generatePasswordBodySchema }, async ({ req, res }) => {
      const { eventId } = req.body;

      const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
        eventNotFoundStatus: 404,
        eventNotFoundMessage: 'Event not found or you don`t have a permissions',
        forbiddenStatus: 404,
        forbiddenMessage: 'Event not found or you don`t have a permissions',
      });

      if (!ownership.ok) {
        return ownership.response;
      }

      try {
        const deletedEventPassword = await prisma.eventPassword.delete({
          where: { eventId }, // eventId must be unique in your schema
        });

        return res
          .status(200)
          .json(successResponse('OK', { data: { ...deletedEventPassword } }, res.statusCode));
      } catch (error) {
        logEndpoint(req.c, 'error', 'Revoke event password failed', {
          eventId,
          ...getErrorDetails(error),
        });
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/password:
   *  get:
   *    summary: Get the event password
   *    description: Retrieve the stored password for an event.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: The ID of the event for which to retrieve the password.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Event password retrieved
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Forbidden - Not enough permissions
   *        404:
   *          description: Event not found
   *        500:
   *          description: Internal Server Error
   */
  router.get(
    '/:eventId/password',
    routeWithValidation({ paramsSchema: eventIdParamsSchema }, async ({ req, res }) => {
      const { eventId } = req.params;

      const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
        eventNotFoundMessage: 'Event not found',
        forbiddenMessage: 'Not authorized',
      });

      if (!ownership.ok) {
        return ownership.response;
      }

      try {
        const eventPassword = await getDecryptedEventPassword(eventId);

        // Check if eventPassword exists, if not, return an empty data object
        const responseData = eventPassword
          ? {
              password: eventPassword.password,
              expiresAt: eventPassword.expiresAt,
            }
          : {}; // Empty object if eventPassword is null or undefined
        return res.status(200).json(
          successResponse(
            'OK',
            {
              data: responseData,
            },
            res.statusCode,
          ),
        );
      } catch (error) {
        if (error instanceof ValidationError) {
          return res.status(422).json(validationResponse(error.message, res.statusCode));
        } else if (error instanceof AuthenticationError) {
          return res.status(401).json(errorResponse(error.message, res.statusCode));
        }
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors/{competitorId}/status-change:
   *  post:
   *    summary: Update competitor status
   *    description: Change competitor status. For example from the start procecudere set status Active or DidNotStart
   *    tags:
   *       - Events
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: String ID of the event to retrieve.
   *         schema:
   *           type: string
   *       - in: path
   *         name: competitorId
   *         required: true
   *         description: ID of the competitor whose status you want to change.
   *         schema:
   *           type: integer
   *       - in: body
   *         name: origin
   *         required: true
   *         description: Origin point from the change comes (e.g. START).
   *         schema:
   *           type: string
   *       - in: body
   *         name: status
   *         required: true
   *         description: New compoetitor status (e.g. Inactive, Active, DidNotStart,  LateStart or Cancelled).
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Return successful message
   *        401:
   *          description: Not authenticated
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   */
  router.post(
    '/:eventId/competitors/:competitorId/status-change',
    routeWithValidation(
      {
        paramsSchema: eventCompetitorParamsSchema,
        bodySchema: stateChangeBodySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(formatErrors(errors)));
        }
        const { eventId, competitorId } = req.params;
        const { status, origin } = req.body;
        const userId = getNumericJwtUserId(req);
        if (!userId) {
          return res.status(401).json(errorResponse('Unauthorized', res.statusCode));
        }

        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        // Everything went fine.
        return idempotentCreate(
          req.c,
          appPrisma,
          {
            eventId,
            userId,
            operation: `status-change:${competitorId}`,
            body: req.body,
          },
          async (transaction) => {
            try {
              const statusChangeMessage = await changeCompetitorStatus(
                eventId,
                parseInt(competitorId),
                origin,
                status,
                userId,
                transaction,
              );
              return res
                .status(200)
                .json(successResponse('OK', { data: statusChangeMessage }, res.statusCode));
            } catch (error) {
              if (error instanceof ValidationError) {
                return res.status(422).json(validationResponse(error.message, res.statusCode));
              } else if (error instanceof AuthenticationError) {
                return res.status(401).json(errorResponse(error.message, res.statusCode));
              }
              return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
            }
          },
        );
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors:
   *  post:
   *    summary: Store a new competitor
   *    description: Add a new competitor to an event's class
   *    tags:
   *       - Events
   *    parameters:
   *      - in: path
   *        name: eventId
   *        required: true
   *        description: String ID of the event.
   *        schema:
   *          type: string
   *    requestBody:
   *      required: true
   *      content:
   *        application/json:
   *          schema:
   *            type: object
   *            required:
   *              - classId
   *              - origin
   *              - firstname
   *              - lastname
   *            oneOf:
   *              - required: [classId]
   *              - required: [classExternalId]
   *            properties:
   *              classId:
   *                type: integer
   *                description: ID of the competitor's class.
   *                example: 5
   *              classExternalId:
   *                type: string
   *                maxLength: 191
   *                description: External identifier of the competitor's class (from import or external system).
   *                example: "182725"
   *              origin:
   *                type: string
   *                description: Origin of the request (e.g., START).
   *                enum: ["START", "FINISH", "IT", "OFFICE"]
   *                example: "START"
   *              firstname:
   *                type: string
   *                description: First name of the competitor.
   *                maxLength: 255
   *                example: "Martin"
   *              lastname:
   *                type: string
   *                description: Last name of the competitor.
   *                maxLength: 255
   *                example: "Krivda"
   *              bibNumber:
   *                type: integer
   *                description: The competitor's bib number.
   *                example: 123
   *              nationality:
   *                type: string
   *                description: 3-letter country code of nationality.
   *                maxLength: 3
   *                example: "CZE"
   *              registration:
   *                type: string
   *                description: Registration number of the competitor.
   *                maxLength: 10
   *                example: "MKR2024"
   *              license:
   *                type: string
   *                description: License type (single character).
   *                maxLength: 1
   *                example: "A"
   *              ranking:
   *                type: integer
   *                description: Ranking position.
   *                example: 7563
   *              rankPointsAvg:
   *                type: integer
   *                description: Average ranking points.
   *                example: 8500
   *              organisation:
   *                type: string
   *                description: Organisation name.
   *                maxLength: 255
   *                example: "K.O.B. Choceň"
   *              shortName:
   *                type: string
   *                description: Short name of the competitor.
   *                maxLength: 10
   *                example: "CHC"
   *              card:
   *                type: integer
   *                description: SI card number.
   *                example: 123456
   *              startTime:
   *                type: string
   *                format: date-time
   *                description: Start time in ISO 8601 format.
   *                example: "2025-04-10T08:30:00Z"
   *              finishTime:
   *                type: string
   *                format: date-time
   *                description: Finish time in ISO 8601 format.
   *                example: null
   *              time:
   *                type: integer
   *                description: Time taken in seconds.
   *                example: null
   *              teamId:
   *                type: integer
   *                description: ID of the competitor's team.
   *                example: null
   *              leg:
   *                type: integer
   *                description: Leg number in relay.
   *                example: null
   *              status:
   *                type: string
   *                description: Status of the competitor.
   *                enum:
   *                  - Inactive
   *                  - Active
   *                  - DidNotStart
   *                  - Finished
   *                  - OK
   *                  - MissingPunch
   *                  - Disqualified
   *                  - DidNotFinish
   *                  - OverTime
   *                  - SportingWithdrawal
   *                  - NotCompeting
   *                  - Moved
   *                  - MovedUp
   *                  - DidNotEnter
   *                  - Cancelled
   *                example: "Inactive"
   *              lateStart:
   *                type: boolean
   *                description: Whether the competitor had a late start.
   *                example: false
   *              note:
   *                type: string
   *                description: Additional notes about the competitor.
   *                maxLength: 255
   *                example: "Elite runner"
   *              externalId:
   *                type: string
   *                description: ID of the main source system.
   *                maxLength: 191
   *                example: "27"
   *              splits:
   *                type: array
   *                description: List of split times (controls visited by the competitor).
   *                items:
   *                  type: object
   *                  properties:
   *                    controlCode:
   *                      type: integer
   *                      description: Code of the control point.
   *                      example: 31
   *                    time:
   *                      type: integer
   *                      nullable: true
   *                      description: Time (in seconds or milliseconds) the competitor reached the control. Can be null if unknown.
   *                      example: 125
   *    responses:
   *        200:
   *          description: Successfully stored a new competitor.
   *        401:
   *          description: Not authenticated.
   *        403:
   *          description: User not authorized to add a competitor to this event.
   *        422:
   *          description: Validation Error.
   *        500:
   *          description: Internal Server Error.
   */
  router.post(
    '/:eventId/competitors',
    routeWithValidation(
      {
        paramsSchema: eventIdParamsSchema,
        bodySchema: createCompetitorBodySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(errors.array()));
        }

        const { eventId } = req.params;
        const userId = getNumericJwtUserId(req);
        if (!userId) {
          return res.status(401).json(errorResponse('Unauthorized', res.statusCode));
        }
        const { origin, classExternalId } = req.body;

        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          eventNotFoundStatus: 404,
          eventNotFoundMessage: 'Event not found',
          forbiddenStatus: 403,
          forbiddenMessage: 'Not authorized to add a competitor',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        return idempotentCreate(
          req.c,
          appPrisma,
          {
            eventId,
            userId,
            operation: 'competitors',
            body: req.body,
          },
          async (transaction) => {
            try {
              if (classExternalId) {
                try {
                  const dbClassResponse = await (transaction?.tx ?? prisma).class.findFirst({
                    where: {
                      eventId: eventId,
                      externalId: classExternalId,
                    },
                    select: {
                      id: true,
                    },
                  });

                  if (!dbClassResponse) {
                    return res.status(404).json(errorResponse('Class not found', res.statusCode));
                  }
                  req.body.classId = dbClassResponse.id;
                } catch (error) {
                  logEndpoint(
                    req.c,
                    'error',
                    'Class lookup by externalId failed on competitor create',
                    {
                      eventId,
                      classExternalId,
                      ...getErrorDetails(error),
                    },
                  );
                  return res
                    .status(500)
                    .json(errorResponse('Internal Server Error', res.statusCode));
                }
              }

              const competitorData = req.body;

              // Store competitor
              const storeCompetitorMessage = await storeCompetitor(
                eventId,
                competitorData,
                userId,
                origin,
                transaction,
              );

              return res
                .status(200)
                .json(successResponse('OK', { data: storeCompetitorMessage }, 200));
            } catch (error) {
              logEndpoint(req.c, 'error', 'Store competitor failed', {
                eventId,
                ...getErrorDetails(error),
              });

              if (error instanceof ValidationError) {
                return res.status(422).json(validationResponse(error.message, 422));
              } else if (error instanceof ConflictError) {
                return res.status(409).json(errorResponse(error.message, 409, error.errorCode));
              } else if (error instanceof AuthenticationError) {
                return res.status(401).json(errorResponse(error.message, 401));
              } else if (error instanceof DatabaseError) {
                return res.status(500).json(errorResponse(error.message, 500));
              }

              return res.status(500).json(errorResponse('Internal Server Error', 500));
            }
          },
        );
      },
    ),
  );

  /**
   * Handles the validation and update of a competitor's information.
   *
   * @param {Object} routeContext - Route context object.
   * @param {Object} routeContext.req - Parsed request payloads.
   * @param {Object} routeContext.res - JSON responder bound to Hono context.
   * @param {string} competitorId - The ID of the competitor to be updated.
   * @returns {Promise<void>} - A promise that resolves when the operation is complete.
   */
  const handleValidateAndUpdateCompetitor = async (
    routeContext: { req: EventRouteRequest; res: RouteJsonResponder },
    competitorId: number | string,
  ) => {
    const { req, res } = routeContext;
    const { eventId } = req.params;
    const { origin } = req.body;
    const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
      forbiddenMessage: 'Not authorized',
    });

    if (!ownership.ok) {
      return ownership.response;
    }

    const { userId } = ownership;

    // Everything went fine.
    try {
      // Build update object conditionally
      const fieldTypes: Record<string, 'integer' | 'string' | 'boolean' | 'date' | 'array'> = {
        classId: 'integer',
        firstname: 'string',
        lastname: 'string',
        nationality: 'string',
        registration: 'string',
        license: 'string',
        rankingPoints: 'integer',
        rankingReferenceValue: 'integer',
        organisation: 'string',
        shortName: 'string',
        card: 'integer',
        bibNumber: 'integer',
        startTime: 'date',
        finishTime: 'date',
        time: 'integer',
        status: 'string',
        lateStart: 'boolean',
        teamId: 'integer',
        leg: 'integer',
        note: 'string',
        externalId: 'string',
        splits: 'array',
      };

      const updateData = Object.keys(req.body).reduce<Record<string, unknown>>((acc, field) => {
        const value = req.body[field];
        if (value !== undefined && fieldTypes[field]) {
          switch (fieldTypes[field]) {
            case 'integer':
              acc[field] = normalizeOptionalIntegerField(value, field);
              break;
            case 'boolean':
              acc[field] = value;
              break;
            case 'date':
              acc[field] = normalizeOptionalDateField(value, field);
              break;
            case 'array':
              acc[field] = Array.isArray(value) ? value : [value];
              break;
            default:
              acc[field] = value;
          }
        }
        return acc;
      }, {});

      const updateCompetitorMessage = await updateCompetitor(
        eventId,
        competitorId,
        origin,
        updateData,
        userId,
      );
      return res
        .status(200)
        .json(successResponse('OK', { data: updateCompetitorMessage }, res.statusCode));
    } catch (error) {
      logEndpoint(req.c, 'error', 'Update competitor failed', {
        eventId,
        competitorId,
        ...getErrorDetails(error),
      });
      if (error instanceof ValidationError) {
        return res.status(422).json(validationResponse(error.message, res.statusCode));
      } else if (error instanceof ConflictError) {
        return res.status(409).json(errorResponse(error.message, 409, error.errorCode));
      } else if (error instanceof AuthenticationError) {
        return res.status(401).json(errorResponse(error.message, res.statusCode));
      } else if (error instanceof DatabaseError) {
        return res.status(500).json(errorResponse(error.message, res.statusCode));
      }
      return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
    }
  };

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors/{competitorId}:
   *  put:
   *    summary: Update competitor's data
   *    description: Change competitor's data by internal id
   *    tags:
   *       - Events
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: String ID of the event to retrieve.
   *         schema:
   *           type: string
   *       - in: path
   *         name: competitorId
   *         required: true
   *         description: ID of the competitor whose data you want to change.
   *         schema:
   *           type: integer
   *    requestBody:
   *      required: true
   *      content:
   *        application/json:
   *          schema:
   *            type: object
   *            required:
   *              - origin
   *            properties:
   *              classId:
   *                type: integer
   *                description: ID of the competitor's class.
   *                example: 5
   *              origin:
   *                type: string
   *                description: Origin of the request (e.g., START).
   *                enum: ["START", "FINISH", "IT", "OFFICE"]
   *                example: "START"
   *              firstname:
   *                type: string
   *                description: First name of the competitor.
   *                maxLength: 255
   *                example: "Martin"
   *              lastname:
   *                type: string
   *                description: Last name of the competitor.
   *                maxLength: 255
   *                example: "Krivda"
   *              bibNumber:
   *                type: integer
   *                description: The competitor's bib number.
   *                example: 123
   *              nationality:
   *                type: string
   *                description: 3-letter country code of nationality.
   *                maxLength: 3
   *                example: "CZE"
   *              registration:
   *                type: string
   *                description: Registration number of the competitor.
   *                maxLength: 10
   *                example: "MKR2024"
   *              license:
   *                type: string
   *                description: License type (single character).
   *                maxLength: 1
   *                example: "A"
   *              ranking:
   *                type: integer
   *                description: Ranking position.
   *                example: 7563
   *              rankPointsAvg:
   *                type: integer
   *                description: Average ranking points.
   *                example: 8500
   *              organisation:
   *                type: string
   *                description: Organisation name.
   *                maxLength: 255
   *                example: "K.O.B. Choceň"
   *              shortName:
   *                type: string
   *                description: Short name of the competitor.
   *                maxLength: 10
   *                example: "CHC"
   *              card:
   *                type: integer
   *                description: SI card number.
   *                example: 123456
   *              startTime:
   *                type: string
   *                format: date-time
   *                description: Start time in ISO 8601 format.
   *                example: "2025-04-10T08:30:00Z"
   *              finishTime:
   *                type: string
   *                format: date-time
   *                description: Finish time in ISO 8601 format.
   *                example: null
   *              time:
   *                type: integer
   *                description: Time taken in seconds.
   *                example: null
   *              teamId:
   *                type: integer
   *                description: ID of the competitor's team.
   *                example: null
   *              leg:
   *                type: integer
   *                description: Leg number in relay.
   *                example: null
   *              status:
   *                type: string
   *                description: Status of the competitor.
   *                enum:
   *                  - Inactive
   *                  - Active
   *                  - DidNotStart
   *                  - Finished
   *                  - OK
   *                  - MissingPunch
   *                  - Disqualified
   *                  - DidNotFinish
   *                  - OverTime
   *                  - SportingWithdrawal
   *                  - NotCompeting
   *                  - Moved
   *                  - MovedUp
   *                  - DidNotEnter
   *                  - Cancelled
   *                example: "Active"
   *              lateStart:
   *                type: boolean
   *                description: Whether the competitor had a late start.
   *                example: false
   *              note:
   *                type: string
   *                description: Additional notes about the competitor.
   *                maxLength: 255
   *                example: "Elite runner"
   *              externalId:
   *                type: string
   *                description: ID of the main source system.
   *                maxLength: 191
   *                example: "27"
   *              splits:
   *                type: array
   *                description: List of split times (controls visited by the competitor).
   *                items:
   *                  type: object
   *                  properties:
   *                    controlCode:
   *                      type: integer
   *                      description: Code of the control point.
   *                      example: 31
   *                    time:
   *                      type: integer
   *                      nullable: true
   *                      description: Time (in seconds or milliseconds) the competitor reached the control. Can be null if unknown.
   *                      example: 125
   *    responses:
   *        200:
   *          description: Return successful message
   *        401:
   *          description: Not authenticated
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   */
  router.put(
    '/:eventId/competitors/:competitorId',
    routeWithValidation(
      {
        paramsSchema: eventCompetitorParamsSchema,
        bodySchema: updateCompetitorBodySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(formatErrors(errors)));
        }
        const { competitorId } = req.params;
        return handleValidateAndUpdateCompetitor({ req, res }, competitorId);
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors/{competitorExternalId}/external-id:
   *  put:
   *    summary: Update competitor's data using external id
   *    description: Change competitor data by the external ID (for cases that you don't know the competitor's ID in OrienteerFeed).
   *    tags:
   *       - Events
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: String ID of the event to retrieve.
   *         schema:
   *           type: string
   *       - in: path
   *         name: competitorExternalId
   *         required: true
   *         description: External ID of the competitor whose data you want to change.
   *         schema:
   *           type: string
   *    requestBody:
   *      required: true
   *      content:
   *        application/json:
   *          schema:
   *            type: object
   *            required:
   *              - origin
   *              - useExternalId
   *            properties:
   *              useExternalId:
   *                type: boolean
   *                description: Explicitly declare that the ExternalId column should be used as the competitor identifier.
   *                example: true
   *              classId:
   *                type: integer
   *                description: ID of the competitor's class.
   *                example: 5
   *              classExternalId:
   *                type: string
   *                description: ID of the competitor's class in external system.
   *                example: "182725"
   *              origin:
   *                type: string
   *                description: Origin of the request (e.g., START).
   *                enum: ["START", "FINISH", "IT", "OFFICE"]
   *                example: "START"
   *              firstname:
   *                type: string
   *                description: First name of the competitor.
   *                maxLength: 255
   *                example: "Martin"
   *              lastname:
   *                type: string
   *                description: Last name of the competitor.
   *                maxLength: 255
   *                example: "Krivda"
   *              bibNumber:
   *                type: integer
   *                description: The competitor's bib number.
   *                example: 123
   *              nationality:
   *                type: string
   *                description: 3-letter country code of nationality.
   *                maxLength: 3
   *                example: "CZE"
   *              registration:
   *                type: string
   *                description: Registration number of the competitor.
   *                maxLength: 10
   *                example: "MKR2024"
   *              license:
   *                type: string
   *                description: License type (single character).
   *                maxLength: 1
   *                example: "A"
   *              ranking:
   *                type: integer
   *                description: Ranking position.
   *                example: 7563
   *              rankPointsAvg:
   *                type: integer
   *                description: Average ranking points.
   *                example: 8500
   *              organisation:
   *                type: string
   *                description: Organisation name.
   *                maxLength: 255
   *                example: "K.O.B. Choceň"
   *              shortName:
   *                type: string
   *                description: Short name of the competitor.
   *                maxLength: 10
   *                example: "CHC"
   *              card:
   *                type: integer
   *                description: SI card number.
   *                example: 123456
   *              startTime:
   *                type: string
   *                format: date-time
   *                description: Start time in ISO 8601 format.
   *                example: "2025-04-10T08:30:00Z"
   *              finishTime:
   *                type: string
   *                format: date-time
   *                description: Finish time in ISO 8601 format.
   *                example: null
   *              time:
   *                type: integer
   *                description: Time taken in seconds.
   *                example: null
   *              teamId:
   *                type: integer
   *                description: ID of the competitor's team.
   *                example: null
   *              leg:
   *                type: integer
   *                description: Leg number in relay.
   *                example: null
   *              status:
   *                type: string
   *                description: Status of the competitor.
   *                enum:
   *                  - Inactive
   *                  - Active
   *                  - DidNotStart
   *                  - Finished
   *                  - OK
   *                  - MissingPunch
   *                  - Disqualified
   *                  - DidNotFinish
   *                  - OverTime
   *                  - SportingWithdrawal
   *                  - NotCompeting
   *                  - Moved
   *                  - MovedUp
   *                  - DidNotEnter
   *                  - Cancelled
   *                example: "Active"
   *              lateStart:
   *                type: boolean
   *                description: Whether the competitor had a late start.
   *                example: false
   *              note:
   *                type: string
   *                description: Additional notes about the competitor.
   *                maxLength: 255
   *                example: "Elite runner"
   *              externalId:
   *                type: string
   *                description: ID of the main source system.
   *                maxLength: 191
   *                example: "27"
   *              splits:
   *                type: array
   *                description: List of split times (controls visited by the competitor).
   *                items:
   *                  type: object
   *                  properties:
   *                    controlCode:
   *                      type: integer
   *                      description: Code of the control point.
   *                      example: 31
   *                    time:
   *                      type: integer
   *                      nullable: true
   *                      description: Time (in seconds or milliseconds) the competitor reached the control. Can be null if unknown.
   *                      example: 125
   *    responses:
   *        200:
   *          description: Return successful message
   *        401:
   *          description: Not authenticated
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   */
  router.put(
    '/:eventId/competitors/:competitorExternalId/external-id',
    routeWithValidation(
      {
        paramsSchema: eventCompetitorExternalParamsSchema,
        bodySchema: externalCompetitorUpdateBodySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(formatErrors(errors)));
        }
        const { eventId, competitorExternalId } = req.params;
        const { useExternalId, classExternalId } = req.body;

        if (!useExternalId) {
          return res
            .status(422)
            .json(errorResponse('The useExternalId parameter must be set to true', res.statusCode));
        }

        let dbCompetitorResponse;
        try {
          dbCompetitorResponse = await prisma.competitor.findFirst({
            where: {
              class: { eventId: eventId },
              externalId: competitorExternalId,
            },
            select: {
              id: true,
            },
          });
        } catch (error) {
          logEndpoint(req.c, 'error', 'External competitor lookup failed on update', {
            eventId,
            competitorExternalId,
            ...getErrorDetails(error),
          });
          return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
        }

        if (!dbCompetitorResponse) {
          return res.status(404).json(errorResponse('Competitor not found', res.statusCode));
        }

        if (classExternalId) {
          try {
            const dbClassResponse = await prisma.class.findFirst({
              where: {
                eventId: eventId,
                externalId: classExternalId,
              },
              select: {
                id: true,
              },
            });

            if (!dbClassResponse) {
              return res.status(404).json(errorResponse('Class not found', res.statusCode));
            }
            req.body.classId = dbClassResponse.id;
          } catch (error) {
            logEndpoint(
              req.c,
              'error',
              'Class lookup by externalId failed on external competitor update',
              {
                eventId,
                classExternalId,
                competitorExternalId,
                ...getErrorDetails(error),
              },
            );
            return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
          }
        }
        return handleValidateAndUpdateCompetitor({ req, res }, dbCompetitorResponse.id);
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/changelog:
   *  get:
   *    summary: Get changelog for the event
   *    description: Get protocol of all changes in competitor's data
   *    tags:
   *       - Events
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: String ID of the event to retrieve the protocol.
   *         schema:
   *           type: string
   *       - in: query
   *         name: since
   *         required: false
   *         description: Return only changes created after this ISO 8601 datetime (UTC).
   *         schema:
   *           type: string
   *           format: date-time
   *           example: "2025-03-10T00:00:00Z"
   *       - in: query
   *         name: origin
   *         required: false
   *         description: Filter changes by origin (e.g. START, FINISH, IT, OFFICE).
   *         schema:
   *           type: string
   *           enum: ["START", "FINISH", "IT", "OFFICE"]
   *           example: "START"
   *       - in: query
   *         name: classId
   *         required: false
   *         description: Filter changes by classId.
   *         schema:
   *           type: integer
   *           example: 5
   *       - in: query
   *         name: group
   *         required: false
   *         description: Group changes by competitor (aggregating fields per competitorId).
   *         schema:
   *           type: boolean
   *           example: true
   *    responses:
   *        200:
   *          description: Return successful message
   *        401:
   *          description: Not authenticated
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   */
  router.get(
    '/:eventId/changelog',
    routeWithValidation(
      {
        paramsSchema: eventIdParamsSchema,
        querySchema: changelogQuerySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(formatErrors(errors)));
        }
        const { eventId } = req.params;
        const { since, origin, group, classId } = req.query;
        const shouldGroup = group === 'true' || group === true;

        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        // Build filters for the query
        const filters: Prisma.ProtocolWhereInput = {
          eventId: eventId,
        };

        if (since) {
          filters.createdAt = { gte: new Date(since) };
        }

        if (origin) {
          filters.origin = origin;
        }

        if (classId) {
          filters.competitor = { classId: Number(classId) };
        }

        // Fetch the protocol data
        let dbProtocolResponse;
        try {
          dbProtocolResponse = await prisma.protocol.findMany({
            where: filters,
            orderBy: [
              {
                createdAt: 'asc',
              },
            ],
            select: {
              id: true,
              competitorId: true,
              competitor: {
                select: {
                  lastname: true,
                  firstname: true,
                  classId: true,
                  class: {
                    select: {
                      name: true,
                    },
                  },
                },
              },
              origin: true,
              type: true,
              previousValue: true,
              newValue: true,
              author: {
                select: {
                  lastname: true,
                  firstname: true,
                },
              },
              createdAt: true,
              processed: true,
              processedAt: true,
              processedByType: true,
              processedBySource: true,
              processedByUser: {
                select: {
                  id: true,
                  firstname: true,
                  lastname: true,
                },
              },
            },
          });
        } catch (err) {
          logEndpoint(req.c, 'error', 'Load event changelog failed', {
            eventId,
            ...getErrorDetails(err),
          });
          return res.status(500).json(errorResponse(`An error occurred: ` + err.message));
        }

        const toClassId = (value: string | null): number | undefined => {
          if (!value) {
            return undefined;
          }

          const id = Number(value);
          return Number.isInteger(id) && id > 0 ? id : undefined;
        };

        const classChangeIds = [
          ...new Set<number>(
            dbProtocolResponse
              .filter((entry) => entry.type === 'class_change')
              .flatMap((entry) => {
                const ids: number[] = [];
                const prev = toClassId(entry.previousValue);
                const next = toClassId(entry.newValue);

                if (prev) ids.push(prev);
                if (next) ids.push(next);

                return ids;
              }),
          ),
        ];

        const classNameMap = new Map<number, string>();
        if (classChangeIds.length > 0) {
          try {
            const classes = await prisma.class.findMany({
              where: { id: { in: classChangeIds } },
              select: { id: true, name: true },
            });
            for (const cls of classes) {
              classNameMap.set(cls.id, cls.name);
            }
          } catch (err) {
            logEndpoint(req.c, 'warn', 'Failed to resolve class names for changelog', {
              eventId,
              ...getErrorDetails(err),
            });
          }
        }

        const resolvedProtocolResponse =
          classNameMap.size > 0
            ? dbProtocolResponse.map((entry) => {
                if (entry.type !== 'class_change') return entry;
                const prevId = toClassId(entry.previousValue);
                const nextId = toClassId(entry.newValue);
                return {
                  ...entry,
                  previousValueLabel: prevId ? classNameMap.get(prevId) : undefined,
                  newValueLabel: nextId ? classNameMap.get(nextId) : undefined,
                };
              })
            : dbProtocolResponse;

        if (shouldGroup) {
          const grouped = {};

          for (const entry of resolvedProtocolResponse) {
            const { competitorId } = entry;

            if (!grouped[competitorId]) {
              grouped[competitorId] = {
                competitorId,
                competitor: entry.competitor,
                changes: [],
              };
            }

            grouped[competitorId].changes.push({
              id: entry.id,
              origin: entry.origin,
              type: entry.type,
              previousValue: entry.previousValue,
              newValue: entry.newValue,
              previousValueLabel: entry.previousValueLabel,
              newValueLabel: entry.newValueLabel,
              author: entry.author,
              createdAt: entry.createdAt,
              processed: entry.processed,
              processedAt: entry.processedAt,
              processedByType: entry.processedByType,
              processedBySource: entry.processedBySource,
              processedByUser: entry.processedByUser,
            });
          }

          return res
            .status(200)
            .json(successResponse('OK', { data: Object.values(grouped) }, res.statusCode));
        }

        return res
          .status(200)
          .json(successResponse('OK', { data: resolvedProtocolResponse }, res.statusCode));
      },
    ),
  );

  router.patch(
    '/:eventId/changelog/:protocolId/processed',
    routeWithValidation(
      {
        paramsSchema: eventProtocolParamsSchema,
        bodySchema: markProtocolProcessedBodySchema,
        rejectMalformedJson: true,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(formatErrors(errors)));
        }

        const { eventId, protocolId } = req.params as z.infer<typeof eventProtocolParamsSchema>;
        const body = req.body as z.infer<typeof markProtocolProcessedBodySchema>;
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) return ownership.response;

        const processedByType = body.processedByType ?? 'USER';
        const processedBySource = body.processedBySource ?? OFEED_UI_PROCESSING_SOURCE;

        try {
          const updated = await setChangelogProcessing(
            appPrisma,
            eventId,
            protocolId,
            !body.processed
              ? { processed: false }
              : processedByType === 'USER'
                ? {
                    processed: true,
                    processedByType,
                    processedBySource,
                    processedByUserId: ownership.userId,
                  }
                : { processed: true, processedByType, processedBySource, processedByUserId: null },
          );
          return res.status(200).json(successResponse('OK', { data: updated }, res.statusCode));
        } catch (err) {
          if (err instanceof NotFoundError || err instanceof ConflictError) {
            return res.status(err.statusCode).json(errorResponse(err.message, err.statusCode));
          }

          logEndpoint(req.c, 'error', 'Failed to update protocol processing state', {
            eventId,
            protocolId,
            ...getErrorDetails(err),
          });
          return res.status(500).json(errorResponse('Failed to update protocol processing state'));
        }
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors:
   *  delete:
   *    summary: Delete all competitors for an event
   *    description: Remove all competitors and protocol records associated with a given event ID.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: ID of the event for which competitors should be deleted.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Successfully deleted competitors and protocol records
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Not authorized
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   *    securitySchemes:
   *      bearerAuth:
   *        type: http
   *        scheme: bearer
   *        bearerFormat: JWT
   */
  router.delete(
    '/:eventId/competitors',
    routeWithValidation({ paramsSchema: eventIdParamsSchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(formatErrors(errors)));
      }
      const { eventId } = req.params;

      try {
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        // Call deleteEventCompetitors function
        const deleteMessage = await deleteEventCompetitors(eventId);

        return res.status(200).json(successResponse('OK', { data: deleteMessage }, res.statusCode));
      } catch (error) {
        logEndpoint(req.c, 'error', 'Delete event competitors failed', {
          eventId,
          ...getErrorDetails(error),
        });
        if (error instanceof DatabaseError) {
          return res.status(500).json(errorResponse(error.message, res.statusCode));
        }
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors/{competitorId}:
   *  delete:
   *    summary: Delete competitor
   *    description: Remove a competitor and associated protocol records for a given event ID and competitor ID.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: ID of the event for which the competitor should be deleted.
   *         schema:
   *           type: string
   *       - in: path
   *         name: competitorId
   *         required: true
   *         description: ID of the competitor to be deleted.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Successfully deleted competitor and protocol records
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Not authorized
   *        404:
   *          description: Competitor not found
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   */
  router.delete(
    '/:eventId/competitors/:competitorId',
    routeWithValidation({ paramsSchema: eventCompetitorParamsSchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(formatErrors(errors)));
      }
      const { eventId } = req.params;
      const competitorId = parseInt(req.params.competitorId, 10);

      try {
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        // Call deleteCompetitor function
        const deleteMessage = await deleteEventCompetitor(eventId, competitorId);

        return res.status(200).json(successResponse('OK', { data: deleteMessage }, res.statusCode));
      } catch (error) {
        logEndpoint(req.c, 'error', 'Delete competitor failed', {
          eventId,
          competitorId,
          ...getErrorDetails(error),
        });
        if (error instanceof DatabaseError) {
          return res.status(500).json(errorResponse(error.message, res.statusCode));
        }
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/competitors/{competitorExternalId}/external-id:
   *  delete:
   *    summary: Delete competitor by external id
   *    description: Remove a competitor and associated protocol records for a given event ID and competitor external ID (useful when you don't know the internal competitor ID in OFeed).
   *    tags:
   *       - Events
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: String ID of the event.
   *         schema:
   *           type: string
   *       - in: path
   *         name: competitorExternalId
   *         required: true
   *         description: External ID of the competitor to delete.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Competitor successfully deleted
   *        404:
   *          description: Competitor not found
   *        401:
   *          description: Not authenticated
   *        500:
   *          description: Internal Server Error
   */
  router.delete(
    '/:eventId/competitors/:competitorExternalId/external-id',
    routeWithValidation(
      { paramsSchema: eventCompetitorExternalParamsSchema },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(formatErrors(errors)));
        }

        const { eventId, competitorExternalId } = req.params;

        try {
          const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
            forbiddenMessage: 'Not authorized',
          });

          if (!ownership.ok) {
            return ownership.response;
          }

          // Get competitor id
          const dbCompetitorResponse = await prisma.competitor.findFirst({
            where: {
              class: { eventId: eventId },
              externalId: competitorExternalId,
            },
            select: {
              id: true,
            },
          });

          if (!dbCompetitorResponse) {
            return res.status(404).json(errorResponse('Competitor not found', res.statusCode));
          }

          // Call deleteCompetitor by externalId function
          const deleteMessage = await deleteEventCompetitor(eventId, dbCompetitorResponse.id);

          return res
            .status(200)
            .json(successResponse('OK', { data: deleteMessage }, res.statusCode));
        } catch (error) {
          logEndpoint(req.c, 'error', 'Delete external competitor failed', {
            eventId,
            competitorExternalId,
            ...getErrorDetails(error),
          });
          if (error instanceof DatabaseError) {
            return res.status(500).json(errorResponse(error.message, res.statusCode));
          }
          return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
        }
      },
    ),
  );

  /**
   * @swagger
   * /rest/v1/events/{eventId}/delete-data:
   *  delete:
   *    summary: Delete all event-related data
   *    description: Remove all competitors, protocol records, classes, and event password associated with a given event ID.
   *    tags:
   *       - Events
   *    security:
   *       - bearerAuth: []  # Require user login with Bearer token
   *    parameters:
   *       - in: path
   *         name: eventId
   *         required: true
   *         description: ID of the event for which all related data should be deleted.
   *         schema:
   *           type: string
   *    responses:
   *        200:
   *          description: Successfully deleted all event-related data
   *        401:
   *          description: Not authenticated
   *        403:
   *          description: Not authorized
   *        422:
   *          description: Validation Error
   *        500:
   *          description: Internal Server Error
   *    securitySchemes:
   *      bearerAuth:
   *        type: http
   *        scheme: bearer
   *        bearerFormat: JWT
   */
  router.delete(
    '/:eventId/delete-data',
    routeWithValidation({ paramsSchema: eventIdParamsSchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(formatErrors(errors)));
      }
      const { eventId } = req.params;

      try {
        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId, {
          eventNotFoundMessage: 'Event not found',
          forbiddenMessage: 'Not authorized',
        });

        if (!ownership.ok) {
          return ownership.response;
        }

        // Call deleteEventData function
        const deleteMessage = await deleteAllEventData(eventId);

        return res.status(200).json(successResponse('OK', { data: deleteMessage }, res.statusCode));
      } catch (error) {
        if (error instanceof ConflictError) {
          return res.status(409).json(errorResponse(error.message, res.statusCode));
        }
        logEndpoint(req.c, 'error', 'Delete all event data failed', {
          eventId,
          ...getErrorDetails(error),
        });
        if (error instanceof DatabaseError) {
          return res.status(500).json(errorResponse(error.message, res.statusCode));
        }
        return res.status(500).json(errorResponse('Internal Server Error', res.statusCode));
      }
    }),
  );

  router.get(
    '/:eventId/entries',
    routeWithValidation({ paramsSchema: eventIdParamsSchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(errors.array()));
      }

      const { eventId } = req.params;

      const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId);
      if (!ownership.ok) {
        return ownership.response;
      }

      try {
        const entryOrders = await listEventEntryOrders(appPrisma, eventId);
        return res.status(200).json(successResponse('OK', { data: entryOrders }, res.statusCode));
      } catch (error) {
        logEndpoint(req.c, 'error', 'Entry orders query failed', {
          eventId,
          ...getErrorDetails(error),
        });
        return res.status(500).json(errorResponse('Failed to load entry orders', res.statusCode));
      }
    }),
  );

  router.patch(
    '/:eventId/entries/:entryId/status',
    routeWithValidation(
      {
        paramsSchema: entryOrderParamsSchema,
        bodySchema: updateEntryOrderStatusBodySchema,
      },
      async ({ req, res }) => {
        const errors = getValidationResult(req);
        if (!errors.isEmpty()) {
          return res.status(422).json(validationResponse(errors.array()));
        }

        const { eventId, entryId } = req.params;

        const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId);
        if (!ownership.ok) {
          return ownership.response;
        }

        try {
          const entryOrder = await updateEntryOrderStatus(appPrisma, {
            eventId,
            entryId,
            status: req.body.status,
            changedById: ownership.userId,
          });
          return res
            .status(200)
            .json(
              successResponse('Entry order status updated', { data: entryOrder }, res.statusCode),
            );
        } catch (error) {
          if (error instanceof NotFoundError) {
            return res.status(404).json(errorResponse(error.message, res.statusCode));
          }
          if (error instanceof ConflictError) {
            return res.status(409).json(errorResponse(error.message, res.statusCode));
          }
          if (error instanceof ValidationError) {
            return res.status(422).json(validationResponse(error.message, res.statusCode));
          }
          logEndpoint(req.c, 'error', 'Entry order status update failed', {
            eventId,
            entryId,
            ...getErrorDetails(error),
          });
          return res
            .status(500)
            .json(errorResponse('Failed to update entry order status', res.statusCode));
        }
      },
    ),
  );

  router.post(
    '/:eventId/entries/:entryId/process',
    routeWithValidation({ paramsSchema: entryOrderParamsSchema }, async ({ req, res }) => {
      const errors = getValidationResult(req);
      if (!errors.isEmpty()) {
        return res.status(422).json(validationResponse(errors.array()));
      }

      const { eventId, entryId } = req.params;

      const ownership = await authorizeEventOwnerOrAdmin(req, res, eventId);
      if (!ownership.ok) {
        return ownership.response;
      }

      try {
        const entryOrder = await processEntryOrder(appPrisma, {
          eventId,
          entryId,
          userId: ownership.userId,
        });
        return res
          .status(200)
          .json(successResponse('Entry order processed', { data: entryOrder }, res.statusCode));
      } catch (error) {
        if (error instanceof NotFoundError) {
          return res.status(404).json(errorResponse(error.message, res.statusCode));
        }
        if (error instanceof ConflictError) {
          return res.status(409).json(errorResponse(error.message, res.statusCode));
        }
        if (error instanceof ValidationError) {
          return res.status(422).json(validationResponse(error.message));
        }
        logEndpoint(req.c, 'error', 'Entry order processing failed', {
          eventId,
          entryId,
          ...getErrorDetails(error),
        });
        return res.status(500).json(errorResponse('Failed to process entry order', res.statusCode));
      }
    }),
  );
}
