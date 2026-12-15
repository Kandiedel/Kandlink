import { applySecurityHeaders, createNonce } from '../http/security-headers.ts';

import type { MiddlewareFunction, RouterContext } from 'react-router';

export interface SecurityHeadersMiddlewareOptions {
  /** The app's context for the CSP nonce, read by its `entry.server.tsx`. */
  readonly nonceContext: RouterContext<string>;
  /** The app's public origin; https enables HSTS and `upgrade-insecure-requests`. */
  readonly origin: string;
  /** `true` under the Vite dev server (see `SecurityHeaderOptions.development`). */
  readonly development: boolean;
  /** Origins outside the app that its forms may submit to (CSP `form-action`). */
  readonly formActions?: readonly string[] | undefined;
}

/**
 * Runs for every request: creates the CSP nonce before rendering and adds the security
 * headers to whatever response comes back, including redirects, resources and errors.
 */
export function createSecurityHeadersMiddleware({
  nonceContext,
  origin,
  development,
  formActions,
}: SecurityHeadersMiddlewareOptions): MiddlewareFunction<Response> {
  const https = new URL(origin).protocol === 'https:';
  return async ({ context }, next) => {
    const nonce = createNonce();
    context.set(nonceContext, nonce);
    const response = await next();
    applySecurityHeaders(response.headers, { nonce, https, development, formActions });
    return response;
  };
}
