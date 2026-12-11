import { config } from '@/config';
import { loadTurnstile, type TurnstileApi } from '@/lib/feedback/turnstile';
import { useTheme } from 'next-themes';
import { useCallback, useEffect, useRef, useState } from 'react';

export type TurnstileStatus =
  | 'unconfigured' // no site key
  | 'loading'
  | 'ready' // rendered, waiting for the visitor/challenge
  | 'verified'
  | 'failed'; // script or widget could not run

export interface UseTurnstileResult {
  /** Attach to the element that should host the widget. */
  containerRef: (node: HTMLDivElement | null) => void;
  status: TurnstileStatus;
  token: string | null;
  /** Tokens are single use: call after every submit attempt that failed. */
  reset: () => void;
}

/**
 * Cloudflare Turnstile with explicit rendering. The script is loaded lazily
 * when a host element mounts, and only if a site key is configured.
 */
export function useTurnstile(
  siteKey: string = config.TURNSTILE_SITE_KEY,
  language?: string
): UseTurnstileResult {
  const { resolvedTheme } = useTheme();
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<TurnstileStatus>(
    siteKey ? 'loading' : 'unconfigured'
  );
  const [token, setToken] = useState<string | null>(null);
  const apiRef = useRef<TurnstileApi | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!siteKey) {
      setStatus('unconfigured');
      return;
    }
    if (!container) return;
    let cancelled = false;
    setStatus('loading');
    setToken(null);
    loadTurnstile()
      .then(api => {
        if (cancelled) return;
        apiRef.current = api;
        widgetIdRef.current = api.render(container, {
          sitekey: siteKey,
          theme: resolvedTheme === 'dark' ? 'dark' : 'light',
          ...(language ? { language } : {}),
          size: 'flexible',
          callback: value => {
            setToken(value);
            setStatus('verified');
          },
          'expired-callback': () => {
            setToken(null);
            setStatus('ready');
          },
          'timeout-callback': () => {
            setToken(null);
            setStatus('ready');
          },
          'error-callback': () => {
            setToken(null);
            setStatus('failed');
          },
        });
        setStatus(current => (current === 'verified' ? current : 'ready'));
      })
      .catch(() => {
        if (!cancelled) setStatus('failed');
      });
    return () => {
      cancelled = true;
      if (widgetIdRef.current && apiRef.current) {
        apiRef.current.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
    };
  }, [siteKey, container, resolvedTheme, language]);

  const reset = useCallback(() => {
    setToken(null);
    if (apiRef.current && widgetIdRef.current) {
      setStatus('ready');
      apiRef.current.reset(widgetIdRef.current);
    }
  }, []);

  return { containerRef: setContainer, status, token, reset };
}
