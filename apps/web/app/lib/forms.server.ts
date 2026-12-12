import { siteConfig } from './config.server.ts';

const maxReturnToLength = 2048;

/**
 * Only same-origin paths are accepted as redirect targets, so the form cannot be abused as
 * an open redirect (`//evil.example`, `/\evil.example`, absolute URLs). Anything else
 * returns to the start page.
 */
export function safeReturnPath(value: string | undefined): string {
  if (value === undefined || value.length > maxReturnToLength || !value.startsWith('/')) {
    return '/';
  }
  const { origin } = new URL(siteConfig.origins.app);
  const target = new URL(value, origin);
  return target.origin === origin ? `${target.pathname}${target.search}${target.hash}` : '/';
}

/** A text field of a submitted form; `undefined` when it is missing or a file. */
export function formValue(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === 'string' ? value : undefined;
}
