import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { InvalidEnvironmentError } from '@kandlink/site-config';
import { describe, expect, it } from 'vitest';

import { createMailerFromEnv } from '../src/env.ts';

import type { SiteConfig } from '@kandlink/site-config';

function site(
  provider: SiteConfig['mail']['provider'],
  environment: SiteConfig['environment'] = 'development',
): Pick<SiteConfig, 'environment' | 'mail'> {
  return {
    environment,
    mail: {
      provider,
      fromAddress: 'no-reply@example.com',
      fromName: 'Brand',
      abuseReportAddress: null,
    },
  };
}

describe('createMailerFromEnv', () => {
  it('requires a well-formed Resend API key', () => {
    for (const RESEND_API_KEY of [undefined, '', 'not-a-key', 're_x']) {
      expect(() => createMailerFromEnv({ RESEND_API_KEY }, site('resend'))).toThrow(
        InvalidEnvironmentError,
      );
    }
    expect(() =>
      createMailerFromEnv({ RESEND_API_KEY: 're_AbCd1234_efgh' }, site('resend')),
    ).not.toThrow();
  });

  it('refuses the example key in production', () => {
    expect(() =>
      createMailerFromEnv(
        { RESEND_API_KEY: 're_change-me-in-production' },
        site('resend', 'production'),
      ),
    ).toThrow(InvalidEnvironmentError);
  });

  it('never shows the API key in the error', () => {
    try {
      createMailerFromEnv({ RESEND_API_KEY: 'secret-value-123' }, site('resend'));
      expect.unreachable();
    } catch (error) {
      expect(String(error)).not.toContain('secret-value-123');
    }
  });

  it('writes mails to the configured directory with the file provider', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'mail-env-'));
    try {
      const mailer = createMailerFromEnv({ MAIL_FILE_DIRECTORY: directory }, site('file'));
      await mailer.send({ to: 'a@b.c', idempotencyKey: 'k', subject: 's', html: 'h', text: 't' });
      expect(await readdir(directory)).toHaveLength(2);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
