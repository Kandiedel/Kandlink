import { useRouteLoaderData } from 'react-router';

import { csrfFieldName } from '../lib/csrf.ts';

import type { loader } from '../root.tsx';

/** The hidden CSRF token field. Every form that posts must render it. */
export function CsrfField() {
  const token = useRouteLoaderData<typeof loader>('root')?.csrfToken;
  return token === undefined ? null : <input type="hidden" name={csrfFieldName} value={token} />;
}
