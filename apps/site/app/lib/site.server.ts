import { targetUrlMaxLength } from '@kandlink/core';

import { clickRetentionDays, siteConfig } from './config.server.ts';

import type { SiteData } from './site.ts';

/** Built once: it depends on the configuration only. */
export const siteData: SiteData = {
  brandName: siteConfig.brand.name,
  parentName: siteConfig.brand.parentName,
  parentUrl: siteConfig.brand.parentUrl,
  origin: siteConfig.origins.site,
  links: {
    signIn: new URL('/login', siteConfig.origins.app).href,
    newLink: new URL('/links/new', siteConfig.origins.app).href,
  },
  product: {
    shortLinkOrigin: siteConfig.origins.shortLink,
    shortLinkHost: siteConfig.hosts.shortLink,
    apiOrigin: siteConfig.origins.api,
    apiKeyPrefix: siteConfig.brand.apiKeyPrefix,
    targetUrlMaxLength,
    clickRetentionDays,
  },
};
