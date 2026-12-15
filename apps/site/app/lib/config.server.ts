import { clickRetentionDaysSchema } from '@kandlink/core';
import { loadSiteConfig, parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

/**
 * The validated site configuration, read once when the server starts. An invalid
 * environment throws here, so the website refuses to start instead of running misconfigured.
 */
export const siteConfig = loadSiteConfig(process.env);

/**
 * Days of raw clicks before they are reduced to daily aggregates. The start page states it,
 * so it reads the same variable with the same rules as the aggregation job.
 */
export const clickRetentionDays = parseEnv(
  z.object({ CLICK_RETENTION_DAYS: clickRetentionDaysSchema }),
  process.env,
).CLICK_RETENTION_DAYS;
