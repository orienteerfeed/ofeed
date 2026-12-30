export function getCurrencyOptions(
  currencies: readonly { iso4217Alpha3: string; name: string }[],
  locale: string
) {
  const names = new Intl.DisplayNames([locale], {
    type: 'currency',
    fallback: 'none',
  });
  return currencies
    .map(({ iso4217Alpha3, name }) => ({
      value: iso4217Alpha3,
      label: `${iso4217Alpha3} – ${names.of(iso4217Alpha3) ?? name}`,
    }))
    .sort((a, b) => a.value.localeCompare(b.value));
}
