import { siteConfig } from './config.server.ts';

import type { SiteData } from './site.ts';

/** Built once: it depends on the configuration only. */
export const siteData: SiteData = {
  brandName: siteConfig.brand.name,
  parentName: siteConfig.brand.parentName,
  parentUrl: siteConfig.brand.parentUrl,
  origin: siteConfig.origins.site,
  links: {
    signIn: new URL('/login', siteConfig.origins.app).href,
    signUp: new URL('/signup', siteConfig.origins.app).href,
  },
};
