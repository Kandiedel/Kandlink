/** Longer values are not paths of the app; they fall back to the start page. */
const maxReturnPathLength = 2048;

/**
 * Only same-origin paths are accepted as redirect targets, so a form cannot be abused as an
 * open redirect (`//evil.example`, `/\evil.example`, absolute URLs). Anything else returns
 * to the start page. `origin` is the app's own public origin.
 */
export function safeReturnPath(value: string | undefined, origin: string): string {
  if (value === undefined || value.length > maxReturnPathLength || !value.startsWith('/')) {
    return '/';
  }
  const target = new URL(value, origin);
  return target.origin === new URL(origin).origin
    ? `${target.pathname}${target.search}${target.hash}`
    : '/';
}
