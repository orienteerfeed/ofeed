import { config } from '@/config';
import { ENDPOINTS } from '@/lib/api/endpoints';
import {
  roadmapResponseSchema,
  type FeedbackSubmission,
  type RoadmapResponse,
} from '@repo/shared';

/** Form fields the server can report errors for. */
export const FEEDBACK_FIELDS = [
  'type',
  'title',
  'message',
  'email',
  'consent',
  'technicalData',
  'files',
  'turnstileToken',
] as const;
export type FeedbackField = (typeof FEEDBACK_FIELDS)[number];

export type FeedbackErrorKind =
  | 'validation' // 400
  | 'turnstile' // 403
  | 'tooLarge' // 413
  | 'unsupportedType' // 415
  | 'rateLimited' // 429
  | 'unavailable' // 502, 503
  | 'network'
  | 'unknown';

export class FeedbackSubmitError extends Error {
  readonly kind: FeedbackErrorKind;
  readonly status: number | null;
  readonly fieldErrors: Partial<Record<FeedbackField, string>>;

  constructor(
    kind: FeedbackErrorKind,
    status: number | null,
    fieldErrors: Partial<Record<FeedbackField, string>> = {}
  ) {
    super(`Feedback submission failed (${kind})`);
    this.name = 'FeedbackSubmitError';
    this.kind = kind;
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export interface FeedbackPayload {
  submission: FeedbackSubmission;
  files: readonly File[];
  turnstileToken: string;
}

/** multipart body: scalar fields, technicalData as JSON, files repeated. */
export function buildFeedbackFormData({
  submission,
  files,
  turnstileToken,
}: FeedbackPayload): FormData {
  const body = new FormData();
  body.set('type', submission.type);
  body.set('title', submission.title);
  body.set('message', submission.message);
  body.set('email', submission.email);
  body.set('consent', String(submission.consent));
  if (submission.technicalData) {
    body.set('technicalData', JSON.stringify(submission.technicalData));
  }
  body.set('cf-turnstile-response', turnstileToken);
  for (const file of files) {
    body.append('files', file, file.name);
  }
  return body;
}

function kindForStatus(status: number): FeedbackErrorKind {
  switch (status) {
    case 400:
    case 422:
      return 'validation';
    case 403:
      return 'turnstile';
    case 413:
      return 'tooLarge';
    case 415:
      return 'unsupportedType';
    case 429:
      return 'rateLimited';
    case 502:
    case 503:
      return 'unavailable';
    default:
      return 'unknown';
  }
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * Field errors from the REST envelope. Accepts the repository's validation
 * shape (`errors: [{ param, msg }]`) and a plain `{ field: message }` map.
 */
export function parseFieldErrors(
  body: unknown
): Partial<Record<FeedbackField, string>> {
  const result: Partial<Record<FeedbackField, string>> = {};
  if (!isRecord(body)) return result;
  const raw =
    body.errors ?? (isRecord(body.results) ? body.results.errors : undefined);
  const entries: Array<[unknown, unknown]> = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isRecord(item)) {
        entries.push([
          item.param ?? item.path ?? item.field,
          item.msg ?? item.message,
        ]);
      }
    }
  } else if (isRecord(raw)) {
    entries.push(...Object.entries(raw));
  }
  for (const [name, message] of entries) {
    const field = FEEDBACK_FIELDS.find(candidate => candidate === name);
    if (field && typeof message === 'string' && !(field in result)) {
      result[field] = message;
    }
  }
  return result;
}

/**
 * POST /rest/v1/feedback as multipart. Public: no Authorization header and
 * no user id, only what the form contains.
 */
export async function submitFeedback(payload: FeedbackPayload): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${config.BASE_API_URL}${ENDPOINTS.feedback()}`, {
      method: 'POST',
      referrerPolicy: 'no-referrer',
      body: buildFeedbackFormData(payload),
    });
  } catch {
    throw new FeedbackSubmitError('network', null);
  }
  if (response.ok) return;
  const kind = kindForStatus(response.status);
  const fieldErrors =
    kind === 'validation' ? parseFieldErrors(await readJson(response)) : {};
  throw new FeedbackSubmitError(kind, response.status, fieldErrors);
}

/** GET /rest/v1/roadmap; unwraps `results.data` and validates the contract. */
export async function fetchRoadmap(
  signal?: AbortSignal
): Promise<RoadmapResponse> {
  const response = await fetch(`${config.BASE_API_URL}${ENDPOINTS.roadmap()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) {
    throw new Error(`Roadmap request failed with status ${response.status}`);
  }
  const body = await readJson(response);
  const data =
    isRecord(body) && isRecord(body.results) ? body.results.data : undefined;
  return roadmapResponseSchema.parse(data);
}
