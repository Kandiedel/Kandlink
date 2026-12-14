/** An ISO 3166-1 alpha-2 code as stored with a click, e.g. `DE`. */
export function isCountryCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{2}$/.test(value);
}
