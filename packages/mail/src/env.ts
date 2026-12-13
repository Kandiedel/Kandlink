import { resolve } from 'node:path';

import { InvalidEnvironmentError, parseEnv, requiredString } from '@kandlink/site-config';
import { z } from 'zod';

import { createFileMailer } from './adapters/file.ts';
import { createResendMailer, formatSender } from './adapters/resend.ts';

import type { Mailer } from '@kandlink/core';
import type { EnvSource, SiteConfig } from '@kandlink/site-config';

const resendEnvSchema = z.object({
  RESEND_API_KEY: requiredString.pipe(
    z.string().regex(/^re_[\w-]{8,}$/, 'must be a Resend API key (starts with re_)'),
  ),
});

const fileEnvSchema = z.object({
  /** Where `MAIL_PROVIDER=file` writes mails; relative paths start at the working directory. */
  MAIL_FILE_DIRECTORY: z.string().trim().min(1).default('.mail'),
});

/**
 * Creates the mailer for `MAIL_PROVIDER`, validating its settings at startup. A missing or
 * malformed API key stops the app from starting instead of failing on the first mail.
 */
export function createMailerFromEnv(
  source: EnvSource,
  site: Pick<SiteConfig, 'environment' | 'mail'>,
): Mailer {
  const from = formatSender(site.mail.fromName, site.mail.fromAddress);
  switch (site.mail.provider) {
    case 'resend': {
      const apiKey = parseEnv(resendEnvSchema, source).RESEND_API_KEY;
      if (site.environment === 'production' && apiKey.startsWith('re_change-me')) {
        throw new InvalidEnvironmentError(['RESEND_API_KEY: must not be the placeholder value']);
      }
      return createResendMailer({ apiKey, from });
    }
    case 'file':
      return createFileMailer({
        directory: resolve(parseEnv(fileEnvSchema, source).MAIL_FILE_DIRECTORY),
        from,
      });
  }
}
