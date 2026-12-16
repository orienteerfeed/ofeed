import en from '@/i18n/locales/en/translation.json';

/** English texts without i18next: interpolation, `defaultValue`, no plurals. */
export function translate(
  key: string,
  options: Record<string, unknown> = {}
): string {
  const lookup = (path: string) =>
    path
      .split('.')
      .reduce<unknown>(
        (current, part) => (current as Record<string, unknown>)?.[part],
        en
      );
  const value = [key, `${key}_other`].map(lookup).find(Boolean);
  if (typeof value !== 'string') return String(options.defaultValue ?? key);
  return value.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(options[name] ?? '')
  );
}
