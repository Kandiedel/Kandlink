import { createLogger, logLevelSchema } from '@kandlink/logger';
import { parseEnv } from '@kandlink/site-config';
import { z } from 'zod';

const env = parseEnv(z.object({ LOG_LEVEL: logLevelSchema.default('info') }), process.env);

/** The website's structured logger. Every entry is redacted by `@kandlink/logger`. */
export const logger = createLogger({ service: 'site', level: env.LOG_LEVEL });
