import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createFileMailer } from '../src/adapters/file.ts';

let directory = '';

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mail-test-'));
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe('file mailer', () => {
  it('writes each mail as JSON and HTML, creating the directory', async () => {
    const target = join(directory, 'nested');
    const mailer = createFileMailer({
      directory: target,
      from: '"Brand" <a@b.c>',
      now: () => new Date(Date.UTC(2026, 0, 2, 3, 4, 5, 6)),
    });
    await mailer.send({
      to: 'finn@example.com',
      idempotencyKey: 'mail-1',
      subject: 'Subject',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    const files = await readdir(target);
    expect(files.sort()).toEqual([
      '2026-01-02T03-04-05-006Z-mail-1.html',
      '2026-01-02T03-04-05-006Z-mail-1.json',
    ]);
    const stored: unknown = JSON.parse(
      await readFile(join(target, '2026-01-02T03-04-05-006Z-mail-1.json'), 'utf8'),
    );
    expect(stored).toEqual({
      to: 'finn@example.com',
      idempotencyKey: 'mail-1',
      subject: 'Subject',
      html: '<p>Hi</p>',
      text: 'Hi',
      from: '"Brand" <a@b.c>',
      sentAt: '2026-01-02T03:04:05.006Z',
    });
    expect(await readFile(join(target, '2026-01-02T03-04-05-006Z-mail-1.html'), 'utf8')).toBe(
      '<p>Hi</p>',
    );
  });
});
