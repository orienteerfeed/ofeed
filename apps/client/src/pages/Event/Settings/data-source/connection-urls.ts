import { config } from '@/config';
import { ENDPOINTS } from '@/lib/api/endpoints';

function apiBase(): string {
  return config.BASE_API_URL.replace(/\/+$/, '');
}

/** URLs the timing software calls; all derived from the public API base URL. */
export function connectionUrls() {
  const base = apiBase();
  return {
    apiBase: base,
    eventsEndpoint: new URL(ENDPOINTS.events(), config.BASE_API_URL).href,
    meosMop: `${base}/rest/v1/meos/mop`,
    meosMip: `${base}/rest/v1/meos/mip`,
  };
}

/**
 * Link QuickEvent opens to fill in its OFeed connection. It carries the event
 * password, like the existing General tab link; share it only with the
 * operator of the timing software.
 */
export function quickEventCredentialsLink(
  eventId: string,
  password: string
): string {
  const url = new URL(config.PUBLIC_URL, window.location.origin);
  url.pathname = `${url.pathname.replace(/\/$/, '')}/link`;
  url.search = new URLSearchParams({
    v: '1',
    app: 'quickevent',
    url: connectionUrls().eventsEndpoint,
    auth: 'basic',
    id: eventId,
    pwd: password,
  }).toString();
  return url.toString();
}
