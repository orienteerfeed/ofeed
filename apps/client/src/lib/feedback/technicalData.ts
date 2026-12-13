import type { FeedbackScreen, FeedbackTechnicalData } from '@repo/shared';

// Vite injects this constant from the workspace package version.
declare const __APP_VERSION__: string;

/** Derives a fixed label from a router-defined route ID, not the current URL. */
export function feedbackScreenForRouteId(
  routeId: string | undefined
): FeedbackScreen {
  if (routeId === '/') return 'home';
  switch (routeId?.split('/')[1]) {
    case 'events':
      return 'events';
    case 'auth':
      return 'auth';
    case 'profile':
    case 'account':
    case 'notifications':
    case 'favorites':
      return 'account';
    case 'my-events':
    case 'organizer':
      return 'organizer';
    case 'admin':
      return 'admin';
    case 'checkout':
      return 'checkout';
    case 'about':
      return 'about';
    case 'roadmap':
      return 'roadmap';
    case 'report':
      return 'report';
    default:
      return 'other';
  }
}

export function appVersion(): string | undefined {
  return typeof __APP_VERSION__ === 'string' && __APP_VERSION__
    ? __APP_VERSION__
    : undefined;
}

export interface TechnicalDataInput {
  route: FeedbackScreen;
  locale: string;
  theme: string | undefined;
}

const THEMES = ['light', 'dark', 'system'] as const;

/**
 * Opt-in diagnostic data. Deliberately limited to version, a static screen label,
 * user agent, locale, viewport and theme: never tokens, cookies, storage,
 * user id or request payloads.
 */
export function collectTechnicalData({
  route,
  locale,
  theme,
}: TechnicalDataInput): FeedbackTechnicalData {
  const data: FeedbackTechnicalData = {
    route,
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
