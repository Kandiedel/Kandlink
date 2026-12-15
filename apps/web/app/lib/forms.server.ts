import { safeReturnPath as safeReturnPathOf } from '@kandlink/server/http';

import { siteConfig } from './config.server.ts';

/** A path of this app to return to, or `/` (see `safeReturnPath` in @kandlink/server). */
export function safeReturnPath(value: string | undefined): string {
  return safeReturnPathOf(value, siteConfig.origins.app);
}

/** A text field of a submitted form; `undefined` when it is missing or a file. */
export function formValue(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === 'string' ? value : undefined;
}
