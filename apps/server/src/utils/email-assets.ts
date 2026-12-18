import env from '../config/env.js';

/** Email assets live on the public frontend, which may use a different API host. */
export function getEmailLogoUrl(): string {
  const url = new URL(env.CLIENT_APP_URL);
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = `${basePath}/images/logos/ofeed-symbol-light-192.png`;
  url.search = '';
  url.hash = '';
  return url.toString();
}
