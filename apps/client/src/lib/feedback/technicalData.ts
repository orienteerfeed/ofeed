import type { FeedbackTechnicalData } from '@repo/shared';

// Vite injects this constant from the workspace package version.
declare const __APP_VERSION__: string;

/** Route path without query string or hash, capped to the shared limit. */
export function sanitizeRoute(route: string): string {
  const path = route.split(/[?#]/, 1)[0] ?? '';
  return path.slice(0, 200);
}

export function appVersion(): string | undefined {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__
    ? __APP_VERSION__
    : undefined;
}

export interface TechnicalDataInput {
  route: string;
  locale: string;
  theme: string | undefined;
}

const THEMES = ['light', 'dark', 'system'] as const;

/**
 * Opt-in diagnostic data. Deliberately limited to version, route path,
 * user agent, locale, viewport and theme: never tokens, cookies, storage,
 * user id or request payloads.
 */
export function collectTechnicalData({
  route,
  locale,
  theme,
}: TechnicalDataInput): FeedbackTechnicalData {
  const data: FeedbackTechnicalData = {
    route: sanitizeRoute(route),
    locale: locale.slice(0, 20),
    viewport: {
      width: Math.round(window.innerWidth),
      height: Math.round(window.innerHeight),
    },
  };
  const version = appVersion();
  if (version) data.appVersion = version.slice(0, 40);
  if (typeof navigator !== 'undefined' && navigator.userAgent) {
    data.userAgent = navigator.userAgent.slice(0, 300);
  }
  const knownTheme = THEMES.find(candidate => candidate === theme);
  if (knownTheme) data.theme = knownTheme;
  return data;
}
