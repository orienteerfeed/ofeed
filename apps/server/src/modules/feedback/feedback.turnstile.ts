export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_TOKEN_MAX = 2048;
const TURNSTILE_TIMEOUT_MS = 8000;

export type TurnstileResult =
  | { ok: true }
  | { ok: false; reason: 'invalid-token' | 'rejected' | 'unavailable'; errorCodes: string[] };

type SiteverifyBody = { success?: unknown; 'error-codes'?: unknown };

/**
 * Server-side Turnstile verification
 * (https://developers.cloudflare.com/turnstile/get-started/server-side-validation/).
 * The token and secret are never logged; only Cloudflare error codes are returned.
 */
export async function verifyTurnstile(input: {
  secret: string;
  token: string;
  remoteIp: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileResult> {
  const { secret, token, remoteIp, fetchImpl = fetch } = input;
  if (token.length === 0 || token.length > TURNSTILE_TOKEN_MAX) {
    return { ok: false, reason: 'invalid-token', errorCodes: ['invalid-input-response'] };
  }

  const params = new URLSearchParams({ secret, response: token });
  if (remoteIp) params.set('remoteip', remoteIp);

  let response: Response;
  try {
    response = await fetchImpl(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: params,
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, reason: 'unavailable', errorCodes: ['network-error'] };
  }

  let body: SiteverifyBody;
  try {
    body = (await response.json()) as SiteverifyBody;
  } catch {
    return { ok: false, reason: 'unavailable', errorCodes: ['invalid-response'] };
  }

  if (body.success === true) return { ok: true };
  const errorCodes = Array.isArray(body['error-codes'])
    ? body['error-codes'].filter((code): code is string => typeof code === 'string')
    : [];
  return { ok: false, reason: 'rejected', errorCodes };
}
