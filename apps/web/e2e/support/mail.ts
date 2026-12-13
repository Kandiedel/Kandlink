// Reads the mails the app server wrote with `MAIL_PROVIDER=file` (see environment.ts).
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { mailDirectory } from './environment.ts';

/** The fields of a stored mail that the tests look at (see `StoredMail` in `@kandlink/mail`). */
const receivedMail = z.object({
  to: z.string(),
  from: z.string(),
  subject: z.string(),
  html: z.string(),
  text: z.string(),
});

export type ReceivedMail = z.infer<typeof receivedMail>;

/** All mails sent to `address` so far, oldest first. */
export async function mailsTo(address: string): Promise<ReceivedMail[]> {
  let files: string[];
  try {
    files = await readdir(mailDirectory);
  } catch {
    // Nothing was sent yet.
    return [];
  }
  const mails: ReceivedMail[] = [];
  for (const file of files.filter((name) => name.endsWith('.json')).sort()) {
    const mail = receivedMail.parse(JSON.parse(await readFile(join(mailDirectory, file), 'utf8')));
    if (mail.to === address) {
      mails.push(mail);
    }
  }
  return mails;
}
