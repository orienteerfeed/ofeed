/** Translation stub that keeps keys and appends interpolated values. */
export function translate(
  key: string,
  options?: Record<string, unknown>
): string {
  const values = Object.values(options ?? {}).filter(
    value => typeof value === 'string' || typeof value === 'number'
  );
  return values.length > 0 ? `${key}(${values.join(',')})` : key;
}
