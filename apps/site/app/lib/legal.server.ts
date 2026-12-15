import { siteConfig } from './config.server.ts';

import type { LegalContext } from '../content/legal.ts';

/** The configured names the legal texts mention, built once. */
export const legalContext: LegalContext = {
  brandName: siteConfig.brand.name,
  hosts: {
    site: siteConfig.hosts.site,
    app: siteConfig.hosts.app,
    api: siteConfig.hosts.api,
    shortLink: siteConfig.hosts.shortLink,
  },
  reportAbuseUrl: new URL('/report', siteConfig.origins.app).href,
};
