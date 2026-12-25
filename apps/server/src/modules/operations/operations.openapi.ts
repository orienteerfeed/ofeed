import { issueOfflineGrantBodySchema, submitOperationCommandsBodySchema } from '@repo/shared';

import { jsonBody, okJson, zodToOpenApiSchema } from '../../config/openapi.helpers.js';
import type { OpenApiPathItem } from '../../config/openapi.types.js';
import { API_DEFAULTS } from '../../constants/index.js';

export const OPERATIONS_OPENAPI = {
  tag: 'Operations',
  basePath: `${API_DEFAULTS.BASE_PATH}/operations`,
} as const;

const tags = [OPERATIONS_OPENAPI.tag];
const security = [{ BearerAuth: [] }];
const base = OPERATIONS_OPENAPI.basePath;
const eventIdParam = {
  name: 'eventId',
  in: 'path',
  required: true,
  schema: { type: 'string' },
  description: 'Event id',
} as const;

export const OPERATIONS_OPENAPI_PATHS: Record<string, OpenApiPathItem> = {
  [`${base}/events/{eventId}/commands`]: {
    post: {
      tags,
      operationId: 'submitOperationCommands',
      summary: 'Submit offline operation commands (ADR 0020)',
      description:
        'Applies up to 100 command envelopes in order. Each command is idempotent by commandId: ' +
        'a resend of the same envelope returns the stored outcome (APPLIED, CONFLICT or REJECTED); ' +
        'a different envelope with a used commandId is REJECTED with DUPLICATE_COMMAND_ID. ' +
        'Commands require the current event permission or a valid offline grant. ' +
        'Envelopes may carry authorityEpoch and dataEpoch (optional, absent means 1). A command from an ' +
        'older generation is journaled as REJECTED with AUTHORITY_EPOCH_STALE (ownership/authority moved) ' +
        'or DATA_EPOCH_STALE (event data was reset) and is never applied; the response returns the current ' +
        'epochs so the device can resynchronize and recreate it. Every command runs under the event-wide ' +
        'write lock shared with REST, IOF and MeOS writers. ' +
        'readout.void removes a readout: the evidence stays as VOIDED and the competitor result returns ' +
        'to the previous readout or to the result before the first readout. ' +
        'payment.compensate (payments.refund, or payments.refund.limited up to the cashdesk limit of the event per entry) writes a negative receipt: kind REFUND also lowers the ' +
        'order price, CORRECTION keeps it; more than the entry received is a CONFLICT.',
      security,
      parameters: [eventIdParam],
      requestBody: jsonBody(zodToOpenApiSchema(submitOperationCommandsBodySchema)),
      responses: {
        200: okJson(
          'Per-command outcomes, the event server sequence, authorityEpoch and dataEpoch',
        ),
        400: okJson('Invalid JSON'),
        401: okJson('User JWT required'),
        404: okJson('Event not found or not accessible'),
        413: okJson('Too many commands in one batch'),
        422: okJson('Body is not { commands: [...] } with 1–100 items'),
      },
    },
  },
  [`${base}/events/{eventId}/changes`]: {
    get: {
      tags,
      operationId: 'listOperationChanges',
      summary: 'Applied commands after a cursor',
      description:
        'Change feed for device projections. Commands of aggregates the caller may not read are ' +
        'omitted but still advance nextCursor.',
      security,
      parameters: [
        eventIdParam,
        {
          name: 'after',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 0, default: 0 },
          description: 'Last server sequence already processed',
        },
        {
          name: 'limit',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, maximum: 500, default: 200 },
          description: 'Page size',
        },
        {
          name: 'dataEpoch',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1 },
          description:
            'Data epoch of the caller projection. When it is not the current one the response has ' +
            'resetRequired=true and nextCursor=0: discard the local projection and pending commands, ' +
            'then reload from cursor 0.',
        },
      ],
      responses: {
        200: okJson('Changes, nextCursor, hasMore, authorityEpoch, dataEpoch and resetRequired'),
        401: okJson('User JWT required'),
        403: okJson('Missing event.read'),
        404: okJson('Event not found or not accessible'),
        422: okJson('Invalid cursor or limit'),
      },
    },
  },
  [`${base}/events/{eventId}/readouts`]: {
    get: {
      tags,
      operationId: 'listEventReadouts',
      summary: 'Recent card readouts with their assignment',
      description:
        'Newest first. Returns status (ASSIGNED, UNKNOWN_CARD, AMBIGUOUS, DUPLICATE), punch count and ' +
        'the assigned competitor with its current result status and time; raw evidence is not included. ' +
        'Readouts removed with the readout.void command (VOIDED) are listed only with status=VOIDED.',
      security,
      parameters: [
        eventIdParam,
        {
          name: 'status',
          in: 'query',
          required: false,
          schema: {
            type: 'string',
            enum: ['ASSIGNED', 'UNKNOWN_CARD', 'AMBIGUOUS', 'DUPLICATE', 'VOIDED'],
          },
          description: 'Only readouts with this status',
        },
        {
          name: 'limit',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 },
          description: 'Page size',
        },
      ],
      responses: {
        200: okJson('Readouts'),
        401: okJson('User JWT required'),
        403: okJson('Missing results.read'),
        404: okJson('Event not found or not accessible'),
        422: okJson('Invalid status or limit'),
      },
    },
  },
  [`${base}/events/{eventId}/readouts/{readoutId}/receipt`]: {
    get: {
      tags,
      operationId: 'getReadoutReceipt',
      summary: 'Split receipt of one card readout',
      description:
        'readoutId is the readout id or the commandId of timing.readout.record. Returns the card ' +
        'content, and for an assigned readout its evaluation against the course: stored status, the ' +
        'status the readout gives, whether an organizer status was kept, whether timing software owns ' +
        'the results, start, finish, official time (ms), place and time behind in the class, splits ' +
        '(OK, MISSING, ACCEPTED, WRONG_ORDER), extra punches and reason codes (e.g. MISSING_CONTROL with ' +
        'controlCode, MISSING_FINISH, EMPTY_CARD, STATUS_KEPT, EXTERNAL_RESULTS). Splits and finishLeg ' +
        'have legPlace and legLossMs, splits also place, against the OK results of the class; ' +
        'finishedCount is the number of competitors with a finish time, lossToBestSplitsMs the sum of ' +
        'the leg losses and paceMsPerKm the pace over the course length. card.battery (voltageMv, low, ' +
        'batteryDate) is set for a SIAC when the reader reported it; rentalCard says whether the card ' +
        'is in the rental card list of the event.',
      security,
      parameters: [
        eventIdParam,
        { name: 'readoutId', in: 'path', required: true, schema: { type: 'string' } },
      ],
      responses: {
        200: okJson('Readout receipt'),
        401: okJson('User JWT required'),
        403: okJson('Missing results.read'),
        404: okJson('Event or readout not found'),
      },
    },
  },
  [`${base}/events/{eventId}/cashdesk-sessions`]: {
    get: {
      tags,
      operationId: 'listCashdeskSessions',
      summary: 'Cashdesk sessions with receipt totals',
      description:
        'Newest first (up to 200). Amounts are integer minor units. expectedMinor is opening ' +
        'balance plus cash receipts, set when the session is closed; differenceMinor is ' +
        'closing minus expected.',
      security,
      parameters: [eventIdParam],
      responses: {
        200: okJson('Cashdesk sessions'),
        401: okJson('User JWT required'),
        403: okJson('Missing payments.read'),
        404: okJson('Event not found or not accessible'),
      },
    },
  },
  [`${base}/events/{eventId}/office/search`]: {
    get: {
      tags,
      operationId: 'searchRaceOffice',
      summary: 'Race office lookup of competitors and entries',
      description:
        'Matches name, registration, card number, bib or club (and payment reference for ' +
        'entries). Competitors carry startTime. ' +
        'Requires competitors.read; entries with their balance (minor units) are returned only ' +
        'with payments.read, otherwise entries is null. Contact e-mail and payer details are ' +
        'not returned.',
      security,
      parameters: [
        eventIdParam,
        {
          name: 'q',
          in: 'query',
          required: true,
          schema: { type: 'string', minLength: 2, maxLength: 100 },
          description:
            'Search text: name, registration, card number, bib, club or payment reference',
        },
        {
          name: 'limit',
          in: 'query',
          required: false,
          schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
          description: 'Maximum competitors and maximum entries',
        },
      ],
      responses: {
        200: okJson('Competitors and entries'),
        401: okJson('User JWT required'),
        403: okJson('Missing competitors.read'),
        404: okJson('Event not found or not accessible'),
        422: okJson('Invalid q or limit'),
      },
    },
  },
  [`${base}/events/{eventId}/offline-grants`]: {
    post: {
      tags,
      operationId: 'issueOfflineGrant',
      summary: 'Issue a signed offline grant for one device',
      description:
        'Snapshot of the caller offline-capable permissions, valid 1–72 hours. Requires offline.prepare.',
      security,
      parameters: [eventIdParam],
      requestBody: jsonBody(zodToOpenApiSchema(issueOfflineGrantBodySchema)),
      responses: {
        200: okJson('Signed grant'),
        400: okJson('Invalid JSON'),
        401: okJson('User JWT required'),
        403: okJson('Missing offline.prepare'),
        404: okJson('Event not found or not accessible'),
        422: okJson('Invalid deviceId or hours'),
      },
    },
  },
  [`${base}/events/{eventId}/offline-grants/{grantId}`]: {
    delete: {
      tags,
      operationId: 'revokeOfflineGrant',
      summary: 'Revoke an offline grant',
      description:
        'Allowed for the grant holder and for users with event.members.manage. Idempotent.',
      security,
      parameters: [
        eventIdParam,
        { name: 'grantId', in: 'path', required: true, schema: { type: 'string' } },
      ],
      responses: {
        200: okJson('Revoked'),
        401: okJson('User JWT required'),
        403: okJson('Not the holder and no event.members.manage'),
        404: okJson('Grant or event not found'),
      },
    },
  },
};
