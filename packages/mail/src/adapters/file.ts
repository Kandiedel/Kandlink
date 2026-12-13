import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Mailer, OutgoingMail } from '@kandlink/core';

/** The JSON file written per mail; tests read the links from it. */
export interface StoredMail extends OutgoingMail {
  readonly from: string;
  readonly sentAt: string;
}

/**
 * Writes every mail to `directory` instead of sending it: `<time>-<id>.json` with all fields
 * and `<time>-<id>.html` to open in a browser. For development and tests only; the site
 * config refuses this provider in production.
 */
export function createFileMailer({
  directory,
  from,
  now = () => new Date(),
}: {
  readonly directory: string;
  readonly from: string;
  readonly now?: () => Date;
}): Mailer {
  return {
    async send(mail) {
      await mkdir(directory, { recursive: true });
      const sentAt = now().toISOString();
      const name = `${sentAt.replace(/[:.]/g, '-')}-${mail.idempotencyKey}`;
      const stored: StoredMail = { ...mail, from, sentAt };
      await writeFile(join(directory, `${name}.json`), `${JSON.stringify(stored, null, 2)}\n`);
      await writeFile(join(directory, `${name}.html`), mail.html);
    },
  };
}
