import { loadSiteConfig } from '@kandlink/site-config';

/**
 * The validated site configuration, read once when the server starts. An invalid
 * environment throws here, so the website refuses to start instead of running misconfigured.
 */
export const siteConfig = loadSiteConfig(process.env);
