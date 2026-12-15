import { createSecurityHeadersMiddleware } from '@kandlink/server/react-router';

import { cspNonceContext } from './csp-nonce.ts';
import { siteConfig } from './config.server.ts';

/**
 * Creates the CSP nonce for every request and sets the security headers on its response.
 * The start page's form sends the long URL to the web app, so `form-action` allows its
 * origin besides the website's own.
 */
export const securityHeadersMiddleware = createSecurityHeadersMiddleware({
  nonceContext: cspNonceContext,
  origin: siteConfig.origins.site,
  development: import.meta.env.DEV,
  formActions: [siteConfig.origins.app],
});
