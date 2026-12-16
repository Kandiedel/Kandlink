import { createPreferenceFormParser } from '@kandlink/server/http';

import { siteConfig } from './config.server.ts';

/** Reads the language and theme switchers (`FooterPreferences`). */
export const parsePreferenceChange = createPreferenceFormParser({
  origin: siteConfig.origins.app,
  cookieDomain: siteConfig.preferenceCookieDomain,
});
