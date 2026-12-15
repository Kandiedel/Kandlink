import { createPreferenceFormParser } from '@kandlink/server/http';

import { siteConfig } from './config.server.ts';

/** Reads the language and theme switchers (`PreferencesForm`). */
export const parsePreferenceChange = createPreferenceFormParser({
  origin: siteConfig.origins.site,
  cookieDomain: siteConfig.preferenceCookieDomain,
});
