import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createStaticFileHandler } from '../../src/http/static-files.ts';

import type { StaticFileHandler } from '../../src/http/static-files.ts';

let root: string;
let serve: StaticFileHandler;

const outside = 'outside the client build';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'server-static-'));
  const client = join(root, 'client');
  mkdirSync(join(client, 'assets'), { recursive: true });
  mkdirSync(join(client, '.vite'));
  writeFileSync(join(client, 'assets', 'entry-Ab12Cd.js'), 'console.log(1);');
  writeFileSync(join(client, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(join(client, '.vite', 'manifest.json'), '{}');
  writeFileSync(join(client, 'notes.md'), '# not a build file');
  writeFileSync(join(root, 'secret.txt'), outside);
  if (process.platform !== 'win32') {
    // Creating symlinks needs extra rights on Windows.
    symlinkSync(join(root, 'secret.txt'), join(client, 'linked.txt'));
  }
  serve = createStaticFileHandler(client);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function get(path: string, method = 'GET'): Response | undefined {
  return serve(new Request(`http://app.example.test${path}`, { method }));
}

describe('createStaticFileHandler', () => {
  it('serves hashed assets with long-lived caching', async () => {
    const response = get('/assets/entry-Ab12Cd.js');
    expect(response?.status).toBe(200);
    expect(response?.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(response?.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(response?.headers.get('content-length')).toBe('15');
    expect(await response?.text()).toBe('console.log(1);');
  });

  it('serves other files with revalidation after an hour', () => {
    const response = get('/favicon.svg');
    expect(response?.headers.get('content-type')).toBe('image/svg+xml');
    expect(response?.headers.get('cache-control')).toBe('public, max-age=3600');
  });

  it('answers HEAD without a body', async () => {
    const response = get('/favicon.svg', 'HEAD');
    expect(response?.status).toBe(200);
    expect(response?.body).toBeNull();
    expect(await response?.text()).toBe('');
  });

  it('leaves everything else to the app', () => {
    for (const path of [
      '/',
      '/assets/missing.js',
      '/assets/entry-ab12cd.js',
      '/.vite/manifest.json',
      '/notes.md',
      '/linked.txt',
      '/../secret.txt',
      '/assets/../../secret.txt',
      '/%2e%2e/secret.txt',
      '/assets%2fentry-Ab12Cd.js',
      '/favicon.svg/',
    ]) {
      expect(get(path), path).toBeUndefined();
    }
    expect(get('/favicon.svg', 'POST')).toBeUndefined();
  });
});
