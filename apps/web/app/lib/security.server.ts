import { cspNonceContext } from './csp-nonce.ts';
import { siteConfig } from './config.server.ts';
import { applySecurityHeaders, createNonce } from './security-headers.server.ts';

import type { MiddlewareFunction } from 'react-router';

const https = new URL(siteConfig.origins.app).protocol === 'https:';

/**
 * Runs for every request: creates the CSP nonce before rendering and adds the security
 * headers to whatever response comes back, including redirects, resources and errors.
 */
export const securityHeadersMiddleware: MiddlewareFunction<Response> = async (
  { context },
  next,
) => {
  const nonce = createNonce();
  context.set(cspNonceContext, nonce);
  const response = await next();
  applySecurityHeaders(response.headers, {
    nonce,
    https,
    development: import.meta.env.DEV,
  });
  return response;
};
