/**
 * Lazy loader for Cloudflare Turnstile (explicit rendering).
 * https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/
 */
export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export interface TurnstileRenderOptions {
  sitekey: string;
  theme?: 'light' | 'dark' | 'auto';
  language?: string;
  size?: 'normal' | 'flexible' | 'compact';
  callback?: (token: string) => void;
  'error-callback'?: () => void;
  'expired-callback'?: () => void;
  'timeout-callback'?: () => void;
}

export interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  reset(widgetId?: string): void;
  remove(widgetId?: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const LOAD_TIMEOUT_MS = 10_000;

let pending: Promise<TurnstileApi> | null = null;

/** Resolves with the Turnstile API; rejects when the script cannot load. */
export function loadTurnstile(
  timeoutMs = LOAD_TIMEOUT_MS
): Promise<TurnstileApi> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Turnstile needs a browser'));
  }
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (pending) return pending;

  pending = new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement('script');
    const fail = (reason: string) => {
      window.clearTimeout(timer);
      script.remove();
      pending = null; // allow a later retry
      reject(new Error(reason));
    };
    const timer = window.setTimeout(
      () => fail('Turnstile script timed out'),
      timeoutMs
    );
    script.src = TURNSTILE_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      window.clearTimeout(timer);
      if (window.turnstile) resolve(window.turnstile);
      else fail('Turnstile API missing after load');
    };
    script.onerror = () => fail('Turnstile script failed to load');
    document.head.appendChild(script);
  });
  return pending;
}

/** Test helper: forget the cached load. */
export function resetTurnstileLoader(): void {
  pending = null;
}
