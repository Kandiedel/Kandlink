import { createSecurityHeadersMiddleware } from '@kandlink/server/react-router';

import { cspNonceContext } from './csp-nonce.ts';
import { siteConfig } from './config.server.ts';

/** Creates the CSP nonce for every request and sets the security headers on its response. */
export const securityHeadersMiddleware = createSecurityHeadersMiddleware({
  nonceContext: cspNonceContext,
  origin: siteConfig.origins.site,
  development: import.meta.env.DEV,
});
