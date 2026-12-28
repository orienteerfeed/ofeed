/**
 * Returns a same-origin path to continue to after sign-in, or null.
 *
 * Accepts only absolute paths on this origin ("/connect/consent?request=…").
 * Rejects protocol-relative ("//evil"), backslash tricks ("/\evil"), absolute
 * URLs and anything that resolves to another origin, so the parameter cannot
 * be used as an open redirect.
 */
export function safeRedirectPath(
  value: unknown,
  origin: string = window.location.origin
): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return null;
  }
  if (
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.startsWith('/\\')
  ) {
    return null;
  }
  for (let index = 0; index < value.length; index += 1) {
    // Control characters (incl. tab/newline) are stripped by URL parsers and enable bypasses.
    if (value.charCodeAt(index) < 0x20 || value.charCodeAt(index) === 0x7f)
      return null;
  }
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin) return null;
    if (url.pathname.startsWith('/auth/')) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}
